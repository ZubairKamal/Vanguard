import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type SqlBool, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, EmployeeRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface EmployeeListRow extends EmployeeRow {
  department_name: string | null;
  employee_type_name: string | null;
}

export interface EmployeeCreate {
  acronym?: string | null;
  title?: string | null;
  name: string;
  father_name?: string | null;
  designation_id?: number | null;
  ojds?: string | null;
  employee_type_id?: number | null;
  department_id?: number | null;
  monthly_salary?: string | null;
  overtime_factor?: string | null;
  allowance?: number | null;
  nic_number?: string | null;
  address?: string | null;
  contact?: string | null;
  qualification?: string | null;
  join_date?: string | null;
  resign_date?: string | null;
  default_shift_in?: string | null;
  default_shift_out?: string | null;
  weekly_hours?: number | null;
  annual_leave_balance?: number | null;
  casual_leave_balance?: number | null;
  sick_leave_balance?: number | null;
  total_leave_balance?: number | null;
}

export interface EmployeePatch {
  acronym?: string | null;
  title?: string | null;
  name?: string;
  father_name?: string | null;
  designation_id?: number | null;
  ojds?: string | null;
  employee_type_id?: number | null;
  department_id?: number | null;
  monthly_salary?: string | null;
  overtime_factor?: string | null;
  allowance?: number | null;
  nic_number?: string | null;
  address?: string | null;
  contact?: string | null;
  qualification?: string | null;
  join_date?: string | null;
  resign_date?: string | null;
  default_shift_in?: string | null;
  default_shift_out?: string | null;
  weekly_hours?: number | null;
  annual_leave_balance?: number | null;
  casual_leave_balance?: number | null;
  sick_leave_balance?: number | null;
  total_leave_balance?: number | null;
  status_id?: number;
}

/** Thin Kysely repository for employees (EMPly -> employees). */
@Injectable()
export class EmployeesRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  private listQuery(companyId: number) {
    return this.db
      .selectFrom('employees as e')
      .leftJoin('departments as d', 'd.id', 'e.department_id')
      .leftJoin('employee_types as et', 'et.id', 'e.employee_type_id')
      .where('e.company_id', '=', companyId)
      .selectAll('e')
      .select(['d.name as department_name', 'et.name as employee_type_name']);
  }

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<EmployeeListRow>> {
    let query = this.listQuery(companyId);
    let countQuery = this.db
      .selectFrom('employees')
      .where('company_id', '=', companyId);
    if (params.q) {
      const pattern = `%${params.q}%`;
      const filter = sql<SqlBool>`(e.name ilike ${pattern} or e.acronym ilike ${pattern} or e.contact ilike ${pattern})`;
      query = query.where(filter);
      const cfilter = sql<SqlBool>`(name ilike ${pattern} or acronym ilike ${pattern} or contact ilike ${pattern})`;
      countQuery = countQuery.where(cfilter);
    }
    const [rows, count] = await Promise.all([
      query.orderBy('e.id').limit(params.pageSize).offset(params.offset).execute(),
      countQuery.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow(),
    ]);
    return { data: rows as EmployeeListRow[], total: count.total, page: params.page, pageSize: params.pageSize };
  }

  async findById(id: number, executor: Executor = this.db): Promise<EmployeeListRow | undefined> {
    const row = await executor
      .selectFrom('employees as e')
      .leftJoin('departments as d', 'd.id', 'e.department_id')
      .leftJoin('employee_types as et', 'et.id', 'e.employee_type_id')
      .where('e.id', '=', id)
      .selectAll('e')
      .select(['d.name as department_name', 'et.name as employee_type_name'])
      .executeTakeFirst();
    return row as EmployeeListRow | undefined;
  }

  /** Raw row (no joins) — used for company checks before writes. */
  findRaw(id: number, executor: Executor = this.db): Promise<EmployeeRow | undefined> {
    return executor.selectFrom('employees').selectAll().where('id', '=', id).executeTakeFirst();
  }

  async create(
    companyId: number,
    input: EmployeeCreate,
    executor: Executor = this.db,
  ): Promise<EmployeeRow> {
    return executor
      .insertInto('employees')
      .values({
        acronym: input.acronym ?? null,
        title: input.title ?? null,
        name: input.name,
        father_name: input.father_name ?? null,
        designation_id: input.designation_id ?? null,
        ojds: input.ojds ?? null,
        employee_type_id: input.employee_type_id ?? null,
        department_id: input.department_id ?? null,
        monthly_salary: input.monthly_salary ?? null,
        overtime_factor: input.overtime_factor ?? null,
        allowance: input.allowance ?? null,
        nic_number: input.nic_number ?? null,
        address: input.address ?? null,
        contact: input.contact ?? null,
        qualification: input.qualification ?? null,
        join_date: input.join_date ? new Date(input.join_date) : null,
        resign_date: input.resign_date ? new Date(input.resign_date) : null,
        default_shift_in: input.default_shift_in ? new Date(`2000-01-01T${input.default_shift_in}`) : null,
        default_shift_out: input.default_shift_out ? new Date(`2000-01-01T${input.default_shift_out}`) : null,
        weekly_hours: input.weekly_hours ?? null,
        annual_leave_balance: input.annual_leave_balance ?? null,
        casual_leave_balance: input.casual_leave_balance ?? null,
        sick_leave_balance: input.sick_leave_balance ?? null,
        total_leave_balance: input.total_leave_balance ?? null,
        company_id: companyId,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: EmployeePatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<EmployeeRow | undefined> {
    const set: Record<string, unknown> = {
      version: sql`version + 1`,
      updated_at: new Date(),
    };
    const assign = <K extends keyof EmployeePatch>(key: K, value: EmployeePatch[K] | undefined) => {
      if (value !== undefined) (set as Record<string, unknown>)[key] = value;
    };
    for (const key of [
      'acronym', 'title', 'name', 'father_name', 'designation_id', 'ojds',
      'employee_type_id', 'department_id', 'monthly_salary', 'overtime_factor',
      'allowance', 'nic_number', 'address', 'contact', 'qualification',
      'join_date', 'resign_date', 'default_shift_in', 'default_shift_out',
      'weekly_hours', 'annual_leave_balance', 'casual_leave_balance',
      'sick_leave_balance', 'total_leave_balance', 'status_id',
    ] as const) {
      assign(key, patch[key]);
    }
    if (patch.join_date !== undefined) {
      set.join_date = patch.join_date ? new Date(patch.join_date) : null;
    }
    if (patch.resign_date !== undefined) {
      set.resign_date = patch.resign_date ? new Date(patch.resign_date) : null;
    }
    if (patch.default_shift_in !== undefined) {
      set.default_shift_in = patch.default_shift_in
        ? new Date(`2000-01-01T${patch.default_shift_in}`)
        : null;
    }
    if (patch.default_shift_out !== undefined) {
      set.default_shift_out = patch.default_shift_out
        ? new Date(`2000-01-01T${patch.default_shift_out}`)
        : null;
    }
    return executor
      .updateTable('employees')
      .set(set as never)
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst();
  }
}
