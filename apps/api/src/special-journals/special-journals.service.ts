import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, SpecialJournalRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { DOC_STATUS, SPECIAL_JOURNAL_TYPES, canTransition } from '../common/accounting';
import { isPositiveDecimal, normalizeDecimal } from '../common/money';
import {
  SpecialJournalsRepository,
  type SpecialJournalCreate,
  type SpecialJournalPatch,
} from './special-journals.repository';

const OBJECT_SPECIAL_JOURNALS = 63; // objects.id 'Special Journals' (migration 0009)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const OP_APPROVE = 7;
const OP_POST = 11;
const OP_REVERSE = 8;

const SJ_TYPE_IDS = new Set<number>(Object.values(SPECIAL_JOURNAL_TYPES));

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function validateCreate(input: SpecialJournalCreate): void {
  if (!isInt(input.voucher_type_id) || !SJ_TYPE_IDS.has(input.voucher_type_id)) {
    throw new BadRequestException('voucher_type_id must be 11 (payable) or 12 (receivable)');
  }
  if (!isInt(input.account_id) || input.account_id < 1) {
    throw new BadRequestException('account_id is required');
  }
  if (!input.entry_date || Number.isNaN(Date.parse(input.entry_date))) {
    throw new BadRequestException('entry_date is required (ISO date)');
  }
  if (input.due_date !== undefined && input.due_date !== null && Number.isNaN(Date.parse(input.due_date))) {
    throw new BadRequestException('due_date must be an ISO date');
  }
  if (!isPositiveDecimal(input.amount)) {
    throw new BadRequestException('amount must be a positive decimal');
  }
}

/**
 * Special journal (SPJNL) workflow: payable/receivable sub-ledger entries.
 * Draft(10) -> Approved(20) -> Posted(90) -> Reversed(70); posting books
 * the AP/AR control-account legs via the ported PL/pgSQL procedures.
 */
@Injectable()
export class SpecialJournalsService {
  constructor(
    private readonly repo: SpecialJournalsRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(
    companyId: number,
    params: PaginationParams & { status_id?: number; voucher_type_id?: number },
  ) {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<SpecialJournalRow> {
    const row = await this.repo.findById(id);
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Special journal not found');
    }
    return row;
  }

  async createForUser(
    principal: AuthPrincipal,
    input: SpecialJournalCreate,
    key?: string,
  ): Promise<SpecialJournalRow> {
    validateCreate(input);
    const amount = normalizeDecimal(input.amount);

    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'special_journal') {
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
          await this.idem.record(principal.companyId, key, 'special_journal', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJECT_SPECIAL_JOURNALS,
            operationId: OP_ADD,
            entityKey: after.id,
            description: `Special journal ${after.id} created by ${principal.username}`,
            after,
          },
          trx,
        );
        return after;
      });
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) return this.getForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: SpecialJournalPatch) {
    if (patch.amount !== undefined) {
      if (!isPositiveDecimal(patch.amount)) {
        throw new BadRequestException('amount must be a positive decimal');
      }
      patch.amount = normalizeDecimal(patch.amount);
    }
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Special journal not found');
      }
      const after = await this.repo.updateDraft(id, patch, before.version, trx);
      if (!after) {
        throw new ConflictException(
          before.status_id === DOC_STATUS.DRAFT
            ? 'Record was modified by someone else'
            : 'Only draft special journals can be edited',
        );
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SPECIAL_JOURNALS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Special journal ${id} edited by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  private async transition(
    principal: AuthPrincipal,
    id: number,
    action: 'approve' | 'post' | 'reverse' | 'discard',
  ): Promise<SpecialJournalRow> {
    const opId = { approve: OP_APPROVE, post: OP_POST, reverse: OP_REVERSE, discard: OP_DISCARD }[action];
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Special journal not found');
      }
      let after: SpecialJournalRow;
      try {
        if (action === 'post') {
          after = await this.repo.post(id, trx);
        } else if (action === 'reverse') {
          after = await this.repo.reverse(id, trx);
        } else {
          const to = canTransition(action, before.status_id);
          if (to === null) {
            throw new ConflictException(`Cannot ${action} a special journal in status ${before.status_id}`);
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
          objectId: OBJECT_SPECIAL_JOURNALS,
          operationId: opId,
          entityKey: id,
          description: `Special journal ${id} ${action}d by ${principal.username}`,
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
