import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DB } from '../db/database.module';
import type {
  Database,
  DeliveryChallanItemRow,
  InvoiceRow,
} from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { OBJ, OP } from './pipeline';
import { ChallansRepository } from './challans.repository';

/** Delivery Challans — list/detail/items + one-click conversion to Invoice. */
@Injectable()
export class ChallansService {
  constructor(
    private readonly repo: ChallansRepository,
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
      throw new NotFoundException('Delivery challan not found');
    }
    const items: DeliveryChallanItemRow[] = await this.repo.listItems(id);
    return { ...row, items };
  }

  /** One-click conversion: Challan -> Invoice (INV-###). */
  async convertForUser(
    principal: AuthPrincipal,
    id: number,
    key?: string,
  ): Promise<InvoiceRow> {
    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'invoice') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getInvoiceForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const before = await this.repo.findById(id, trx);
        if (!before || before.company_id !== principal.companyId) {
          throw new NotFoundException('Delivery challan not found');
        }
        const after = await this.repo.convert(id, trx).catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'invoice', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.invoices,
            operationId: OP.add,
            entityKey: after.id,
            description: `Invoice ${after.number ?? after.id} created from challan ${before.number ?? id} by ${principal.username}`,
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
        if (existing) return this.getInvoiceForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  private async getInvoiceForUser(companyId: number, id: number): Promise<InvoiceRow> {
    const row = await this.db
      .selectFrom('invoices')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Invoice not found');
    }
    return row as InvoiceRow;
  }
}
