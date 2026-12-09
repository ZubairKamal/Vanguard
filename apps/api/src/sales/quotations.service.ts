import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, QuotationRow, SalesOrderRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { IdempotencyService } from '../common/idempotency';
import { mapDbError } from '../common/db-errors';
import { DOC_STATUS } from '../common/accounting';
import { normalizeDecimal } from '../common/money';
import { QuotationsRepository, type QuotationCreate, type QuotationPatch } from './quotations.repository';
import { OBJ, OP, validateLines, type DocLineInput } from './pipeline';

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function lineTotal(lines: DocLineInput[]): number {
  return lines.reduce((s, l) => s + Number(l.quantity) * Number(l.rate), 0);
}

function validateCreate(input: QuotationCreate): void {
  if (!isInt(input.customer_id) || input.customer_id < 1) {
    throw new BadRequestException('customer_id is required');
  }
  validateLines(input.items, 'items');
}

/**
 * Quotation CRUD + one-click conversion to a Sales Order (PO).
 * Amount is always SUM(qty x rate) of the lines — never client-supplied.
 */
@Injectable()
export class QuotationsService {
  constructor(
    private readonly repo: QuotationsRepository,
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
      throw new NotFoundException('Quotation not found');
    }
    const items = await this.repo.listItems(id);
    return { ...row, items };
  }

  async createForUser(
    principal: AuthPrincipal,
    input: QuotationCreate,
    key?: string,
  ): Promise<QuotationRow> {
    validateCreate(input);
    const amount = normalizeDecimal(String(lineTotal(input.items)));

    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'quotation') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getHeaderForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const after = await this.repo.create(
          principal.companyId,
          { ...input, amount },
          input.items,
          trx,
        );
        if (key) {
          await this.idem.record(principal.companyId, key, 'quotation', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.quotations,
            operationId: OP.add,
            entityKey: after.id,
            description: `Quotation ${after.id} created by ${principal.username}`,
            after,
          },
          trx,
        );
        return after;
      });
    } catch (err) {
      if (key && IdempotencyService.isKeyConflict(err)) {
        const existing = await this.idem.find(principal.companyId, key);
        if (existing) return this.getHeaderForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  private async getHeaderForUser(companyId: number, id: number): Promise<QuotationRow> {
    const row = await this.repo.findById(id);
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Quotation not found');
    }
    return row;
  }

  /** Edit header + optionally replace lines; draft (10) only, version-checked. */
  async updateForUser(principal: AuthPrincipal, id: number, patch: QuotationPatch) {
    validateLines(patch.items, 'items');
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Quotation not found');
      }
      if (before.status_id !== DOC_STATUS.DRAFT) {
        throw new ConflictException('Only draft quotations can be edited');
      }
      const amount =
        patch.items !== undefined ? normalizeDecimal(String(lineTotal(patch.items))) : undefined;
      const after = await this.repo.updateHeader(id, patch, amount, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      if (patch.items !== undefined) {
        await this.repo.replaceItems(id, principal.companyId, patch.items, trx);
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJ.quotations,
          operationId: OP.edit,
          entityKey: id,
          description: `Quotation ${id} edited by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  /** One-click conversion: Quotation -> Sales Order (PO-###). */
  async convertForUser(principal: AuthPrincipal, id: number, key?: string): Promise<SalesOrderRow> {
    if (key) {
      const existing = await this.idem.find(principal.companyId, key);
      if (existing) {
        if (existing.entity_type !== 'sales_order') {
          throw new ConflictException('Idempotency key was used for a different entity');
        }
        return this.getOrderForUser(principal.companyId, existing.entity_id);
      }
    }

    try {
      return await this.db.transaction().execute(async (trx) => {
        const before = await this.repo.findById(id, trx);
        if (!before || before.company_id !== principal.companyId) {
          throw new NotFoundException('Quotation not found');
        }
        const after = await this.repo.convert(id, trx).catch(mapDbError);
        if (key) {
          await this.idem.record(principal.companyId, key, 'sales_order', after.id, trx);
        }
        await this.audit.record(
          {
            userId: principal.id,
            companyId: principal.companyId,
            objectId: OBJ.salesOrders,
            operationId: OP.add,
            entityKey: after.id,
            description: `Sales order ${after.number ?? after.id} created from quotation ${id} by ${principal.username}`,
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
        if (existing) return this.getOrderForUser(principal.companyId, existing.entity_id);
      }
      throw err;
    }
  }

  private async getOrderForUser(companyId: number, id: number): Promise<SalesOrderRow> {
    const row = await this.db
      .selectFrom('sales_orders')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!row || row.company_id !== companyId) {
      throw new NotFoundException('Sales order not found');
    }
    return row as SalesOrderRow;
  }
}
