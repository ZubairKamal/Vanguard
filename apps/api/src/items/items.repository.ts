import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, ItemRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface ItemCreate {
  type?: string | null;
  branch?: string | null;
  size?: string | null;
  material?: string | null;
  process?: string | null;
  reorder_level?: number | null;
}

/** Editable fields — `quantity` is system-maintained and never writable. */
export interface ItemPatch {
  type?: string | null;
  branch?: string | null;
  size?: string | null;
  material?: string | null;
  process?: string | null;
  reorder_level?: number | null;
  status_id?: number;
}

const SEARCHABLE = ['type', 'branch', 'size', 'material', 'process'] as const;

/** Repository for ITEMS — stock (`quantity`) moves only via stock_movements. */
@Injectable()
export class ItemsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<ItemRow>> {
    let q = this.db
      .selectFrom('items')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.q) {
      q = q.where((eb) =>
        eb.or(SEARCHABLE.map((c) => eb(c, 'ilike', `%${params.q}%`))),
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
    return { data: rows as ItemRow[], total: Number(count.c), page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<ItemRow | undefined> {
    return executor
      .selectFrom('items')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst() as Promise<ItemRow | undefined>;
  }

  /** Next free item id — plain integer PK (no identity), same as accounts. */
  async nextId(executor: Executor = this.db): Promise<number> {
    const row = await executor
      .selectFrom('items')
      .select(sql<number>`coalesce(max(id), 0) + 1`.as('next'))
      .executeTakeFirstOrThrow();
    return row.next;
  }

  async create(
    companyId: number,
    input: ItemCreate & { id: number },
    executor: Executor = this.db,
  ): Promise<ItemRow> {
    return executor
      .insertInto('items')
      .values({
        id: input.id,
        type: input.type ?? null,
        branch: input.branch ?? null,
        size: input.size ?? null,
        material: input.material ?? null,
        process: input.process ?? null,
        reorder_level: input.reorder_level ?? null,
        company_id: companyId,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow() as Promise<ItemRow>;
  }

  /** Optimistic-locked update; quantity is never in the patch. */
  async update(
    id: number,
    patch: ItemPatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<ItemRow | undefined> {
    const set: Record<string, unknown> = {
      version: sql`version + 1`,
      updated_at: new Date(),
    };
    for (const key of ['type', 'branch', 'size', 'material', 'process', 'reorder_level', 'status_id'] as const) {
      if (patch[key] !== undefined) set[key] = patch[key];
    }
    return executor
      .updateTable('items')
      .set(set as never)
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst() as Promise<ItemRow | undefined>;
  }
}
