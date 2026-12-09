#!/usr/bin/env node
// Generates scripts/legacy-migration-spec.json — the frozen table/column
// contract the data migrator (src/legacy-migration) consumes. Derived from
// legacy-name-map.mjs + legacy-schema.json using the same rules as
// gen-legacy-schema.mjs. Run: node scripts/gen-legacy-migration-spec.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TABLE_MAP, SKIPPED_TABLES } from './legacy-name-map.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const legacy = JSON.parse(readFileSync(path.join(here, 'legacy-schema.json'), 'utf8'));

function pgType(col) {
  switch (col.type) {
    case 'int': return 'integer';
    case 'bigint': return 'bigint';
    case 'smallint':
    case 'tinyint': return 'smallint';
    case 'money':
    case 'float': return 'numeric';
    case 'datetime': return 'timestamptz';
    case 'bit': return 'boolean';
    case 'varchar':
    case 'nvarchar':
    case 'sysname': return 'text';
    case 'varbinary': return 'bytea';
    default: throw new Error(`unmapped type ${col.type} for ${col.name}`);
  }
}

function globalRename(old) {
  if (old === 'INAMCODE') return 'company_id';
  if (old === 'INYSCODE') return 'status_id';
  if (old.endsWith('VRSN')) return 'version';
  return null;
}

const tables = {};
const errors = [];

for (const [oldName, spec0] of Object.entries(TABLE_MAP)) {
  const legacyCols = legacy[oldName];
  if (!legacyCols) { errors.push(`no legacy schema for ${oldName}`); continue; }
  const spec = { ...spec0 };

  const cols = [];
  const seen = new Set();
  for (const lc of legacyCols) {
    let nn = spec.cols?.[lc.name];
    if (nn === undefined) nn = globalRename(lc.name);
    if (nn === undefined) { errors.push(`${oldName}.${lc.name} has no name mapping`); continue; }
    if (seen.has(nn)) { errors.push(`${oldName}: duplicate new name ${nn}`); continue; }
    seen.add(nn);
    cols.push({ old: lc.name, name: nn, type: pgType(lc), nullable: lc.nullable });
  }

  const hasCompanyCol = cols.some((c) => c.name === 'company_id');
  const isGlobal = !!spec.global;
  if (!isGlobal && !hasCompanyCol && !spec.noCompany) {
    cols.push({ old: null, name: 'company_id', type: 'integer', nullable: false, addedCompany: true });
  }
  if (isGlobal) {
    const ci = cols.findIndex((c) => c.name === 'company_id');
    if (ci >= 0) cols.splice(ci, 1);
  }

  // PK resolution (same rules as gen-legacy-schema)
  let pkCols = [];
  if (spec.noPk) pkCols = [];
  else if (Array.isArray(spec.pk)) {
    pkCols = spec.pk.map((p) => cols.find((c) => c.old === p || c.name === p)?.name).filter(Boolean);
  } else if (spec.pk) {
    const c = cols.find((x) => x.old === spec.pk || x.name === spec.pk);
    if (c) pkCols = [c.name];
  } else if (spec.datePk) {
    const first = cols.find((x) => !x.addedCompany);
    if (first) pkCols = [first.name];
  } else {
    const nnInt = cols.find((c) => !c.nullable && c.type === 'integer' && c.old !== null);
    if (nnInt) pkCols = [nnInt.name];
  }
  if (pkCols.length === 0 && !spec.noPk) errors.push(`${oldName}: no PK determined`);

  tables[spec.name ?? oldName] = {
    legacy: oldName,
    pk: pkCols,
    global: isGlobal || undefined,
    noPk: spec.noPk || undefined,
    columns: cols,
  };
}

for (const t of Object.keys(legacy)) {
  if (SKIPPED_TABLES.includes(t)) continue;
  const mapped = Object.values(TABLE_MAP).some((s) => s.name === t || Object.keys(legacy).includes(t));
  void mapped;
}

// FK-safe load order — mirrors CREATE_ORDER in gen-legacy-schema.mjs.
const ORDER = [
  'companies', 'statuses', 'modules', 'features', 'objects', 'operations',
  'operation_codes', 'user_types', 'users', 'departments', 'delay_reasons',
  'employee_types', 'employee_type_details', 'machines', 'accounts',
  'cost_centers', 'voucher_types', 'items', 'customers', 'vendors',
  'vendors_legacy', 'contacts', 'supplies', 'materials', 'material_orders',
  'material_order_payments', 'quotations', 'quotation_items', 'sales_orders',
  'sales_order_items', 'delivery_challans', 'delivery_challan_items',
  'invoices', 'invoice_items', 'inventory_orders', 'inventory_transactions',
  'print_jobs', 'job_cards', 'job_delays', 'process_boards',
  'employees', 'shift_slabs', 'attendance', 'employee_logs',
  'vouchers', 'journal_entries', 'special_journals', 'special_journals_archive',
  'temp_vouchers', 'temp_vouchers_archive', 'titles', 'titles_archive',
  'title_items', 'cash_transfer_log', 'cost_center_daily_totals',
  'account_balances', 'fund_adjustments', 'backup_logs', 'staging_excel',
  'staging_payable', 'staging_receivable', 'due_installments',
  'fatwa_entries', 'research_rows', 'stat_lookup', 'user_privileges',
  'user_modules', 'user_logs', 'privilege_matrix',
];

const missing = ORDER.filter((n) => !tables[n]);
const extra = Object.keys(tables).filter((n) => !ORDER.includes(n));
if (missing.length) errors.push(`spec tables missing from ORDER: ${missing}`);
if (extra.length) errors.push(`ORDER missing tables: ${extra}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }

const spec = {
  generatedBy: 'scripts/gen-legacy-migration-spec.mjs',
  tables,
  order: ORDER,
};
writeFileSync(
  path.join(here, 'legacy-migration-spec.json'),
  JSON.stringify(spec, null, 2) + '\n',
);
console.log(`wrote legacy-migration-spec.json: ${ORDER.length} tables`);
