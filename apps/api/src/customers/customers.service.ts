import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import { sql } from 'kysely';
import type { CustomerRow, Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import {
  CustomersRepository,
  type CustomerCreate,
  type CustomerPatch,
} from './customers.repository';

const OBJECT_CUSTOMERS = 80; // objects.id 'Customers' (migration 0007)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;

const STATUS_DISCARDED = 40;

function validateName(name: unknown): string {
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 200) {
    throw new BadRequestException('name is required (max 200 characters)');
  }
  return name.trim();
}

function validateTermDays(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 3650) {
    throw new BadRequestException('term_days must be an integer between 0 and 3650');
  }
  return value as number;
}

function validateCreditLimit(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0) {
    throw new BadRequestException('credit_limit must be a non-negative decimal');
  }
  return String(n);
}

function optionalText(value: unknown, field: string, max = 200): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new BadRequestException(`${field} must be a string (max ${max} characters)`);
  }
  return value;
}

/**
 * Company-scoped customer master CRUD (legacy CUSTM / Customer.ascx).
 * Contacts (VCONT) are a separate child table and out of scope for this
 * template — see docs/module-template.md.
 * Delete is a soft discard (status_id 40): customers are referenced by
 * quotations, orders, challans and invoices and must never be hard-deleted.
 */
@Injectable()
export class CustomersService {
  constructor(
    private readonly repo: CustomersRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<CustomerRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<CustomerRow> {
    const customer = await this.repo.findById(id);
    if (!customer || customer.company_id !== companyId) {
      throw new NotFoundException('Customer not found');
    }
    return customer;
  }

  async createForUser(principal: AuthPrincipal, input: CustomerCreate) {
    const clean: CustomerCreate = {
      ...input,
      name: validateName(input.name),
      acronym: optionalText(input.acronym, 'acronym', 50) ?? null,
      title: optionalText(input.title, 'title', 50) ?? null,
      address: optionalText(input.address, 'address', 500) ?? null,
      contact: optionalText(input.contact, 'contact', 200) ?? null,
      gst_number: optionalText(input.gst_number, 'gst_number', 50) ?? null,
      ntn_number: optionalText(input.ntn_number, 'ntn_number', 50) ?? null,
      term_days: validateTermDays(input.term_days) ?? null,
      credit_limit: validateCreditLimit(input.credit_limit) ?? null,
    };

    return this.db.transaction().execute(async (trx) => {
      const after = await this.repo.create(principal.companyId, clean, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_CUSTOMERS,
          operationId: OP_ADD,
          entityKey: after.id,
          description: `Customer ${after.id} "${clean.name}" created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: CustomerPatch) {
    const clean: CustomerPatch = { ...patch };
    if (patch.name !== undefined) clean.name = validateName(patch.name);
    for (const field of ['acronym', 'title', 'address', 'contact', 'gst_number', 'ntn_number'] as const) {
      const v = optionalText(patch[field], field, field === 'address' ? 500 : field === 'contact' ? 200 : 50);
      if (v !== undefined) clean[field] = v;
    }
    const termDays = validateTermDays(patch.term_days);
    if (termDays !== undefined) clean.term_days = termDays;
    const creditLimit = validateCreditLimit(patch.credit_limit);
    if (creditLimit !== undefined) clean.credit_limit = creditLimit;

    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Customer not found');
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_CUSTOMERS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Customer ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** Open receivables vs credit limit for one customer. */
  async creditStatus(companyId: number, id: number, amount?: number) {
    const customer = await this.getForUser(companyId, id);
    const open = await this.db
      .selectFrom('special_journals')
      .select(sql<string>`coalesce(sum(amount - coalesce(paid_amount, 0)), 0)`.as('open'))
      .where('company_id', '=', companyId)
      .where('voucher_type_id', '=', 12)
      .where('status_id', '=', 90)
      .where('customer_id', '=', id)
      .executeTakeFirstOrThrow();
    const openReceivables = Number(open.open ?? 0);
    const limit = customer.credit_limit === null ? null : Number(customer.credit_limit);
    const available = limit === null ? null : limit - openReceivables;
    const projected = amount !== undefined && amount > 0 ? openReceivables + amount : null;
    return {
      customer_id: id,
      credit_limit: customer.credit_limit,
      open_receivables: openReceivables,
      available,
      exceeds_limit:
        limit !== null && (openReceivables > limit || (projected !== null && projected > limit)),
      projected_total: projected,
    };
  }

  /** Soft discard — restores are done via PATCH status_id = 10. */
  async discardForUser(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Customer not found');
      }
      if (before.status_id === STATUS_DISCARDED) {
        return before;
      }
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_CUSTOMERS,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Customer ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
