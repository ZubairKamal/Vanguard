import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, VoucherRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { DOC_STATUS, VOUCHER_TYPES, canTransition } from '../common/accounting';
import { isPositiveDecimal, normalizeDecimal } from '../common/money';
import { VouchersRepository, type VoucherCreate, type VoucherPatch } from './vouchers.repository';

const OBJECT_VOUCHERS = 61; // objects.id 'Vouchers' (migration 0009)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const OP_APPROVE = 7;
const OP_POST = 11;
const OP_REVERSE = 8;

const VOUCHER_TYPE_IDS = new Set<number>(Object.values(VOUCHER_TYPES));

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function validateCreate(input: VoucherCreate): void {
  if (!isInt(input.voucher_type_id) || !VOUCHER_TYPE_IDS.has(input.voucher_type_id)) {
    throw new BadRequestException('voucher_type_id must be one of 1 (cash payment), 2 (cash receipt), 3 (bank payment), 4 (bank receipt)');
  }
  if (!isInt(input.account_id) || input.account_id < 1) {
    throw new BadRequestException('account_id is required');
  }
  if (!input.voucher_date || Number.isNaN(Date.parse(input.voucher_date))) {
    throw new BadRequestException('voucher_date is required (ISO date)');
  }
  if (!isPositiveDecimal(input.amount)) {
    throw new BadRequestException('amount must be a positive decimal');
  }
}

/**
 * Voucher workflow: Draft(10) -> Approved(20) -> Posted(90) -> Reversed(70).
 * All writes delegate to the ported PL/pgSQL procedures so numbering,
 * balanced journal legs, cost-center funds and period checks are atomic.
 */
@Injectable()
export class VouchersService {
  constructor(
    private readonly repo: VouchersRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams & { status_id?: number }) {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<VoucherRow> {
    const row = await this.repo.findById(id);
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Voucher not found');
    }
    return row;
  }

  async createForUser(
    principal: AuthPrincipal,
    input: VoucherCreate,
    key?: string,
  ): Promise<VoucherRow> {
    validateCreate(input);
    const amount = normalizeDecimal(input.amount);

    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'voucher') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const after = await this.repo
          .createDraft({ ...input, company_id: principal.companyId, amount }, trx)
          .catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'voucher', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJECT_VOUCHERS,
            operationId: OP_ADD,
            entityKey: after.id,
            description: `Voucher ${after.number ?? after.id} created by ${principal.username}`,
            after,
          },
          trx,
        );
        return after;
      });
    } catch (err) {
      // Concurrent duplicate key: the other request won — return its entity.
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) return this.getForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  /** Edit draft fields only; approved/posted/reversed are immutable. */
  async updateForUser(principal: AuthPrincipal, id: number, patch: VoucherPatch) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Voucher not found');
      }
      const after = await this.repo.updateDraft(id, patch, before.version, trx);
      if (!after) {
        throw new ConflictException(
          before.status_id === DOC_STATUS.DRAFT
            ? 'Record was modified by someone else'
            : 'Only draft vouchers can be edited',
        );
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_VOUCHERS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Voucher ${before.number ?? id} edited by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** Shared transition runner: company check -> PL/pgSQL fn -> audit. */
  private async transition(
    principal: AuthPrincipal,
    id: number,
    action: 'approve' | 'post' | 'reverse' | 'discard',
  ): Promise<VoucherRow> {
    const opId = { approve: OP_APPROVE, post: OP_POST, reverse: OP_REVERSE, discard: OP_DISCARD }[action];
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Voucher not found');
      }
      let after: VoucherRow;
      try {
        if (action === 'post') {
          after = await this.repo.post(id, trx);
        } else if (action === 'reverse') {
          after = await this.repo.reverse(id, trx);
        } else {
          const to = canTransition(action, before.status_id);
          if (to === null) {
            throw new ConflictException(`Cannot ${action} a voucher in status ${before.status_id}`);
          }
          after = await this.repo.transition(id, before.status_id as number, to, trx);
        }
      } catch (err) {
        mapDbError(err);
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_VOUCHERS,
          operationId: opId,
          entityKey: id,
          description: `Voucher ${before.number ?? id} ${action}d by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after!;
    });
  }

  approve(principal: AuthPrincipal, id: number) {
    return this.transition(principal, id, 'approve');
  }
  post(principal: AuthPrincipal, id: number) {
    return this.transition(principal, id, 'post');
  }
  reverse(principal: AuthPrincipal, id: number) {
    return this.transition(principal, id, 'reverse');
  }
  discard(principal: AuthPrincipal, id: number) {
    return this.transition(principal, id, 'discard');
  }
}
