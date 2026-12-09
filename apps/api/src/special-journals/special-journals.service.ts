import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, SpecialJournalPaymentRow, SpecialJournalRow } from '@vanguard/db';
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
        if (input.customer_id !== undefined && input.customer_id !== null) {
          await trx
            .updateTable('special_journals')
            .set({ customer_id: input.customer_id })
            .where('id', '=', after.id)
            .execute();
          (after as { customer_id?: number | null }).customer_id = input.customer_id;
        }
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

  // ---------- receivables / payables: payments, aging, overdue -------------

  listPayments(companyId: number, id: number) {
    return this.getForUser(companyId, id).then(() =>
      this.repo.listPayments(id, companyId),
    );
  }

  /** Record a receipt (receivable) or payment (payable) against a posted doc. */
  async payForUser(
    principal: AuthPrincipal,
    id: number,
    input: { amount?: string | undefined; account_id?: number | undefined; payment_date?: string | undefined; description?: string | null },
    key?: string,
  ): Promise<SpecialJournalPaymentRow> {
    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'special_journal_payment') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        const replay = await this.repo.findPayment(existing.entity_id, principal.companyId);
        if (replay) return replay;
      }
    }
    const before = await this.getForUser(principal.companyId, id);
    if (before.status_id !== 90) {
      throw new ConflictException('Payments can only be recorded on posted special journals');
    }
    if (!input.amount || !isPositiveDecimal(input.amount)) {
      throw new BadRequestException('amount must be a positive decimal');
    }
    if (typeof input.account_id !== 'number' || input.account_id < 1) {
      throw new BadRequestException('account_id is required');
    }
    if (!input.payment_date || Number.isNaN(Date.parse(input.payment_date))) {
      throw new BadRequestException('payment_date is required (ISO date)');
    }
    try {
      return await this.db.transaction().execute(async (trx) => {
        const pay = await this.repo
          .pay(
            id,
            String(input.amount),
            input.account_id!,
            input.payment_date!,
            input.description ?? null,
            trx,
          )
          .catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'special_journal_payment', pay.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJECT_SPECIAL_JOURNALS,
            operationId: OP_ADD,
            entityKey: pay.id,
            description: `Payment ${pay.id} (${pay.amount}) on special journal ${id} by ${principal.username}`,
            after: pay,
          },
          trx,
        );
        return pay;
      });
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) {
          const replay = await this.repo.findPayment(existing.entity_id, principal.companyId);
          if (replay) return replay;
        }
      }
      throw err;
    }
  }

  /** Reverse a payment: mirror journal legs and restore the open balance. */
  async reversePaymentForUser(
    principal: AuthPrincipal,
    paymentId: number,
  ): Promise<SpecialJournalPaymentRow> {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findPayment(paymentId, principal.companyId, trx);
      if (!before) throw new NotFoundException('Payment not found');
      const sj = await this.repo.findById(before.special_journal_id, trx);
      if (!sj || sj.company_id !== principal.companyId) {
        throw new NotFoundException('Payment not found');
      }
      const after = await this.repo.reversePayment(paymentId, trx).catch(mapDbError);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SPECIAL_JOURNALS,
          operationId: OP_REVERSE,
          entityKey: paymentId,
          description: `Payment ${paymentId} reversed by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** Aging buckets per party. voucher_type_id: 11 payables, 12 receivables. */
  agingForUser(companyId: number, voucherTypeId: number, asOf?: string) {
    if (voucherTypeId !== SPECIAL_JOURNAL_TYPES.PAYABLE && voucherTypeId !== SPECIAL_JOURNAL_TYPES.RECEIVABLE) {
      throw new BadRequestException('voucher_type_id must be 11 (payable) or 12 (receivable)');
    }
    const date = asOf && !Number.isNaN(Date.parse(asOf)) ? asOf.slice(0, 10) : new Date().toISOString().slice(0, 10);
    return this.repo.aging(companyId, voucherTypeId, date).then((rows) => {
      const totals = rows.reduce(
        (acc, r) => ({
          current: acc.current + Number(r.current),
          days_1_30: acc.days_1_30 + Number(r.days_1_30),
          days_31_60: acc.days_31_60 + Number(r.days_31_60),
          days_61_90: acc.days_61_90 + Number(r.days_61_90),
          days_90_plus: acc.days_90_plus + Number(r.days_90_plus),
          total: acc.total + Number(r.total),
        }),
        { current: 0, days_1_30: 0, days_31_60: 0, days_61_90: 0, days_90_plus: 0, total: 0 },
      );
      return { as_of: date, voucher_type_id: voucherTypeId, parties: rows, totals };
    });
  }

  overdueForUser(companyId: number, voucherTypeId?: number) {
    return this.repo.overdue(companyId, voucherTypeId);
  }
}
