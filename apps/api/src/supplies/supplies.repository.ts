import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, SupplyRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface SupplyCreate {
  description?: string | null;
  reorder_level?: number | null;
}

/** Editable fields — `quantity` is system-maintained and never writable. */
export interface SupplyPatch {
  description?: string | null;
  reorder_level?: number | null;
  status_id?: number;
}

/** Repository for SUPPL supplies — stock moves only via stock_movements. */
@Injectable()
export class SuppliesRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<SupplyRow>> {
    let q = this.db
      .selectFrom('supplies')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.q) {
      q = q.where('description', 'ilike', `%${params.q}%`);
    }
    const [rows, count] = await Promise.all([
      q.orderBy('id').limit(params.pageSize).offset(params.offset).execute(),
      q
        .clearSelect()
        .clearOrderBy()
        .select((eb) => eb.fn.countAll<number>().as('c'))
        .executeTakeFirstOrThrow(),
    ]);
    return { data: rows as SupplyRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<SupplyRow | undefined> {
    return executor
      .selectFrom('supplies')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<SupplyRow | undefined>;
  }

  /** Next free supply id — plain integer PK. */
  async nextId(executor: Executor = this.db): Promise<number> {
    const row = await executor
      .selectFrom('supplies')
      .select(sql<number>`coalesce(max(id), 0) + 1`.as('next'))
      .executeTakeFirstOrThrow();
    return row.next;
  }

  async create(
    companyId: number,
    input: SupplyCreate & { id: number },
    executor: Executor = this.db,
  ): Promise<SupplyRow> {
    return executor
      .insertInto('supplies')
      .values({
        id: input.id,
        description: input.description ?? null,
        quantity: 0, // stock arrives only through stock_movements
        reorder_level: input.reorder_level ?? null,
        company_id: companyId,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow() as Promise<SupplyRow>;
  }

  async update(
    id: number,
    patch: SupplyPatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<SupplyRow | undefined> {
    const set: Record<string, unknown> = {
      version: sql`version + 1`,
      updated_at: new Date(),
    };
    for (const key of ['description', 'reorder_level', 'status_id'] as const) {
      if (patch[key] !== undefined) set[key] = patch[key];
    }
    return executor
      .updateTable('supplies')
      .set(set as never)
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst() as Promise<SupplyRow | undefined>;
  }
}
