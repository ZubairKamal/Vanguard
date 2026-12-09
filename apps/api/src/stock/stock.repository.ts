import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, StockMovementRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface StockMovementCreate {
  company_id: number;
  item_id?: number | null;
  supply_id?: number | null;
  direction: 'in' | 'out';
  quantity: number;
  movement_date?: string | null;
  reference_type?: string | null;
  reference_id?: number | null;
  notes?: string | null;
}

export interface StockLevelRow {
  kind: 'item' | 'supply';
  id: number;
  label: string | null;
  on_hand: number;
  reorder_level: number | null;
}

/**
 * Repository for stock_movements — the only write path to on-hand
 * quantities is stock_movement_post() (migration 0011).
 */
@Injectable()
export class StockRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listMovements(
    companyId: number,
    params: PaginationParams & { item_id?: number; supply_id?: number; direction?: string },
  ): Promise<Paginated<StockMovementRow>> {
    let q = this.db
      .selectFrom('stock_movements')
      .selectAll()
      .where('company_id', '=', companyId);
    if (params.item_id !== undefined) q = q.where('item_id', '=', params.item_id);
    if (params.supply_id !== undefined) q = q.where('supply_id', '=', params.supply_id);
    if (params.direction !== undefined) q = q.where('direction', '=', params.direction);
    if (params.q) {
      q = q.where((eb) =>
        eb.or([
          eb('notes', 'ilike', `%${params.q}%`),
          eb('reference_type', 'ilike', `%${params.q}%`),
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
    return {
      data: rows as StockMovementRow[],
      total: Number(count.c),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  /** stock_movement_post() — balance update + movement insert, atomically. */
  async postMovement(input: StockMovementCreate, trx: Executor): Promise<StockMovementRow> {
    const res = await sql<StockMovementRow>`
      select * from stock_movement_post(
        ${input.company_id}, ${input.item_id ?? null}, ${input.supply_id ?? null},
        ${input.direction}, ${input.quantity}, ${input.movement_date ?? null}::timestamptz,
        ${input.reference_type ?? null}, ${input.reference_id ?? null}, ${input.notes ?? null}
      )`.execute(trx);
    const row = res.rows[0];
    if (!row) throw new Error('stock_movement_post returned no row');
    return row;
  }

  /** Current on-hand for every active item and supply. */
  async listLevels(companyId: number): Promise<StockLevelRow[]> {
    const res = await sql<StockLevelRow>`
      select 'item' as kind, i.id, coalesce(i.type, i.material, 'Item ' || i.id) as label,
             i.quantity as on_hand, i.reorder_level
        from items i
       where i.company_id = ${companyId} and i.status_id = 10
      union all
      select 'supply', s.id, s.description, coalesce(s.quantity, 0), s.reorder_level
        from supplies s
       where s.company_id = ${companyId} and s.status_id = 10
      order by kind, id`.execute(this.db);
    return res.rows;
  }

  /** On-hand at or below reorder_level (reorder_level must be set). */
  async listLowStock(companyId: number): Promise<StockLevelRow[]> {
    const all = await this.listLevels(companyId);
    return all.filter((r) => r.reorder_level !== null && r.on_hand <= r.reorder_level);
  }
}
