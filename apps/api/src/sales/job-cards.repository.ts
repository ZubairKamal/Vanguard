import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, DeliveryChallanRow, JobCardRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

/** Repository for JCARD (job_cards) + challan_convert(). */
@Injectable()
export class JobCardsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams & { status_id?: number },
  ): Promise<Paginated<JobCardRow>> {
    let q = this.db
      .selectFrom('job_cards')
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
    return { data: rows as JobCardRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<JobCardRow | undefined> {
    return executor
      .selectFrom('job_cards')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<JobCardRow | undefined>;
  }

  /** challan_convert() — Job Card -> Delivery Challan + copied lines. */
  async convert(id: number, executor: Executor): Promise<DeliveryChallanRow> {
    const res = await sql<DeliveryChallanRow>`select * from challan_convert(${id})`.execute(executor);
    const row = res.rows[0];
    if (!row) throw new Error('challan_convert returned no row');
    return row;
  }
}
