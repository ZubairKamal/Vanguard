import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, SupplyRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { SuppliesRepository, type SupplyCreate, type SupplyPatch } from './supplies.repository';

const OBJECT_SUPPLIES = 132; // objects.id 'Supplies' (migration 0011)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const STATUS_DISCARDED = 40;

function optText(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string' || v.length > 500) {
    throw new BadRequestException('description must be a string of at most 500 characters');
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

/** Company-scoped SUPPL master data; quantity moves only via stock_movements. */
@Injectable()
export class SuppliesService {
  constructor(
    private readonly repo: SuppliesRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<SupplyRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<SupplyRow> {
    const supply = await this.repo.findById(id);
    if (!supply || supply.company_id !== companyId) {
      throw new NotFoundException('Supply not found');
    }
    return supply;
  }

  async createForUser(principal: AuthPrincipal, input: SupplyCreate) {
    const clean: SupplyCreate = {
      description: optText(input.description) ?? null,
      reorder_level: optLevel(input.reorder_level) ?? null,
    };
    return this.db.transaction().execute(async (trx) => {
      const id = await this.repo.nextId(trx);
      const after = await this.repo.create(principal.companyId, { ...clean, id }, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SUPPLIES,
          operationId: OP_ADD,
          entityKey: id,
          description: `Supply ${id} created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: SupplyPatch) {
    const clean: SupplyPatch = {};
    const desc = optText(patch.description);
    if (desc !== undefined) clean.description = desc;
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
        throw new NotFoundException('Supply not found');
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SUPPLIES,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Supply ${id} updated by ${principal.username}`,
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
        throw new NotFoundException('Supply not found');
      }
      if (before.status_id === STATUS_DISCARDED) return before;
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SUPPLIES,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Supply ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
