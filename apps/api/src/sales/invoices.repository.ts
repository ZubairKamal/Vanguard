import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type {
  Database,
  InvoiceItemRow,
  InvoiceRow,
} from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

/** Repository for INVCE + IITEM (invoices / invoice_items) + invoice_post(). */
@Injectable()
export class InvoicesRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number },
  ): Promise<Paginated<InvoiceRow>> {
    let q = this.db
      .selectFrom('invoices')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.status_id !== undefined) q = q.where('status_id', '=', params.status_id);
    const [rows, count] = await Promise.all([
      q.orderBy('id', 'desc').limit(params.pageSize).offset(params.offset).execute(),
      q
        .clearSelect()
        .clearOrderBy()
        .select((eb) => eb.fn.countAll<number>().as('c'))
        .executeTakeFirstOrThrow(),
    ]);
    return { data: rows as InvoiceRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<InvoiceRow | undefined> {
    return executor
      .selectFrom('invoices')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<InvoiceRow | undefined>;
  }

  listItems(invoiceId: number, executor: Executor = this.db): Promise<InvoiceItemRow[]> {
    return executor
      .selectFrom('invoice_items')
      .selectAll()
      .where('invoice_id', '=', invoiceId)
      .orderBy('id')
      .execute() as Promise<InvoiceItemRow[]>;
  }

  /** invoice_post() — journal legs + stock issue, atomically. */
  async post(id: number, executor: Executor): Promise<InvoiceRow> {
    const res = await sql<InvoiceRow>`select * from invoice_post(${id})`.execute(executor);
    const row = res.rows[0];
    if (!row) throw new Error('invoice_post returned no row');
    return row;
  }
}
