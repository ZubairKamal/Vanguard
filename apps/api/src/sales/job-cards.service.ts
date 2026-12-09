import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, DeliveryChallanRow, JobCardRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { OBJ, OP } from './pipeline';
import { JobCardsRepository } from './job-cards.repository';

/** Job Cards — list/detail + one-click conversion to a Delivery Challan. */
@Injectable()
export class JobCardsService {
  constructor(
    private readonly repo: JobCardsRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams & { status_id?: number }) {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<JobCardRow> {
    const row = await this.repo.findById(id);
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Job card not found');
    }
    return row;
  }

  /** One-click conversion: Job Card -> Delivery Challan (DC-###). */
  async convertForUser(
    principal: AuthPrincipal,
    id: number,
    key?: string,
  ): Promise<DeliveryChallanRow> {
    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'delivery_challan') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getChallanForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const before = await this.repo.findById(id, trx);
        if (!before || before.company_id !== principal.companyId) {
          throw new NotFoundException('Job card not found');
        }
        const after = await this.repo.convert(id, trx).catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'delivery_challan', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.challans,
            operationId: OP.add,
            entityKey: after.id,
            description: `Delivery challan ${after.number ?? after.id} created from job card ${id} by ${principal.username}`,
            before,
            after,
          },
          trx,
        );
        return after;
      });
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) return this.getChallanForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  private async getChallanForUser(companyId: number, id: number): Promise<DeliveryChallanRow> {
    const row = await this.db
      .selectFrom('delivery_challans')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Delivery challan not found');
    }
    return row as DeliveryChallanRow;
  }
}
