import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, EmployeeRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import {
  EmployeesRepository,
  type EmployeeCreate,
  type EmployeeListRow,
  type EmployeePatch,
} from './employees.repository';

const OBJECT_EMPLOYEES = 560; // objects.id 'Employees' (seed 0003)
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

function optionalText(value: unknown, field: string, max = 200): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new BadRequestException(`${field} must be a string (max ${max} characters)`);
  }
  return value;
}

function validateDecimal(value: unknown, field: string, min: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min) {
    throw new BadRequestException(`${field} must be a decimal >= ${min}`);
  }
  return String(n);
}

function validateInt(value: unknown, field: string, min: number, max: number): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new BadRequestException(`${field} must be an integer between ${min} and ${max}`);
  }
  return value as number;
}

function validateDate(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new BadRequestException(`${field} must be an ISO date`);
  }
  return value;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
function validateShiftTime(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || !HHMM.test(value)) {
    throw new BadRequestException(`${field} must be HH:MM`);
  }
  return value;
}

function cleanInput(input: EmployeeCreate | EmployeePatch, partial: boolean): EmployeeCreate | EmployeePatch {
  const clean = { ...input } as Record<string, unknown>;
  for (const field of ['acronym', 'title', 'father_name', 'ojds', 'nic_number', 'contact', 'qualification'] as const) {
    const v = optionalText(clean[field], field, field === 'ojds' || field === 'qualification' ? 500 : 200);
    if (v !== undefined) clean[field] = v;
  }
  clean.address = optionalText(clean.address, 'address', 1000);
  if (clean.name !== undefined || !partial) clean.name = validateName(clean.name);
  const salary = validateDecimal(clean.monthly_salary, 'monthly_salary', 0);
  if (salary !== undefined) clean.monthly_salary = salary;
  const factor = validateDecimal(clean.overtime_factor, 'overtime_factor', 0);
  if (factor !== undefined) clean.overtime_factor = factor;
  const allowance = validateInt(clean.allowance, 'allowance', 0, 10_000_000);
  if (allowance !== undefined) clean.allowance = allowance;
  const weekly = validateInt(clean.weekly_hours, 'weekly_hours', 0, 168);
  if (weekly !== undefined) clean.weekly_hours = weekly;
  for (const f of ['annual_leave_balance', 'casual_leave_balance', 'sick_leave_balance', 'total_leave_balance', 'designation_id', 'employee_type_id', 'department_id'] as const) {
    const v = validateInt(clean[f], f, 0, 10_000_000);
    if (v !== undefined) clean[f] = v;
  }
  for (const f of ['join_date', 'resign_date'] as const) {
    const v = validateDate(clean[f], f);
    if (v !== undefined) clean[f] = v;
  }
  for (const f of ['default_shift_in', 'default_shift_out'] as const) {
    const v = validateShiftTime(clean[f], f);
    if (v !== undefined) clean[f] = v;
  }
  return clean as EmployeeCreate | EmployeePatch;
}

/**
 * Employee master (legacy EMPLY / Employee.ascx). Salary fields are stored
 * as decimal strings — never floats. Delete is a soft discard.
 */
@Injectable()
export class EmployeesService {
  constructor(
    private readonly repo: EmployeesRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<EmployeeListRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<EmployeeListRow> {
    const emp = await this.repo.findById(id);
    if (!emp || emp.company_id !== companyId) {
      throw new NotFoundException('Employee not found');
    }
    return emp;
  }

  /** Lookup lists for forms (legacy spEntypCombo / department combos). */
  async types() {
    return this.db.selectFrom('employee_types').selectAll().orderBy('id').execute();
  }

  async createForUser(principal: AuthPrincipal, input: EmployeeCreate) {
    const clean = cleanInput(input, false) as EmployeeCreate;
    return this.db.transaction().execute(async (trx) => {
      const after = await this.repo.create(principal.companyId, clean, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_EMPLOYEES,
          operationId: OP_ADD,
          entityKey: after.id,
          description: `Employee ${after.id} "${clean.name}" created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: EmployeePatch) {
    const clean = cleanInput(patch, true) as EmployeePatch;
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findRaw(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Employee not found');
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_EMPLOYEES,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Employee ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async discardForUser(principal: AuthPrincipal, id: number): Promise<EmployeeRow> {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findRaw(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Employee not found');
      }
      if (before.status_id === STATUS_DISCARDED) return before;
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_EMPLOYEES,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Employee ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
