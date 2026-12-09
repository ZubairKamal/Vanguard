import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, SpecialJournalRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface SpecialJournalCreate {
  company_id: number;
  voucher_type_id: number; // 11 payable, 12 receivable
  vendor_id?: number | null;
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

  /** special_journal_reverse(id) — mirror legs, original -> Reversed. */
  async reverse(id: number, trx: Executor): Promise<SpecialJournalRow> {
    const res = await sql<SpecialJournalRow>`select * from special_journal_reverse(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('special_journal_reverse returned no row');
    return row;
  }
}
