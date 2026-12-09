import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, VendorRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import {
  VendorsRepository,
  type VendorCreate,
  type VendorPatch,
} from './vendors.repository';

const OBJECT_VENDORS = 90; // objects.id 'Vendors' (migration 0007)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;

const STATUS_DISCARDED = 40;
const RATE_PATTERN = /^\d{1,13}(\.\d{1,4})?$/;

function validateName(name: unknown): string {
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 200) {
    throw new BadRequestException('name is required (max 200 characters)');
  }
  return name.trim();
}

function validateTermDays(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 3650) {
    throw new BadRequestException('term_days must be an integer between 0 and 3650');
  }
  return value as number;
}

function validateRate(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || !RATE_PATTERN.test(value)) {
    throw new BadRequestException('rate must be a decimal string (max 4dp, e.g. "1250.00")');
  }
  return value;
}

function optionalText(value: unknown, field: string, max = 200): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new BadRequestException(`${field} must be a string (max ${max} characters)`);
  }
  return value;
}

/**
 * Company-scoped vendor master CRUD (legacy VENDR / Vendor.ascx).
 * Delete is a soft discard (status_id 40): vendors are referenced by purchase
 * documents and payable vouchers and must never be hard-deleted.
 */
@Injectable()
export class VendorsService {
  constructor(
    private readonly repo: VendorsRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<VendorRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<VendorRow> {
    const vendor = await this.repo.findById(id);
    if (!vendor || vendor.company_id !== companyId) {
      throw new NotFoundException('Vendor not found');
    }
    return vendor;
  }

  async createForUser(principal: AuthPrincipal, input: VendorCreate) {
    const clean: VendorCreate = {
      ...input,
      name: validateName(input.name),
      acronym: optionalText(input.acronym, 'acronym', 50) ?? null,
      title: optionalText(input.title, 'title', 50) ?? null,
      address: optionalText(input.address, 'address', 500) ?? null,
      term_days: validateTermDays(input.term_days) ?? null,
      rate: validateRate(input.rate) ?? null,
    };

    return this.db.transaction().execute(async (trx) => {
      const after = await this.repo.create(principal.companyId, clean, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_VENDORS,
          operationId: OP_ADD,
          entityKey: after.id,
          description: `Vendor ${after.id} "${clean.name}" created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: VendorPatch) {
    const clean: VendorPatch = { ...patch };
    if (patch.name !== undefined) clean.name = validateName(patch.name);
    for (const field of ['acronym', 'title', 'address'] as const) {
      const v = optionalText(patch[field], field, field === 'address' ? 500 : 50);
      if (v !== undefined) clean[field] = v;
    }
    const termDays = validateTermDays(patch.term_days);
    if (termDays !== undefined) clean.term_days = termDays;
    const rate = validateRate(patch.rate);
    if (rate !== undefined) clean.rate = rate;

    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Vendor not found');
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_VENDORS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Vendor ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** Soft discard — restores are done via PATCH status_id = 10. */
  async discardForUser(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Vendor not found');
      }
      if (before.status_id === STATUS_DISCARDED) {
        return before;
      }
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_VENDORS,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Vendor ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
