import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, SpecialJournalPaymentRow, SpecialJournalRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface SpecialJournalCreate {
  company_id: number;
  voucher_type_id: number; // 11 payable, 12 receivable
  vendor_id?: number | null;
  customer_id?: number | null;
  amount: string;
  entry_date: string;
  due_date?: string | null;
  invoice_number?: string | null;
  department_id?: number | null;
  account_id: number;
  cost_center_id?: number | null;
  description?: string | null;
  job_card_id?: number | null;
}

/** Fields editable while the entry is still a draft. */
export interface SpecialJournalPatch {
  vendor_id?: number | null;
  customer_id?: number | null;
  amount?: string;
  entry_date?: string;
  due_date?: string | null;
  invoice_number?: string | null;
  department_id?: number | null;
  account_id?: number;
  cost_center_id?: number | null;
  description?: string | null;
  job_card_id?: number | null;
}

const EDITABLE = [
  'vendor_id',
  'customer_id',
  'amount',
  'entry_date',
  'due_date',
  'invoice_number',
  'department_id',
  'account_id',
  'cost_center_id',
  'description',
  'job_card_id',
] as const;

/**
 * Repository for SPJNL special journals (payables/receivables).
 * Writes go through the ported PL/pgSQL procedures (migration 0010);
 * posting books the AP/AR control-account legs atomically.
 */
