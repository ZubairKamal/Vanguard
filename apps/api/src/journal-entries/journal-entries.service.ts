import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, JournalEntryRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { DOC_STATUS } from '../common/accounting';
import { isPositiveDecimal, normalizeDecimal, toMicros } from '../common/money';
import {
  JournalEntriesRepository,
  type JournalDocumentCreate,
  type JournalLegInput,
  type JournalPairPatch,
} from './journal-entries.repository';

const OBJECT_JOURNAL_ENTRIES = 62; // objects.id 'Journal Entries' (migration 0009)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const OP_APPROVE = 7;
const OP_POST = 11;
const OP_REVERSE = 8;

const MAX_LEGS = 100;

function validateLegs(legs: unknown): JournalLegInput[] {
  if (!Array.isArray(legs) || legs.length < 2 || legs.length > MAX_LEGS) {
    throw new BadRequestException(`legs must be an array of 2-${MAX_LEGS} entries`);
  }
  let dr = 0n;
  let cr = 0n;
  const out = legs.map((raw, i) => {
    const leg = raw as JournalLegInput;
    if (!Number.isInteger(leg?.account_id) || leg.account_id < 1) {
      throw new BadRequestException(`legs[${i}].account_id is required`);
    }
    if (leg.direction !== 'debit' && leg.direction !== 'credit') {
      throw new BadRequestException(`legs[${i}].direction must be 'debit' or 'credit'`);
    }
    if (!isPositiveDecimal(leg.amount)) {
      throw new BadRequestException(`legs[${i}].amount must be a positive decimal`);
    }
    const micros = toMicros(normalizeDecimal(leg.amount));
    if (leg.direction === 'debit') dr += micros;
    else cr += micros;
    return { ...leg, amount: normalizeDecimal(leg.amount) };
  });
  // Fast, friendly pre-check — the DB trigger/function is the real enforcement.
  if (dr !== cr) {
    throw new BadRequestException('Journal is not balanced: total debits must equal total credits');
  }
  return out;
}

function validateCreate(input: JournalDocumentCreate): void {
  if (!input.entry_date || Number.isNaN(Date.parse(input.entry_date))) {
    throw new BadRequestException('entry_date is required (ISO date)');
  }
  input.legs = validateLegs(input.legs);
}

/**
 * General journal workflow on pair_number documents:
 * Draft(10) -> Approved(20) -> Posted(90) -> Reversed(70).
 * debit=credit is enforced twice: service pre-check and the deferred
 * constraint trigger + journal_document_create in the database.
 */
@Injectable()
export class JournalEntriesService {
  constructor(
    private readonly repo: JournalEntriesRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(
    companyId: number,
    params: PaginationParams & { status_id?: number; pair?: string },
  ) {
    return this.repo.listByCompany(companyId, params);
  }

  /** GET /:id returns the whole document (all legs of the pair). */
  async getForUser(companyId: number, id: number): Promise<JournalEntryRow[]> {
    const leg = await this.repo.findById(id);
    if (!leg || leg.company_id !== companyId || !leg.pair_number) {
      throw new NotFoundException('Journal entry not found');
    }
    return this.repo.findPair(companyId, leg.pair_number);
  }

  async createForUser(
    principal: AuthPrincipal,
    input: JournalDocumentCreate,
    key?: string,
  ): Promise<JournalEntryRow[]> {
    validateCreate(input);

    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'journal_entry') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const legs = await this.repo
          .createDocument({ ...input, company_id: principal.companyId }, trx)
          .catch(mapDbError);
        const first = legs[0];
        if (!first) throw new Error('journal_document_create returned no legs');
        if (key) {
          await this.idem.record(principal.companyId, key, 'journal_entry', first.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJECT_JOURNAL_ENTRIES,
            operationId: OP_ADD,
            entityKey: first.id,
            description: `Journal ${first.pair_number} created by ${principal.username} (${legs.length} legs)`,
            after: legs,
          },
          trx,
        );
        return legs;
      });
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) return this.getForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  /** Edit document meta while every leg is still a draft. */
  async updateForUser(principal: AuthPrincipal, id: number, patch: JournalPairPatch) {
    return this.db.transaction().execute(async (trx) => {
      const anchor = await this.repo.findById(id, trx);
      if (!anchor || anchor.company_id !== principal.companyId || !anchor.pair_number) {
        throw new NotFoundException('Journal entry not found');
      }
      const legs = await this.repo.findPair(principal.companyId, anchor.pair_number, trx);
      if (legs.some((l) => l.status_id !== DOC_STATUS.DRAFT)) {
        throw new ConflictException('Only draft journal entries can be edited');
      }
      const updated = await this.repo.updatePairMeta(
        principal.companyId,
        anchor.pair_number,
        patch,
        anchor.version,
        trx,
      );
      if (updated !== legs.length) {
        throw new ConflictException('Record was modified by someone else');
      }
      const after = await this.repo.findPair(principal.companyId, anchor.pair_number, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_JOURNAL_ENTRIES,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Journal ${anchor.pair_number} edited by ${principal.username}`,
          before: legs,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** Shared pair-level transition runner. */
  private async transition(
    principal: AuthPrincipal,
    id: number,
    action: 'approve' | 'post' | 'reverse' | 'discard',
  ): Promise<JournalEntryRow[]> {
    const opId = { approve: OP_APPROVE, post: OP_POST, reverse: OP_REVERSE, discard: OP_DISCARD }[action];
    return this.db.transaction().execute(async (trx) => {
      const anchor = await this.repo.findById(id, trx);
      if (!anchor || anchor.company_id !== principal.companyId || !anchor.pair_number) {
        throw new NotFoundException('Journal entry not found');
      }
      const before = await this.repo.findPair(principal.companyId, anchor.pair_number, trx);

      let after: JournalEntryRow[];
      if (action === 'discard') {
        const updated = await this.repo.discardPair(
          principal.companyId,
          anchor.pair_number,
          anchor.version,
          trx,
        );
        if (updated !== before.length || before.some((l) => l.status_id !== DOC_STATUS.DRAFT)) {
          throw new ConflictException('Only draft journal entries can be discarded');
        }
        after = await this.repo.findPair(principal.companyId, anchor.pair_number, trx);
      } else {
        try {
          after =
            action === 'approve'
              ? await this.repo.approve(id, trx)
              : action === 'post'
                ? await this.repo.post(id, trx)
                : await this.repo.reverse(id, trx);
        } catch (err) {
          mapDbError(err);
        }
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_JOURNAL_ENTRIES,
          operationId: opId,
          entityKey: id,
          description: `Journal ${anchor.pair_number} ${action}d by ${principal.username}`,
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
