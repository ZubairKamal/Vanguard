import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, JournalEntryRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface JournalLegInput {
  account_id: number;
  amount: string;
  direction: 'debit' | 'credit';
  department_id?: number | null;
  vendor_id?: number | null;
  employee_type_id?: number | null;
}

export interface JournalDocumentCreate {
  company_id: number;
  entry_date: string;
  title?: string | null;
  description?: string | null;
  month?: string | null;
  legs: JournalLegInput[];
  reference_type?: string | null;
  reference_id?: number | null;
}

/** Document-level fields editable while every leg is still a draft. */
export interface JournalPairPatch {
  title?: string | null;
  description?: string | null;
  entry_date?: string;
  month?: string | null;
}

const PAIR_EDITABLE = ['title', 'description', 'entry_date', 'month'] as const;

/**
 * Repository for GJRNL journal entries. A "document" is a pair_number
 * group of legs; all writes go through journal_document_create and the
 * journal_* transition functions (migration 0010), which enforce the
 * deferred debit=credit constraint trigger at commit.
 */
@Injectable()
export class JournalEntriesRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number; pair?: string },
  ): Promise<Paginated<JournalEntryRow>> {
    let q = this.db
      .selectFrom('journal_entries')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.status_id !== undefined) {
      q = q.where('status_id', '=', params.status_id);
    }
    if (params.pair) {
      q = q.where('pair_number', '=', params.pair);
    }
    if (params.q) {
      q = q.where((eb) =>
        eb.or([
          eb('pair_number', 'ilike', `%${params.q}%`),
          eb('title', 'ilike', `%${params.q}%`),
          eb('description', 'ilike', `%${params.q}%`),
        ]),
      );
    }
    const [rows, count] = await Promise.all([
      q.orderBy('id').limit(params.pageSize).offset(params.offset).execute(),
      q
        .clearSelect()
        .clearOrderBy()
        .select((eb) => eb.fn.countAll<number>().as('c'))
        .executeTakeFirstOrThrow(),
    ]);
    return { data: rows as JournalEntryRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, trx?: Executor): Promise<JournalEntryRow | undefined> {
    return (trx ?? this.db)
      .selectFrom('journal_entries')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<JournalEntryRow | undefined>;
  }

  /** All legs of a document, ordered by id. */
  findPair(
    companyId: number,
    pairNumber: string,
    trx?: Executor,
  ): Promise<JournalEntryRow[]> {
    return (trx ?? this.db)
      .selectFrom('journal_entries')
      .selectAll()
      .where('company_id', '=', companyId)
      .where('pair_number', '=', pairNumber)
      .orderBy('id')
      .execute() as Promise<JournalEntryRow[]>;
  }

  /** journal_document_create() — validates balance, inserts all legs. */
  async createDocument(input: JournalDocumentCreate, trx: Executor): Promise<JournalEntryRow[]> {
    const legs = JSON.stringify(input.legs);
    const res = await sql<JournalEntryRow>`
      select * from journal_document_create(
        ${input.company_id}, ${input.entry_date}::timestamptz,
        ${input.title ?? null}, ${input.description ?? null}, ${input.month ?? null},
        ${legs}::jsonb, 10,
        ${input.reference_type ?? null}, ${input.reference_id ?? null}
      )`.execute(trx);
    return res.rows;
  }

  /**
   * Draft-only document edit: updates meta fields on every leg of the pair.
   * Guarded by status_id=10 and the anchor leg's version — returns the
   * number of legs updated (caller compares with the leg count).
   */
  async updatePairMeta(
    companyId: number,
    pairNumber: string,
    patch: JournalPairPatch,
    expectedVersion: number,
    trx: Executor,
  ): Promise<number> {
    const set: Record<string, unknown> = { version: sql`version + 1`, updated_at: new Date() };
    for (const key of PAIR_EDITABLE) {
      if (patch[key] !== undefined) set[key] = patch[key];
    }
    const res = await trx
      .updateTable('journal_entries')
      .set(set as never)
      .where('company_id', '=', companyId)
      .where('pair_number', '=', pairNumber)
      .where('status_id', '=', 10)
      .where('version', '=', expectedVersion)
      .executeTakeFirst();
    return Number(res.numUpdatedRows ?? 0);
  }

  /** Discard a draft document: all legs 10 -> 40. Returns legs updated. */
  async discardPair(
    companyId: number,
    pairNumber: string,
    expectedVersion: number,
    trx: Executor,
  ): Promise<number> {
    const res = await trx
      .updateTable('journal_entries')
      .set({ status_id: 40, version: sql`version + 1`, updated_at: new Date() })
      .where('company_id', '=', companyId)
      .where('pair_number', '=', pairNumber)
      .where('status_id', '=', 10)
      .where('version', '=', expectedVersion)
      .executeTakeFirst();
    return Number(res.numUpdatedRows ?? 0);
  }

  /** journal_approve(id) — whole pair 10 -> 20. */
  async approve(id: number, trx: Executor): Promise<JournalEntryRow[]> {
    const res = await sql<JournalEntryRow>`select * from journal_approve(${id})`.execute(trx);
    return res.rows;
  }

  /** journal_post(id) — whole pair 20 -> 90 + balance application. */
  async post(id: number, trx: Executor): Promise<JournalEntryRow[]> {
    const res = await sql<JournalEntryRow>`select * from journal_post(${id})`.execute(trx);
    return res.rows;
  }

  /** journal_reverse(id) — mirror pair posted, original pair -> 70. */
  async reverse(id: number, trx: Executor): Promise<JournalEntryRow[]> {
    const res = await sql<JournalEntryRow>`select * from journal_reverse(${id})`.execute(trx);
    return res.rows;
  }
}
