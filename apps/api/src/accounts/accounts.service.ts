import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import {
  AccountsRepository,
  type AccountCreate,
  type AccountPatch,
} from './accounts.repository';
import type { AccountRow } from '@vanguard/db';

const OBJECT_ACCOUNT_HEADS = 60; // objects.id 'Account Heads' (migration 0007)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;

const STATUS_DISCARDED = 40;

function validateName(name: unknown): string {
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 200) {
    throw new BadRequestException('name is required (max 200 characters)');
  }
  return name.trim();
}

function validateParentType(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 7) {
    throw new BadRequestException('parent_type must be an integer between 1 and 7');
  }
  return value as number;
}

/**
 * Company-scoped chart-of-accounts CRUD (legacy ACCHD / AccountHead.ascx).
 * Delete is a soft discard (status_id 40), matching the legacy discard/restore
 * workflow — account codes are referenced by journal/balance tables and must
 * never be hard-deleted.
 */
@Injectable()
export class AccountsService {
  constructor(
    private readonly repo: AccountsRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<AccountRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<AccountRow> {
    const account = await this.repo.findById(id);
    if (!account || account.company_id !== companyId) {
      throw new NotFoundException('Account head not found');
    }
    return account;
  }

  async createForUser(principal: AuthPrincipal, input: AccountCreate) {
    const name = validateName(input.name);
    const parentType = validateParentType(input.parent_type);
    if (input.id !== undefined && (!Number.isInteger(input.id) || input.id < 1)) {
      throw new BadRequestException('id must be a positive integer');
    }

    return this.db.transaction().execute(async (trx) => {
      const id = input.id ?? (await this.repo.nextId(trx));
      const before = await this.repo.findById(id, trx);
      if (before) {
        throw new ConflictException(`Account code ${id} already exists`);
      }
      const after = await this.repo.create(
        principal.companyId,
        { ...input, id, name, parent_type: parentType ?? null },
        trx,
      );
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ACCOUNT_HEADS,
          operationId: OP_ADD,
          entityKey: id,
          description: `Account head ${id} "${name}" created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: AccountPatch) {
    if (patch.name !== undefined) patch.name = validateName(patch.name);
    const parentType = validateParentType(patch.parent_type);
    if (parentType !== undefined) patch.parent_type = parentType;

    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Account head not found');
      }
      const after = await this.repo.update(id, patch, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ACCOUNT_HEADS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Account head ${id} updated by ${principal.username}`,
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
        throw new NotFoundException('Account head not found');
      }
      if (before.status_id === STATUS_DISCARDED) {
        return before;
      }
      const after = await this.repo.update(
        id,
        { status_id: STATUS_DISCARDED },
        before.version,
        trx,
      );
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ACCOUNT_HEADS,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Account head ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
