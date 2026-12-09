import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type {
  Database,
  QuotationItemRow,
  QuotationRow,
  SalesOrderRow,
} from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';
import type { DocLineInput } from './pipeline';

type Executor = Kysely<Database> | Transaction<Database>;

export interface QuotationCreate {
  customer_id: number;
  customer_reference?: string | null;
  customer_reference_date?: string | null;
  quotation_reference?: string | null;
  quotation_reference_date?: string | null;
  payment_term_days?: number | null;
  items: DocLineInput[];
  idempotency_key?: string;
}

export interface QuotationPatch {
  customer_reference?: string | null;
  customer_reference_date?: string | null;
  quotation_reference?: string | null;
  quotation_reference_date?: string | null;
  payment_term_days?: number | null;
  status_id?: number;
  items?: DocLineInput[];
}

/** Repository for QUOTN + QITEM — header amount = SUM(qty x rate). */
@Injectable()
export class QuotationsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number },
  ): Promise<Paginated<QuotationRow>> {
    let q = this.db
      .selectFrom('quotations')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.status_id !== undefined) q = q.where('status_id', '=', params.status_id);
    if (params.q) {
      q = q.where((eb) =>
        eb.or([
          eb('customer_reference', 'ilike', `%${params.q}%`),
          eb('quotation_reference', 'ilike', `%${params.q}%`),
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
    return { data: rows as QuotationRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<QuotationRow | undefined> {
    return executor
      .selectFrom('quotations')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<QuotationRow | undefined>;
  }

  listItems(quotationId: number, executor: Executor = this.db): Promise<QuotationItemRow[]> {
    return executor
      .selectFrom('quotation_items')
      .selectAll()
      .where('quotation_id', '=', quotationId)
      .orderBy('id')
      .execute() as Promise<QuotationItemRow[]>;
  }

  async create(
    companyId: number,
    input: Omit<QuotationCreate, 'items'> & { amount: string },
    items: DocLineInput[],
    executor: Executor,
  ): Promise<QuotationRow> {
    const header = await executor
      .insertInto('quotations')
      .values({
        customer_id: input.customer_id,
        customer_reference: input.customer_reference ?? null,
        customer_reference_date: input.customer_reference_date
          ? new Date(input.customer_reference_date)
          : null,
        quotation_reference: input.quotation_reference ?? null,
        quotation_reference_date: input.quotation_reference_date
          ? new Date(input.quotation_reference_date)
          : null,
        amount: input.amount,
        payment_term_days: input.payment_term_days ?? null,
        company_id: companyId,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    if (items.length > 0) {
      await executor
        .insertInto('quotation_items')
        .values(
          items.map((l) => ({
            quotation_id: header.id,
            item_id: l.item_id,
            quantity: l.quantity,
            rate: String(l.rate),
            description: l.description ?? null,
            company_id: companyId,
          })),
        )
        .execute();
    }
    return header;
  }

  /** Version-checked header patch; returns undefined on conflict. */
  async updateHeader(
    id: number,
    patch: QuotationPatch,
    amount: string | undefined,
    expectedVersion: number,
    executor: Executor,
  ): Promise<QuotationRow | undefined> {
    const set: Record<string, unknown> = {
      version: sql`version + 1`,
      updated_at: new Date(),
    };
    for (const key of [
      'customer_reference',
      'customer_reference_date',
      'quotation_reference',
      'quotation_reference_date',
      'payment_term_days',
      'status_id',
    ] as const) {
      if (patch[key] !== undefined) {
        const v = patch[key];
        set[key] = typeof v === 'string' && key.endsWith('_date') ? new Date(v) : v;
      }
    }
    if (amount !== undefined) set.amount = amount;
    return executor
      .updateTable('quotations')
      .set(set as never)
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst() as Promise<QuotationRow | undefined>;
  }

  async replaceItems(
    quotationId: number,
    companyId: number,
    items: DocLineInput[],
    executor: Executor,
  ): Promise<void> {
    await executor.deleteFrom('quotation_items').where('quotation_id', '=', quotationId).execute();
    if (items.length > 0) {
      await executor
        .insertInto('quotation_items')
        .values(
          items.map((l) => ({
            quotation_id: quotationId,
            item_id: l.item_id,
            quantity: l.quantity,
            rate: String(l.rate),
            description: l.description ?? null,
            company_id: companyId,
          })),
        )
        .execute();
    }
  }

  /** quotation_convert() — creates the sales order + copies the lines. */
  async convert(id: number, executor: Executor): Promise<SalesOrderRow> {
    const res = await sql<SalesOrderRow>`select * from quotation_convert(${id})`.execute(executor);
    const row = res.rows[0];
    if (!row) throw new Error('quotation_convert returned no row');
    return row;
  }
}
