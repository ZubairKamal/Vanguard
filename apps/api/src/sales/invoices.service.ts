import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, InvoiceItemRow, InvoiceRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { OBJ, OP } from './pipeline';
import { InvoicesRepository } from './invoices.repository';

/** Invoices — list/detail/items + post (ledger + stock in one transaction). */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly repo: InvoicesRepository,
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
      throw new NotFoundException('Invoice not found');
    }
    const items: InvoiceItemRow[] = await this.repo.listItems(id);
    return { ...row, items };
  }

  /**
   * Post the invoice: invoice_post() writes the AR/income journal legs and
   * the stock 'out' movements inside one PL/pgSQL call — a single transaction.
   * Re-posting is rejected (already_posted); stock can never be issued twice.
   */
  async postForUser(
    principal: AuthPrincipal,
    id: number,
    key?: string,
  ): Promise<InvoiceRow> {
    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'invoice_post') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.repo.findById(existing.entity_id).then((row) => {
          if (!row || row.company_id !== principal.companyId) {
            throw new NotFoundException('Invoice not found');
          }
          return row;
        });
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const before = await this.repo.findById(id, trx);
        if (!before || before.company_id !== principal.companyId) {
          throw new NotFoundException('Invoice not found');
        }
        const after = await this.repo.post(id, trx).catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'invoice_post', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.invoices,
            operationId: OP.post,
            entityKey: id,
            description: `Invoice ${before.number ?? id} posted by ${principal.username} (journal + stock issued)`,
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
        if (existing) {
          const row = await this.repo.findById(existing.entity_id);
          if (row && row.company_id === principal.companyId) return row;
        }
      }
      throw err;
    }
  }
}
