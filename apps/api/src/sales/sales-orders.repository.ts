import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type {
  Database,
  JobCardRow,
  SalesOrderItemRow,
  SalesOrderRow,
} from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

/** Spec fields carried into print_jobs/job_cards (all optional). */
export interface JobSpecInput {
  job_type?: string | null;
  board_size?: string | null;
  press_size?: string | null;
  cut_size?: string | null;
  press_uploads?: number | null;
  sheet_size?: string | null;
  colors?: number | null;
  sides?: number | null;
  rate?: number | string | null;
  press_quantity?: number | null;
  cut_quantity?: number | null;
  remarks?: string | null;
}

export interface JobCardCreateInput {
  machine_id: number;
  vendor_id: number;
  job?: JobSpecInput;
  idempotency_key?: string;
}

/** Repository for PORDR + PITEM (sales_orders / sales_order_items). */
@Injectable()
export class SalesOrdersRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number },
  ): Promise<Paginated<SalesOrderRow>> {
    let q = this.db
      .selectFrom('sales_orders')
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
    return { data: rows as SalesOrderRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<SalesOrderRow | undefined> {
    return executor
      .selectFrom('sales_orders')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<SalesOrderRow | undefined>;
  }

  listItems(salesOrderId: number, executor: Executor = this.db): Promise<SalesOrderItemRow[]> {
    return executor
      .selectFrom('sales_order_items')
      .selectAll()
      .where('sales_order_id', '=', salesOrderId)
      .orderBy('id')
      .execute() as Promise<SalesOrderItemRow[]>;
  }

  /** job_card_create_from_order() — stock check + print job + job card. */
  async createJobCard(
    salesOrderId: number,
    input: JobCardCreateInput,
    executor: Executor,
  ): Promise<JobCardRow> {
    const job = input.job ?? {};
    const res = await sql<JobCardRow>`select * from job_card_create_from_order(
      ${salesOrderId}, ${input.machine_id}, ${input.vendor_id}, ${JSON.stringify(job)}::jsonb)`.execute(executor);
    const row = res.rows[0];
    if (!row) throw new Error('job_card_create_from_order returned no row');
    return row;
  }
}
