import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import type { StockMovementRow } from '@vanguard/db';
import {
  StockRepository,
  type StockLevelRow,
  type StockMovementCreate,
} from './stock.repository';

const OBJECT_MOVEMENTS = 133; // objects.id 'Stock Movements'
const OP_ADD = 2;

function optText(v: unknown, field: string, max = 500): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string' || v.length > max) {
    throw new BadRequestException(`${field} must be a string of at most ${max} characters`);
  }
  return v.trim() || null;
}

/**
 * Stock movements — the ONLY way on-hand quantities change. Issues are
 * guarded in the DB (`quantity >= amount` under a row lock), so concurrent
 * issues can never drive stock negative.
 */
@Injectable()
export class StockService {
  constructor(
    private readonly repo: StockRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listMovements(
    companyId: number,
    params: PaginationParams & { item_id?: number; supply_id?: number; direction?: string },
  ) {
    return this.repo.listMovements(companyId, params);
  }

  listLevels(companyId: number): Promise<StockLevelRow[]> {
    return this.repo.listLevels(companyId);
  }

  listLowStock(companyId: number): Promise<StockLevelRow[]> {
    return this.repo.listLowStock(companyId);
  }

  async createMovement(
    principal: AuthPrincipal,
    input: Omit<StockMovementCreate, 'company_id'>,
    key?: string,
  ): Promise<StockMovementRow> {
    const itemId = input.item_id ?? null;
    const supplyId = input.supply_id ?? null;
    if ((itemId === null) === (supplyId === null)) {
      throw new BadRequestException('Provide exactly one of item_id or supply_id');
    }
    if (input.direction !== 'in' && input.direction !== 'out') {
      throw new BadRequestException("direction must be 'in' or 'out'");
    }
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
      throw new BadRequestException('quantity must be a positive integer');
    }
    if (input.movement_date !== undefined && input.movement_date !== null &&
        Number.isNaN(Date.parse(input.movement_date))) {
      throw new BadRequestException('movement_date must be an ISO date');
    }
    const clean = {
      direction: input.direction,
      quantity: input.quantity,
      item_id: itemId,
      supply_id: supplyId,
      movement_date: input.movement_date ?? null,
      reference_type: optText(input.reference_type, 'reference_type', 50) ?? null,
      reference_id: input.reference_id ?? null,
      notes: optText(input.notes, 'notes') ?? null,
    };

    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'stock_movement') {
          throw new BadRequestException('Idempotency key was used for a different entity');
        }
        return this.getMovementForUser(principal.companyId, Number(existing.entity_id));
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const after = await this.repo
          .postMovement({ ...clean, company_id: principal.companyId }, trx)
          .catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'stock_movement', Number(after.id), trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJECT_MOVEMENTS,
            operationId: OP_ADD,
            entityKey: Number(after.id),
            description: `Stock ${after.direction} ${after.quantity} (${after.item_id ? `item ${after.item_id}` : `supply ${after.supply_id}`}) by ${principal.username}`,
            after,
          },
          trx,
        );
        return after;
      });
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) return this.getMovementForUser(principal.companyId, Number(existing.entity_id));
      }
      throw err;
    }
  }

  private async getMovementForUser(companyId: number, id: number): Promise<StockMovementRow> {
    const row = await this.db
      .selectFrom('stock_movements')
      .selectAll()
      .where('id', '=', String(id))
      .where('company_id', '=', companyId)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Stock movement not found');
    return row as StockMovementRow;
  }
}
