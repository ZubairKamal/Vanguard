import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { Database } from '@vanguard/db';
import type { AuthUser } from '@vanguard/shared';
import { DB } from '../db/database.module';
import { ReportNotFound } from './queries-sales';
import { REPORTS } from './catalog';
import type { FilterDef, ReportDef, ReportResult } from './reports.types';
import { PdfService } from './pdf.service';
import { ExcelService } from './excel.service';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const INT_RE = /^\d{1,10}$/;
const YEAR_RE = /^\d{4}$/;

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Kysely<Database>,
    private readonly pdfService: PdfService,
    private readonly excelService: ExcelService,
  ) {}

  private async canView(user: AuthUser, objectId: number): Promise<boolean> {
    const res = await sql<{ ok: number }>`
      select 1 as ok
      from user_privileges up
      join operation_codes oc on oc.code = up.operation_code
      where up.user_id = ${user.id} and up.company_id = ${user.companyId}
        and up.object_id = ${objectId} and oc.code = 'VIEW'
      limit 1`.execute(this.db);
    return res.rows.length > 0;
  }

  private def(id: string): ReportDef {
    const def = REPORTS.find((r) => r.id === id);
    if (!def) throw new NotFoundException('Unknown report');
    return def;
  }

  async list(user: AuthUser) {
    const checks = await Promise.all(
      REPORTS.map(async (r) => ({ r, ok: await this.canView(user, r.objectId) })),
    );
    return checks
      .filter((c) => c.ok)
      .map(({ r }) => ({
        id: r.id,
        title: r.title,
        description: r.description,
        filters: r.filters,
      }));
  }

  private validateFilters(def: ReportDef, query: Record<string, unknown>): Record<string, string> {
    const allowed = new Map<string, FilterDef>(def.filters.map((f) => [f.key, f]));
    const out: Record<string, string> = {};
    for (const [key, raw] of Object.entries(query)) {
      const f = allowed.get(key);
      if (!f) throw new BadRequestException(`Unknown filter '${key}' for report '${def.id}'`);
      const v = Array.isArray(raw) ? raw[0] : raw;
      if (v == null || v === '') {
        if (f.required) throw new BadRequestException(`Filter '${key}' is required`);
        continue;
      }
      const s = String(v);
      const ok =
        f.type === 'date'
          ? DATE_RE.test(s)
          : f.type === 'month'
            ? MONTH_RE.test(s)
            : f.type === 'int'
              ? INT_RE.test(s)
              : f.key === 'year'
                ? YEAR_RE.test(s)
                : f.key === 'kind'
                  ? s === 'Payable' || s === 'Receivable'
                  : s.length <= 100;
      if (!ok) throw new BadRequestException(`Invalid value for filter '${key}'`);
      out[key] = s;
    }
    for (const f of def.filters) {
      if (f.required && !out[f.key]) throw new BadRequestException(`Filter '${f.key}' is required`);
    }
    return out;
  }

  async run(user: AuthUser, id: string, query: Record<string, unknown>): Promise<ReportResult> {
    const def = this.def(id);
    if (!(await this.canView(user, def.objectId))) {
      throw new ForbiddenException('No permission to view this report');
    }
    const filters = this.validateFilters(def, query);
    try {
      return await def.run(this.db, user.companyId, filters);
    } catch (e) {
      if (e instanceof ReportNotFound) throw new NotFoundException(e.message);
      throw e;
    }
  }

  private async companyName(companyId: number): Promise<string> {
    const res = await sql<{ name: string }>`
      select name from companies where id = ${companyId}`.execute(this.db);
    return res.rows[0]?.name ?? `Company ${companyId}`;
  }

  async pdfBuffer(user: AuthUser, id: string, query: Record<string, unknown>): Promise<Buffer> {
    const result = await this.run(user, id, query);
    return this.pdfService.renderPdf(result, await this.companyName(user.companyId));
  }

  async excelBuffer(user: AuthUser, id: string, query: Record<string, unknown>): Promise<Buffer> {
    const result = await this.run(user, id, query);
    return this.excelService.render(result, await this.companyName(user.companyId));
  }
}
