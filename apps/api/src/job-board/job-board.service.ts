import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Database, JobDelayRow, NotificationRow } from '@vanguard/db';
import { DB } from '../db/database.module';
import type { Kysely, Transaction } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { JobBoardGateway } from './job-board.gateway';
import { JobBoardRepository, type BoardCard } from './job-board.repository';

export const STAGES = ['design', 'printing', 'finishing', 'delivery'] as const;
export type Stage = (typeof STAGES)[number];

export const OBJ = {
  jobBoard: 541,
  delayReasons: 542,
  jobDelays: 543,
  notifications: 544,
  jobCards: 540,
} as const;

export const OP = { add: 2, edit: 3 } as const;
const DISCARDED = 40;

@Injectable()
export class JobBoardService {
  constructor(
    private readonly repo: JobBoardRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    private readonly gateway: JobBoardGateway,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  board(companyId: number): Promise<BoardCard[]> {
    return this.repo.boardCards(companyId);
  }

  /** Move a job card to a board stage; optimistic-locked, audited, broadcast. */
  async setStage(principal: AuthPrincipal, jobCardId: number, stage: string): Promise<BoardCard> {
    if (!STAGES.includes(stage as Stage)) {
      throw new BadRequestException(`stage must be one of: ${STAGES.join(', ')}`);
    }
    const card = await this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findJobCard(jobCardId, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Job card not found');
      }
      if (before.status_id === DISCARDED) {
        throw new ConflictException('Cannot move a discarded job card');
      }
      if (before.stage !== stage) {
        const ok = await this.repo.updateStage(jobCardId, stage, before.version, trx);
        if (!ok) {
          throw new ConflictException('Job card was modified concurrently — reload and retry');
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.jobCards,
            operationId: OP.edit,
            entityKey: jobCardId,
            description: `Job card ${jobCardId} stage ${before.stage} -> ${stage} by ${principal.username}`,
            before: { stage: before.stage },
            after: { stage },
          },
          trx,
        );
      }
      return this.findCard(jobCardId, principal.companyId, trx);
    });
    this.gateway.emitToCompany(principal.companyId, 'job-card.updated', card);
    return card;
  }

  private async findCard(
    jobCardId: number,
    companyId: number,
    trx?: Transaction<Database>,
  ): Promise<BoardCard> {
    const cards = await this.repo.boardCards(companyId, trx);
    const card = cards.find((c) => c.id === jobCardId);
    if (!card) throw new NotFoundException('Job card not found');
    return card;
  }

  async listDelays(jobCardId: number, companyId: number): Promise<JobDelayRow[]> {
    const jc = await this.repo.findJobCard(jobCardId);
    if (!jc || jc.company_id !== companyId) throw new NotFoundException('Job card not found');
    return this.repo.listDelaysForJobCard(jobCardId, companyId);
  }

  async addDelay(
    principal: AuthPrincipal,
    jobCardId: number,
    input: { delay_reason_id: number; start_date?: string | null; end_date?: string | null; remarks?: string | null },
    key?: string,
  ): Promise<JobDelayRow> {
    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'job_delay') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        const replay = await this.repo.findDelay(existing.entity_id, principal.companyId);
        if (replay) return replay;
      }
    }
    const jc = await this.repo.findJobCard(jobCardId);
    if (!jc || jc.company_id !== principal.companyId) {
      throw new NotFoundException('Job card not found');
    }
    if (jc.status_id === DISCARDED) {
      throw new ConflictException('Cannot delay a discarded job card');
    }
    const reason = (await this.repo.listDelayReasons()).find((r) => r.id === input.delay_reason_id);
    if (!reason) throw new BadRequestException('Unknown delay reason');
    try {
      const delay = await this.db.transaction().execute(async (trx) => {
        const row = await this.repo.createDelay(
          {
            delay_reason_id: input.delay_reason_id,
            job_card_id: jobCardId,
            machine_id: jc.machine_id,
            start_date: input.start_date ? new Date(input.start_date) : null,
            end_date: input.end_date ? new Date(input.end_date) : null,
            remarks: input.remarks ?? null,
            company_id: principal.companyId,
          },
          trx,
        );
        if (key) {
          await this.idem.record(principal.companyId, key, 'job_delay', row.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.jobDelays,
            operationId: OP.add,
            entityKey: row.id,
            description: `Delay recorded on job card ${jobCardId} by ${principal.username}`,
            after: row,
          },
          trx,
        );
        return row;
      });
      const card = await this.findCard(jobCardId, principal.companyId);
      this.gateway.emitToCompany(principal.companyId, 'job-card.updated', card);
      this.gateway.emitToCompany(principal.companyId, 'delay.created', delay);
      return delay;
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) {
          const replay = await this.repo.findDelay(existing.entity_id, principal.companyId);
          if (replay) return replay;
        }
      }
      throw err;
    }
  }

  listDelayReasons() {
    return this.repo.listDelayReasons();
  }

  async createDelayReason(principal: AuthPrincipal, description: string) {
    if (!description?.trim()) throw new BadRequestException('description is required');
    const row = await this.repo.createDelayReason(description.trim());
    await this.audit.record({
      userId: principal.id,
      companyId: principal.companyId,
      objectId: OBJ.delayReasons,
      operationId: OP.add,
      entityKey: row.id,
      description: `Delay reason "${row.description}" created by ${principal.username}`,
      after: row,
    });
    return row;
  }

  async updateDelayReason(principal: AuthPrincipal, id: number, description: string) {
    if (!description?.trim()) throw new BadRequestException('description is required');
    const before = (await this.repo.listDelayReasons()).find((r) => r.id === id);
    if (!before) throw new NotFoundException('Delay reason not found');
    const after = await this.repo.updateDelayReason(id, description.trim());
    if (!after) throw new NotFoundException('Delay reason not found');
    await this.audit.record({
      userId: principal.id,
      companyId: principal.companyId,
      objectId: OBJ.delayReasons,
      operationId: OP.edit,
      entityKey: id,
      description: `Delay reason ${id} edited by ${principal.username}`,
      before,
      after,
    });
    return after;
  }

  listNotifications(companyId: number): Promise<NotificationRow[]> {
    return this.repo.listNotifications(companyId);
  }

  unreadCount(companyId: number): Promise<number> {
    return this.repo.unreadCount(companyId);
  }

  async markRead(principal: AuthPrincipal, id: number): Promise<void> {
    const ok = await this.repo.markRead(id, principal.companyId);
    if (!ok) throw new NotFoundException('Notification not found or already read');
    this.gateway.emitToCompany(principal.companyId, 'notification.read', { id });
  }

  async markAllRead(principal: AuthPrincipal): Promise<number> {
    const n = await this.repo.markAllRead(principal.companyId);
    this.gateway.emitToCompany(principal.companyId, 'notifications.read-all', { count: n });
    return n;
  }
}
