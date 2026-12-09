import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, AccountingPeriodRow, AccountBalanceRow } from '@vanguard/db';

type Executor = Kysely<Database> | Transaction<Database>;

export interface TrialBalanceRow {
  account_id: number;
  account_name: string;
  parent_type: number | null;
  debit: string;
  credit: string;
  net: string;
}

export interface AccountLedgerRow {
  entry_id: number;
  entry_date: Date;
  pair_number: string | null;
  direction: string;
  amount: string;
  title: string | null;
  description: string | null;
  reference_type: string | null;
  running_balance: string;
}

export interface PeriodCloseInput {
  company_id: number;
  year: number;
  month: number;
  user_id: number;
}

/** Read-side repository for ledger reports and period closing. */
@Injectable()
export class LedgerRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  /** trial_balance() — posted legs grouped by account. */
  async trialBalance(
    companyId: number,
    from: string | null,
    to: string | null,
  ): Promise<TrialBalanceRow[]> {
    const res = await sql<TrialBalanceRow>`
      select * from trial_balance(${companyId}, ${from}::timestamptz, ${to}::timestamptz)`.execute(this.db);
    return res.rows;
  }

  /** account_ledger() — posted legs for one account with running balance. */
  async accountLedger(
    companyId: number,
    accountId: number,
    from: string | null,
    to: string | null,
  ): Promise<AccountLedgerRow[]> {
    const res = await sql<AccountLedgerRow>`
      select * from account_ledger(${companyId}, ${accountId}, ${from}::timestamptz, ${to}::timestamptz)`.execute(this.db);
    return res.rows;
  }

  /** Current stored balances per account (GLDGR). */
  listBalances(companyId: number): Promise<AccountBalanceRow[]> {
    return this.db
      .selectFrom('account_balances')
      .selectAll()
      .where('company_id', '=', companyId)
      .orderBy('account_id')
      .execute() as Promise<AccountBalanceRow[]>;
  }

  listPeriods(companyId: number): Promise<AccountingPeriodRow[]> {
    return this.db
      .selectFrom('accounting_periods')
      .selectAll()
      .where('company_id', '=', companyId)
      .orderBy('year', 'desc')
      .orderBy('month', 'desc')
      .execute() as Promise<AccountingPeriodRow[]>;
  }

  /** accounting_period_close() — upserts the period as closed. */
  async closePeriod(input: PeriodCloseInput, trx: Executor): Promise<AccountingPeriodRow> {
    const res = await sql<AccountingPeriodRow>`
      select * from accounting_period_close(${input.company_id}, ${input.year}, ${input.month}, ${input.user_id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('accounting_period_close returned no row');
    return row;
  }

  /** Is the given year/month closed for the company? (absent row = open) */
  async isPeriodClosed(companyId: number, year: number, month: number): Promise<boolean> {
    const row = await this.db
      .selectFrom('accounting_periods')
      .select('status')
      .where('company_id', '=', companyId)
      .where('year', '=', year)
      .where('month', '=', month)
      .executeTakeFirst();
    return row?.status === 'closed';
  }
}
