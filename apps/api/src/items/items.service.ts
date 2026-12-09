import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, ItemRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { ItemsRepository, type ItemCreate, type ItemPatch } from './items.repository';

const OBJECT_ITEMS = 131; // objects.id 'Items' (migration 0011)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const STATUS_DISCARDED = 40;

function optText(v: unknown, field: string, max = 200): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string' || v.length > max) {
    throw new BadRequestException(`${field} must be a string of at most ${max} characters`);
  }
  return v.trim() || null;
}

function optLevel(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!Number.isInteger(v) || (v as number) < 0) {
    throw new BadRequestException('reorder_level must be a non-negative integer or null');
  }
  return v as number;
}

/** Company-scoped ITEMS master data; quantity moves only via stock_movements. */
@Injectable()
export class ItemsService {
  constructor(
    private readonly repo: ItemsRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<ItemRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<ItemRow> {
    const item = await this.repo.findById(id);
    if (!item || item.company_id !== companyId) {
      throw new NotFoundException('Item not found');
    }
    return item;
  }

  async createForUser(principal: AuthPrincipal, input: ItemCreate) {
    const clean: ItemCreate = {
      type: optText(input.type, 'type') ?? null,
      branch: optText(input.branch, 'branch') ?? null,
      size: optText(input.size, 'size') ?? null,
      material: optText(input.material, 'material') ?? null,
      process: optText(input.process, 'process') ?? null,
      reorder_level: optLevel(input.reorder_level) ?? null,
    };
    return this.db.transaction().execute(async (trx) => {
      const id = await this.repo.nextId(trx);
      const after = await this.repo.create(principal.companyId, { ...clean, id }, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ITEMS,
          operationId: OP_ADD,
          entityKey: id,
          description: `Item ${id} created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: ItemPatch) {
    const clean: ItemPatch = {};
    for (const f of ['type', 'branch', 'size', 'material', 'process'] as const) {
      const v = optText(patch[f], f);
      if (v !== undefined) clean[f] = v;
    }
    const rl = optLevel(patch.reorder_level);
    if (rl !== undefined) clean.reorder_level = rl;
    if (patch.status_id !== undefined) {
      if (![10, 40].includes(patch.status_id)) {
        throw new BadRequestException('status_id must be 10 (active) or 40 (discarded)');
      }
      clean.status_id = patch.status_id;
    }

    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Item not found');
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ITEMS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Item ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async discardForUser(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Item not found');
      }
      if (before.status_id === STATUS_DISCARDED) return before; // idempotent
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ITEMS,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Item ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