@Injectable()
export class SpecialJournalsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number; voucher_type_id?: number },
  ): Promise<Paginated<SpecialJournalRow>> {
    let q = this.db
      .selectFrom('special_journals')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.status_id !== undefined) {
      q = q.where('status_id', '=', params.status_id);
    }
    if (params.voucher_type_id !== undefined) {
      q = q.where('voucher_type_id', '=', params.voucher_type_id);
    }
    if (params.q) {
      q = q.where((eb) =>
        eb.or([
          eb('invoice_number', 'ilike', `%${params.q}%`),
          eb('description', 'ilike', `%${params.q}%`),
        ]),
      );
    }
    const [rows, count] = await Promise.all([
      q.orderBy('id', 'desc').limit(params.pageSize).offset(params.offset).execute(),
      q
        .clearSelect()
        .clearOrderBy()
        .select((eb) => eb.fn.countAll<number>().as('c'))
        .executeTakeFirstOrThrow(),
    ]);
    return { data: rows as SpecialJournalRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, trx?: Executor): Promise<SpecialJournalRow | undefined> {
    return (trx ?? this.db)
      .selectFrom('special_journals')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<SpecialJournalRow | undefined>;
  }

  /** special_journal_create_draft() — period/type/account/vendor checks in DB. */
  async createDraft(input: SpecialJournalCreate, trx: Executor): Promise<SpecialJournalRow> {
    const res = await sql<SpecialJournalRow>`
      select * from special_journal_create_draft(
        ${input.company_id}, ${input.voucher_type_id}, ${input.vendor_id ?? null},
        ${input.amount}::numeric, ${input.entry_date}::timestamptz,
        ${input.due_date ?? null}::timestamptz, ${input.invoice_number ?? null},
        ${input.department_id ?? null}, ${input.account_id}, ${input.cost_center_id ?? null},
        ${input.description ?? null}, ${input.job_card_id ?? null}
      )`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_create_draft returned no row');
    return row;
  }

  /** Draft-only edit; optimistic lock on version. Undefined = conflict. */
  async updateDraft(
    id: number,
    patch: SpecialJournalPatch,
    expectedVersion: number,
    trx?: Executor,
  ): Promise<SpecialJournalRow | undefined> {
    const executor = trx ?? this.db;
    const set: Record<string, unknown> = { version: sql`version + 1`, updated_at: new Date() };
    for (const key of EDITABLE) {
      if (patch[key] !== undefined) set[key] = patch[key];
    }
    return executor
      .updateTable('special_journals')
      .set(set as never)
      .where('id', '=', id)
      .where('status_id', '=', 10)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst() as Promise<SpecialJournalRow | undefined>;
  }

  /** special_journal_transition(id, from, to). */
  async transition(id: number, from: number, to: number, trx: Executor): Promise<SpecialJournalRow> {
    const res = await sql<SpecialJournalRow>`
      select * from special_journal_transition(${id}, ${from}, ${to})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_transition returned no row');
    return row;
  }

  /** special_journal_post(id) — books AP/AR legs. */
  async post(id: number, trx: Executor): Promise<SpecialJournalRow> {
    const res = await sql<SpecialJournalRow>`select * from special_journal_post(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_post returned no row');
    return row;
  }

  /** special_journal_pay() — posts receipt/payment legs + payment row. */
  async pay(
    id: number,
    amount: string,
    accountId: number,
    paymentDate: string,
    description: string | null,
    trx: Executor,
  ): Promise<SpecialJournalPaymentRow> {
    const res = await sql<SpecialJournalPaymentRow>`
      select * from special_journal_pay(
        ${id}, ${amount}::numeric, ${accountId}, ${paymentDate}::timestamptz, ${description})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_pay returned no row');
    return row;
  }

  listPayments(specialJournalId: number, companyId: number): Promise<SpecialJournalPaymentRow[]> {
    return this.db
      .selectFrom('special_journal_payments')
      .selectAll()
      .where('special_journal_id', '=', specialJournalId)
      .where('company_id', '=', companyId)
      .orderBy('payment_date')
      .execute() as Promise<SpecialJournalPaymentRow[]>;
  }

  findPayment(id: number, companyId: number, executor: Executor = this.db) {
    return executor
      .selectFrom('special_journal_payments')
      .selectAll()
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst() as Promise<SpecialJournalPaymentRow | undefined>;
  }

  /** special_journal_payment_reverse() — mirror legs, restores paid_amount. */
  async reversePayment(id: number, trx: Executor): Promise<SpecialJournalPaymentRow> {
    const res = await sql<SpecialJournalPaymentRow>`
      select * from special_journal_payment_reverse(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_payment_reverse returned no row');
    return row;
  }

  /**
   * Aging buckets per party for posted documents with an open balance.
   * Outstanding = amount - paid_amount; reversed/discarded/draft excluded.
   */
  async aging(companyId: number, voucherTypeId: number, asOf: string) {
    const isReceivable = voucherTypeId === 12;
    const partyJoin = isReceivable
      ? sql`left join customers cu on cu.id = sj.customer_id`
      : sql`left join vendors ve on ve.id = sj.vendor_id`;
    const partyName = isReceivable ? sql`cu.name` : sql`ve.name`;
    return sql<{
      party_id: number | null;
      party_name: string | null;
      current: string;
      days_1_30: string;
      days_31_60: string;
      days_61_90: string;
      days_90_plus: string;
      total: string;
    }>`
      select coalesce(sj.customer_id, sj.vendor_id) as party_id,
             ${partyName} as party_name,
             coalesce(sum(case when sj.due_date is null or sj.due_date >= ${asOf}::date then sj.amount - coalesce(sj.paid_amount,0) else 0 end),0) as current,
             coalesce(sum(case when sj.due_date < ${asOf}::date and sj.due_date >= (${asOf}::date - 30) then sj.amount - coalesce(sj.paid_amount,0) else 0 end),0) as days_1_30,
             coalesce(sum(case when sj.due_date < (${asOf}::date - 30) and sj.due_date >= (${asOf}::date - 60) then sj.amount - coalesce(sj.paid_amount,0) else 0 end),0) as days_31_60,
             coalesce(sum(case when sj.due_date < (${asOf}::date - 60) and sj.due_date >= (${asOf}::date - 90) then sj.amount - coalesce(sj.paid_amount,0) else 0 end),0) as days_61_90,
             coalesce(sum(case when sj.due_date < (${asOf}::date - 90) then sj.amount - coalesce(sj.paid_amount,0) else 0 end),0) as days_90_plus,
             coalesce(sum(sj.amount - coalesce(sj.paid_amount,0)),0) as total
        from special_journals sj
        ${partyJoin}
       where sj.company_id = ${companyId}
         and sj.voucher_type_id = ${voucherTypeId}
         and sj.status_id = 90
         and sj.amount - coalesce(sj.paid_amount,0) > 0
       group by coalesce(sj.customer_id, sj.vendor_id), ${partyName}
       order by total desc`.execute(this.db).then((r) => r.rows);
  }

  /** Posted docs past due with an open balance. */
  async overdue(companyId: number, voucherTypeId: number | undefined) {
    let q = this.db
      .selectFrom('special_journals as sj')
      .leftJoin('customers as cu', 'cu.id', 'sj.customer_id')
      .leftJoin('vendors as ve', 've.id', 'sj.vendor_id')
      .select([
        'sj.id',
        'sj.invoice_number',
        'sj.description',
        'sj.voucher_type_id',
        'sj.entry_date',
        'sj.due_date',
        'sj.amount',
        'sj.paid_amount',
        sql<string>`sj.amount - coalesce(sj.paid_amount,0)`.as('outstanding'),
        sql<number | null>`coalesce(sj.customer_id, sj.vendor_id)`.as('party_id'),
        sql<string | null>`coalesce(cu.name, ve.name)`.as('party_name'),
      ])
      .where('sj.company_id', '=', companyId)
      .where('sj.status_id', '=', 90)
      .where('sj.due_date', 'is not', null)
      .where('sj.due_date', '<', sql<Date>`now()`)
      .where(sql<boolean>`sj.amount - coalesce(sj.paid_amount,0) > 0`);
    if (voucherTypeId !== undefined) {
      q = q.where('sj.voucher_type_id', '=', voucherTypeId);
    }
    return q.orderBy('sj.due_date').execute();
  }

  /** special_journal_reverse(id) — mirror legs, original -> Reversed. */
  async reverse(id: number, trx: Executor): Promise<SpecialJournalRow> {
    const res = await sql<SpecialJournalRow>`select * from special_journal_reverse(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_reverse returned no row');
    return row;
  }
}
