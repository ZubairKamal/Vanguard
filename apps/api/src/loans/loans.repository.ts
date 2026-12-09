import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, EmployeeLoanRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface EmployeeLoanListRow extends EmployeeLoanRow {
  employee_name: string | null;
  employee_acronym: string | null;
}

export interface EmployeeLoanCreate {
  employee_id: number;
  principal: string;
  installment_amount: string;
  total_installments: number;
  loan_date: string; // YYYY-MM-DD
  description?: string | null;
}

export interface EmployeeLoanPatch {
  installment_amount?: string;
  total_installments?: number;
  loan_date?: string;
  description?: string | null;
  status_id?: number;
}

/** Kysely repository for the employee loan register (employee_loans). */
@Injectable()
export class LoansRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { employeeId?: number },
    executor: Executor = this.db,
  ): Promise<Paginated<EmployeeLoanListRow>> {
    let query = executor
      .selectFrom('employee_loans as l')
      .innerJoin('employees as e', 'e.id', 'l.employee_id')
      .where('l.company_id', '=', companyId)
      .selectAll('l')
      .select(['e.name as employee_name', 'e.acronym as employee_acronym']);
    let countQuery = executor.selectFrom('employee_loans').where('company_id', '=', companyId);
    if (params.employeeId !== undefined) {
      query = query.where('l.employee_id', '=', params.employeeId);
      countQuery = countQuery.where('employee_id', '=', params.employeeId);
    }
    const [rows, count] = await Promise.all([
      query.orderBy('l.id', 'desc').limit(params.pageSize).offset(params.offset).execute(),
      countQuery.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow(),
    ]);
    return { data: rows as EmployeeLoanListRow[], total: count.total, page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<EmployeeLoanRow | undefined> {
    return executor.selectFrom('employee_loans').selectAll().where('id', '=', id).executeTakeFirst();
  }

  async create(
    companyId: number,
    input: EmployeeLoanCreate,
    executor: Executor = this.db,
  ): Promise<EmployeeLoanRow> {
    return executor
      .insertInto('employee_loans')
      .values({
        employee_id: input.employee_id,
        company_id: companyId,
        principal: input.principal,
        installment_amount: input.installment_amount,
        total_installments: input.total_installments,
        paid_installments: 0,
        remaining: input.principal,
        loan_date: new Date(`${input.loan_date}T00:00:00`),
        description: input.description ?? null,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: EmployeeLoanPatch & { remaining?: string; paid_installments?: number },
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<EmployeeLoanRow | undefined> {
    return executor
      .updateTable('employee_loans')
      .set({
        ...(patch.installment_amount !== undefined ? { installment_amount: patch.installment_amount } : {}),
        ...(patch.total_installments !== undefined ? { total_installments: patch.total_installments } : {}),
        ...(patch.loan_date !== undefined ? { loan_date: new Date(`${patch.loan_date}T00:00:00`) } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.status_id !== undefined ? { status_id: patch.status_id } : {}),
        ...(patch.remaining !== undefined ? { remaining: patch.remaining } : {}),
        ...(patch.paid_installments !== undefined ? { paid_installments: patch.paid_installments } : {}),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst();
  }
}
