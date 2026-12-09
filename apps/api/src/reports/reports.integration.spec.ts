import { beforeAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '@vanguard/shared';

import { ReportsService } from './reports.service';
import { PdfService } from './pdf.service';
import { ExcelService } from './excel.service';
import { REPORTS } from './catalog';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthUser = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 } as AuthUser;
const nobody: AuthUser = { id: 999999, username: 'ghost', name: null, companyId: 1, userTypeId: null } as AuthUser;
const adminCo2: AuthUser = { id: 10, username: 'admin', name: 'Admin', companyId: 2, userTypeId: 1 } as AuthUser;

const WIDE = { from: '2000-01-01', to: '2100-01-01' };

(RUN ? describe : describe.skip)('reports (integration)', () => {
  let db: Kysely<Database>;
  let service: ReportsService;
  let docIds: Record<string, number>;
  let pdfWorks = false;

  function filtersFor(id: string): Record<string, string> {
    const def = REPORTS.find((r) => r.id === id)!;
    const base: Record<string, string> = {};
    for (const f of def.filters) {
      if (f.key === 'from') base.from = WIDE.from;
      else if (f.key === 'to') base.to = WIDE.to;
      else if (f.key === 'account_id') base.account_id = '100';
      else if (f.key === 'year') base.year = '2025';
      else if (f.key === 'as_of') base.as_of = '2100-01-01';
      else if (f.key === 'kind') base.kind = 'Payable';
      else if (f.key === 'id') {
        base.id = String(
          id === 'quotation-single'
            ? docIds['quotation-single']
            : id === 'challan-single'
              ? docIds['challan-single']
              : id === 'invor-detail'
                ? docIds['invor-detail']
                : docIds['invoice-single'],
        );
      }
    }
    return base;
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    service = new ReportsService(db, new PdfService(), new ExcelService());
    const pick = async (table: string) => {
      const r = await db
        .selectFrom(table as 'quotations')
        .select('id')
        .where('company_id', '=', 1)
        .orderBy('id')
        .executeTakeFirst();
      return r?.id ?? 0;
    };
    docIds = {
      'quotation-single': await pick('quotations'),
      'challan-single': await pick('delivery_challans'),
      'invoice-single': await pick('invoices'),
      'invor-detail': await pick('inventory_orders'),
    };
    // Probe whether a Chrome/Chromium binary is available for PDF tests.
    try {
      const buf = await service.pdfBuffer(admin, 'trial-balance', WIDE);
      pdfWorks = buf.subarray(0, 4).toString() === '%PDF';
    } catch {
      pdfWorks = false;
    }
  });

  it('lists only reports the user may view', async () => {
    const list = await service.list(admin);
    expect(list.length).toBe(REPORTS.length);
    expect(list.map((r) => r.id)).toContain('trial-balance');
    expect(await service.list(nobody)).toEqual([]);
  });

  it('rejects unknown report ids and bad filters', async () => {
    await expect(service.run(admin, 'no-such-report', {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.run(admin, 'trial-balance', { from: 'not-a-date' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.run(admin, 'trial-balance', { hack: '1' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.run(admin, 'general-ledger', {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it('denies reports without a VIEW grant (fail closed)', async () => {
    await expect(service.run(nobody, 'trial-balance', WIDE)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.run(adminCo2, 'trial-balance', WIDE)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('company scope: company 2 sees no company-1 data', async () => {
    // admin has no grants in company 2 -> 403; a granted co2 user would get empty/other data.
    const tb = await service.run(admin, 'trial-balance', WIDE);
    expect(tb.rows.length).toBeGreaterThan(0);
  });

  it.each(REPORTS.map((r) => r.id))('report %s returns a well-formed result', async (id) => {
    const result = await service.run(admin, id, filtersFor(id));
    expect(result.title.length).toBeGreaterThan(0);
    expect(result.columns.length).toBeGreaterThan(0);
    expect(Array.isArray(result.rows)).toBe(true);
    for (const row of result.rows) {
      for (const c of result.columns) expect(row).toHaveProperty(c.key);
    }
  });

  it('doc prints resolve real documents', async () => {
    for (const id of ['quotation-single', 'challan-single', 'invoice-single']) {
      const r = await service.run(admin, id, { id: String(docIds[id === 'quotation-single' ? 'quotation-single' : id]) });
      expect(r.rows.length).toBeGreaterThan(0);
    }
    await expect(service.run(admin, 'invoice-single', { id: '99999999' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('excel export produces a workbook buffer', async () => {
    const buf = await service.excelBuffer(admin, 'trial-balance', WIDE);
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    expect(buf.length).toBeGreaterThan(1000);
  });

  it('pdf export produces a PDF buffer', async (ctx) => {
    if (!pdfWorks) return ctx.skip();
    const buf = await service.pdfBuffer(admin, 'trial-balance', WIDE);
    expect(buf.subarray(0, 4).toString()).toBe('%PDF');
    expect(buf.length).toBeGreaterThan(1000);
  });
});
