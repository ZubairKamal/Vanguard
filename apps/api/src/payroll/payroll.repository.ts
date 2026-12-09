import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, PayrollEntryRow, PayrollRunRow } from '@vanguard/db';

type Executor = Kysely<Database> | Transaction<Database>;

export interface PayrollEntryListRow extends PayrollEntryRow {
  employee_name: string | null;
  employee_acronym: string | null;
}

/** Repository for payroll runs — all writes go through PL/pgSQL functions. */
@Injectable()
export class PayrollRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async generate(companyId: number, month: string, trx: Executor): Promise<PayrollRunRow> {
    const res = await sql<PayrollRunRow>`
      select * from payroll_generate(${companyId}, ${month}::date)`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('payroll_generate returned no row');
    return row;
  }

  list(companyId: number, executor: Executor = this.db): Promise<PayrollRunRow[]> {
    return executor
      .selectFrom('payroll_runs')
      .selectAll()
      .where('company_id', '=', companyId)
      .orderBy('period_month', 'desc')
      .execute();
  }

  findById(id: number, executor: Executor = this.db): Promise<PayrollRunRow | undefined> {
    return executor.selectFrom('payroll_runs').selectAll().where('id', '=', id).executeTakeFirst();
  }

  entries(runId: number, executor: Executor = this.db): Promise<PayrollEntryListRow[]> {
    return executor
      .selectFrom('payroll_entries as pe')
      .innerJoin('employees as e', 'e.id', 'pe.employee_id')
      .where('pe.payroll_run_id', '=', runId)
      .selectAll('pe')
      .select(['e.name as employee_name', 'e.acronym as employee_acronym'])
      .orderBy('e.name')
      .execute() as Promise<PayrollEntryListRow[]>;
  }

  async transition(id: number, to: number, trx: Executor): Promise<PayrollRunRow> {
    const res = await sql<PayrollRunRow>`
      select * from payroll_transition(${id}, ${to})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('payroll_transition returned no row');
    return row;
  }

  async post(id: number, accountId: number, payDate: string, trx: Executor): Promise<PayrollRunRow> {
    const res = await sql<PayrollRunRow>`
      select * from payroll_post(${id}, ${accountId}, ${payDate}::timestamptz)`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('payroll_post returned no row');
    return row;
  }

  async reverse(id: number, trx: Executor): Promise<PayrollRunRow> {
    const res = await sql<PayrollRunRow>`select * from payroll_reverse(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('payroll_reverse returned no row');
    return row;
  }
}
