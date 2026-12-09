import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, JobCardRow, SalesOrderItemRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { isPositiveInt } from './pipeline';
import { OBJ, OP } from './pipeline';
import {
  SalesOrdersRepository,
  type JobCardCreateInput,
} from './sales-orders.repository';

/** Sales Orders (PO) — created by quotation conversion; spawns job cards. */
@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly repo: SalesOrdersRepository,
    private readonly audit: AuditService,
    private readonly idem: IdempotencyService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams & { status_id?: number }) {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number) {
    const row = await this.repo.findById(id);
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Sales order not found');
    }
    const items: SalesOrderItemRow[] = await this.repo.listItems(id);
    const jobCard = await this.db
      .selectFrom('job_cards')
      .select('id')
      .where('sales_order_id', '=', id)
      .executeTakeFirst()
      .catch(() => undefined);
    return { ...row, items, job_card_id: jobCard?.id ?? null };
  }

  /** One-click: Sales Order -> Job Card (checks stock inside the function). */
  async createJobCardForUser(
    principal: AuthPrincipal,
    id: number,
    input: JobCardCreateInput,
    key?: string,
  ): Promise<JobCardRow> {
    if (!isPositiveInt(input.machine_id)) {
      throw new BadRequestException('machine_id is required');
    }
    if (!isPositiveInt(input.vendor_id)) {
      throw new BadRequestException('vendor_id is required');
    }

    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'job_card') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getJobCardForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const before = await this.repo.findById(id, trx);
        if (!before || before.company_id !== principal.companyId) {
          throw new NotFoundException('Sales order not found');
        }
        const after = await this.repo.createJobCard(id, input, trx).catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'job_card', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.jobCards,
            operationId: OP.add,
            entityKey: after.id,
            description: `Job card ${after.id} created from sales order ${before.number ?? id} by ${principal.username}`,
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
        if (existing) return this.getJobCardForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  private async getJobCardForUser(companyId: number, id: number): Promise<JobCardRow> {
    const row = await this.db
      .selectFrom('job_cards')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Job card not found');
    }
    return row as JobCardRow;
  }
}
