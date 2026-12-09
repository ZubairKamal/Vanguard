import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, EmployeeLoanRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import {
  LoansRepository,
  type EmployeeLoanCreate,
  type EmployeeLoanListRow,
  type EmployeeLoanPatch,
} from './loans.repository';

const OBJECT_LOANS = 562; // objects.id 'Employee Loans' (migration 0015)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const STATUS_DISCARDED = 40;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dec(value: unknown, field: string): string {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException(`${field} must be a positive decimal`);
  }
  return String(n);
}

function optDec(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) return undefined;
  return dec(value, field);
}

function optText(value: unknown, field: string, max = 500): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new BadRequestException(`${field} must be a string (max ${max} characters)`);
  }
  return value;
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && DATE_RE.test(value) && !Number.isNaN(Date.parse(value));
}

/**
 * Employee loan register. Loans are tracked here only — payroll never
 * deducts installments automatically (per product decision).
 */
@Injectable()
export class LoansService {
  constructor(
    private readonly repo: LoansRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(
    companyId: number,
    params: PaginationParams & { employeeId?: number },
  ): Promise<Paginated<EmployeeLoanListRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<EmployeeLoanRow> {
    const loan = await this.repo.findById(id);
    if (!loan || loan.company_id !== companyId) {
      throw new NotFoundException('Loan not found');
    }
    return loan;
  }

  async createForUser(principal: AuthPrincipal, input: EmployeeLoanCreate) {
    if (!Number.isInteger(input.total_installments) || input.total_installments <= 0) {
      throw new BadRequestException('total_installments must be a positive integer');
    }
    if (!validDate(input.loan_date)) {
      throw new BadRequestException('loan_date must be YYYY-MM-DD');
    }
    const clean: EmployeeLoanCreate = {
      employee_id: input.employee_id,
      principal: dec(input.principal, 'principal'),
      installment_amount: dec(input.installment_amount, 'installment_amount'),
      total_installments: input.total_installments,
      loan_date: input.loan_date,
      description: optText(input.description, 'description') ?? null,
    };
    return this.db.transaction().execute(async (trx) => {
      const emp = await trx
        .selectFrom('employees')
        .select('id')
        .where('id', '=', clean.employee_id)
        .where('company_id', '=', principal.companyId)
        .executeTakeFirst();
      if (!emp) throw new NotFoundException('Employee not found');
      const after = await this.repo.create(principal.companyId, clean, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_LOANS,
          operationId: OP_ADD,
          entityKey: after.id,
          description: `Employee loan ${after.id} created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: EmployeeLoanPatch) {
    const clean: EmployeeLoanPatch & { remaining?: string } = { ...patch };
    const inst = optDec(patch.installment_amount, 'installment_amount');
    if (inst !== undefined) clean.installment_amount = inst;
    if (patch.total_installments !== undefined) {
      if (!Number.isInteger(patch.total_installments) || patch.total_installments <= 0) {
        throw new BadRequestException('total_installments must be a positive integer');
      }
      clean.total_installments = patch.total_installments;
    }
    if (patch.loan_date !== undefined) {
      if (!validDate(patch.loan_date)) throw new BadRequestException('loan_date must be YYYY-MM-DD');
      clean.loan_date = patch.loan_date;
    }
    const desc = optText(patch.description, 'description');
    if (desc !== undefined) clean.description = desc;

    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Loan not found');
      }
      // Recalculate remaining when installment terms change and nothing was paid yet.
      if (
        before.paid_installments === 0 &&
        (clean.installment_amount !== undefined || clean.total_installments !== undefined)
      ) {
        const instAmt = Number(clean.installment_amount ?? before.installment_amount);
        const total = clean.total_installments ?? before.total_installments;
        clean.remaining = String(Math.min(Number(before.principal), instAmt * total));
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_LOANS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Employee loan ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** Record one installment received: paid+1, remaining reduced, settles at 0. */
  async payInstallmentForUser(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Loan not found');
      }
      const paid = before.paid_installments + 1;
      const remaining = Math.max(
        0,
        Number(before.principal) - paid * Number(before.installment_amount),
      );
      const after = await this.repo.update(
        id,
        {
          paid_installments: paid,
          remaining: remaining.toFixed(2),
          ...(remaining === 0 ? { status_id: 90 } : {}),
        },
        before.version,
        trx,
      );
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_LOANS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Employee loan ${id} installment ${paid} recorded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async discardForUser(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Loan not found');
      }
      if (before.status_id === STATUS_DISCARDED) return before;
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_LOANS,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Employee loan ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
