// Generates a sample PDF for every report in the catalog.
// Usage (from apps/api): node scripts/gen-report-samples.mjs
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.loadEnvFile?.('../../.env');

const require = createRequire(import.meta.url);
const { createDb } = require('@vanguard/db');
const { ReportsService } = require('../dist/reports/reports.service.js');
const { PdfService } = require('../dist/reports/pdf.service.js');
const { ExcelService } = require('../dist/reports/excel.service.js');
const { REPORTS } = require('../dist/reports/catalog.js');

const apiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(apiDir, '../../design/reports');
mkdirSync(outDir, { recursive: true });

const db = createDb({ databaseUrl: process.env.DATABASE_URL });
const service = new ReportsService(db, new PdfService(), new ExcelService());
const admin = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };

const WIDE = { from: '2000-01-01', to: '2100-01-01' };

async function pick(table) {
  const r = await db.selectFrom(table).select('id').where('company_id', '=', 1).orderBy('id').executeTakeFirst();
  return r?.id ?? 0;
}

const docIds = {
  'quotation-single': await pick('quotations'),
  'challan-single': await pick('delivery_challans'),
  'invoice-single': await pick('invoices'),
  'invor-detail': await pick('inventory_orders'),
};

function filtersFor(id, def) {
  const out = {};
  for (const f of def.filters) {
    if (f.key === 'from') out.from = WIDE.from;
    else if (f.key === 'to') out.to = WIDE.to;
    else if (f.key === 'account_id') out.account_id = '100';
    else if (f.key === 'year') out.year = String(new Date().getFullYear());
    else if (f.key === 'as_of') out.as_of = '2100-01-01';
    else if (f.key === 'kind') out.kind = 'Payable';
    else if (f.key === 'id') {
      out.id = String(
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
  return out;
}

let ok = 0;
const failures = [];
for (const def of REPORTS) {
  try {
    const filters = filtersFor(def.id, def);
    const buf = await service.pdfBuffer(admin, def.id, filters);
    writeFileSync(path.join(outDir, `${def.id}.pdf`), buf);
    ok += 1;
    console.log(`ok  ${def.id}  (${buf.length} bytes)`);
  } catch (e) {
    failures.push(def.id);
    console.log(`ERR ${def.id}: ${e.message}`);
  }
}
console.log(`\n${ok}/${REPORTS.length} sample PDFs written to ${outDir}`);
if (failures.length) process.exitCode = 1;
process.exit(process.exitCode ?? 0);
