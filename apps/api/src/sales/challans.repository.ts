import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type {
  Database,
  DeliveryChallanItemRow,
  DeliveryChallanRow,
  InvoiceRow,
} from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

/** Repository for DCHLN + DITEM (delivery_challans / delivery_challan_items). */
@Injectable()
export class ChallansRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number },
  ): Promise<Paginated<DeliveryChallanRow>> {
    let q = this.db
      .selectFrom('delivery_challans')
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
    return { data: rows as DeliveryChallanRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<DeliveryChallanRow | undefined> {
    return executor
      .selectFrom('delivery_challans')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<DeliveryChallanRow | undefined>;
  }

  listItems(challanId: number, executor: Executor = this.db): Promise<DeliveryChallanItemRow[]> {
    return executor
      .selectFrom('delivery_challan_items')
      .selectAll()
      .where('delivery_challan_id', '=', challanId)
      .orderBy('id')
      .execute() as Promise<DeliveryChallanItemRow[]>;
  }

  /** invoice_convert() — Challan -> Invoice + copied lines. */
  async convert(id: number, executor: Executor): Promise<InvoiceRow> {
    const res = await sql<InvoiceRow>`select * from invoice_convert(${id})`.execute(executor);
    const row = res.rows[0];
    if (!row) throw new Error('invoice_convert returned no row');
    return row;
  }
}
