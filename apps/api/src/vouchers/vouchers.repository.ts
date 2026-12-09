import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, VoucherRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface VoucherCreate {
  company_id: number;
  voucher_type_id: number;
  voucher_date: string;
  account_id: number;
  department_id?: number | null;
  cost_center_id?: number | null;
  title?: string | null;
  description?: string | null;
  amount: string;
  invoice_number?: string | null;
  cheque_number?: string | null;
  month?: string | null;
}

/** Fields editable while the voucher is still a draft. */
export interface VoucherPatch {
  title?: string | null;
  description?: string | null;
  voucher_date?: string;
  account_id?: number;
  department_id?: number | null;
  cost_center_id?: number | null;
  invoice_number?: string | null;
  cheque_number?: string | null;
  month?: string | null;
}

const EDITABLE = [
  'title',
  'description',
  'voucher_date',
  'account_id',
  'department_id',
  'cost_center_id',
  'invoice_number',
  'cheque_number',
  'month',
] as const;

/**
 * Repository for TRANS vouchers. All writes go through the ported
 * PL/pgSQL procedures (migration 0010) so numbering, balance legs,
 * cost-center funds and period checks stay inside one transaction.
 */
@Injectable()
export class VouchersRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number },
  ): Promise<Paginated<VoucherRow>> {
    let q = this.db
      .selectFrom('vouchers')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.status_id !== undefined) {
      q = q.where('status_id', '=', params.status_id);
    }
    if (params.q) {
      q = q.where((eb) =>
        eb.or([
          eb('number', 'ilike', `%${params.q}%`),
          eb('title', 'ilike', `%${params.q}%`),
          eb('description', 'ilike', `%${params.q}%`),
          eb('invoice_number', 'ilike', `%${params.q}%`),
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
    return { data: rows as VoucherRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, trx?: Executor): Promise<VoucherRow | undefined> {
    return (trx ?? this.db)
      .selectFrom('vouchers')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<VoucherRow | undefined>;
  }

  /** voucher_create_draft() — numbering, period and account checks in DB. */
  async createDraft(input: VoucherCreate, trx: Executor): Promise<VoucherRow> {
    const res = await sql<VoucherRow>`
      select * from voucher_create_draft(
        ${input.company_id}, ${input.voucher_type_id}, ${input.voucher_date}::timestamptz,
        ${input.account_id}, ${input.department_id ?? null}, ${input.cost_center_id ?? null},
        ${input.title ?? null}, ${input.description ?? null}, ${input.amount}::numeric,
        ${input.invoice_number ?? null}, ${input.cheque_number ?? null}, ${input.month ?? null}
      )`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('voucher_create_draft returned no row');
    return row;
  }

  /** Draft-only meta edit; optimistic lock on version. Undefined = conflict. */
  async updateDraft(
    id: number,
    patch: VoucherPatch,
    expectedVersion: number,
    trx?: Executor,
  ): Promise<VoucherRow | undefined> {
    const executor = trx ?? this.db;
    const set: Record<string, unknown> = { version: sql`version + 1`, updated_at: new Date() };
    for (const key of EDITABLE) {
      if (patch[key] !== undefined) set[key] = patch[key];
    }
    return executor
      .updateTable('vouchers')
      .set(set as never)
      .where('id', '=', id)
      .where('status_id', '=', 10) // drafts only
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst() as Promise<VoucherRow | undefined>;
  }

  /** voucher_transition(id, from, to) — guarded status move. */
  async transition(id: number, from: number, to: number, trx: Executor): Promise<VoucherRow> {
    const res = await sql<VoucherRow>`
      select * from voucher_transition(${id}, ${from}, ${to})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('voucher_transition returned no row');
    return row;
  }

  /** voucher_post(id) — books balanced legs + cost-center funds. */
  async post(id: number, trx: Executor): Promise<VoucherRow> {
    const res = await sql<VoucherRow>`select * from voucher_post(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('voucher_post returned no row');
    return row;
  }

  /** voucher_reverse(id) — mirror voucher + swapped legs; original -> Reversed. */
  async reverse(id: number, trx: Executor): Promise<VoucherRow> {
    const res = await sql<VoucherRow>`select * from voucher_reverse(${id})`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('voucher_reverse returned no row');
    return row;
  }
}
