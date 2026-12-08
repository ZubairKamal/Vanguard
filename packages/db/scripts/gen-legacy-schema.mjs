#!/usr/bin/env node
// Generates migrations/0002_legacy_schema.ts and docs/db/mapping.md from
// legacy-schema.json (parsed SQL Server dump) + legacy-name-map.mjs.
// Run: node scripts/gen-legacy-schema.mjs   (from packages/db)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TABLE_MAP, SKIPPED_TABLES } from './legacy-name-map.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..', '..');

const legacy = JSON.parse(readFileSync(path.join(here, 'legacy-schema.json'), 'utf8'));

// ---------- type mapping ----------
function pgType(col) {
  switch (col.type) {
    case 'int': return 'integer';
    case 'bigint': return 'bigint';
    case 'smallint': return 'smallint';
    case 'tinyint': return 'smallint';
    case 'money': return 'numeric(19,4)';
    case 'datetime': return 'timestamptz';
    case 'bit': return 'boolean';
    case 'float': return 'numeric(19,4)'; // money rule: never float
    case 'varchar':
    case 'nvarchar':
    case 'sysname': return 'text';
    case 'varbinary': return 'bytea';
    default: throw new Error(`unmapped type ${col.type} for ${col.name}`);
  }
}

// global column renames (applied when not explicitly mapped)
function globalRename(old) {
  if (old === 'INAMCODE') return 'company_id';
  if (old === 'INYSCODE') return 'status_id';
  if (old.endsWith('VRSN')) return 'version';
  return null;
}

// ---------- build table definitions ----------
const tables = [];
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
    cols.push({ ...lc, old: lc.name, name: nn });
  }

  // company_id
  const hasCompanyCol = cols.some((c) => c.name === 'company_id');
  const isGlobal = !!spec.global;
  if (!isGlobal && !hasCompanyCol) {
    if (spec.noCompany) {
      // companies table itself: no company_id
    } else {
      cols.push({ old: null, name: 'company_id', type: 'int', nullable: false, identity: false, added: true });
    }
  }
  if (isGlobal) {
    const ci = cols.findIndex((c) => c.name === 'company_id');
    if (ci >= 0) cols.splice(ci, 1);
  }

  // version column for optimistic locking (skip audit-style immutable tables)
  const hasVersion = cols.some((c) => c.name === 'version');
  if (!isGlobal && !hasVersion && !spec.noVersion) {
    cols.push({ old: null, name: 'version', type: 'int', nullable: false, identity: false, added: true });
  }

  // audit timestamps on every table
  cols.push({ old: null, name: 'created_at', type: 'datetime', nullable: false, identity: false, added: true });
  cols.push({ old: null, name: 'updated_at', type: 'datetime', nullable: false, identity: false, added: true });

  // primary key
  let pkCols = [];
  if (spec.noPk) pkCols = [];
  else if (Array.isArray(spec.pk)) pkCols = spec.pk.map((p) => cols.find((c) => c.old === p || c.name === p)?.name).filter(Boolean);
  else if (spec.pk) {
    const c = cols.find((x) => x.old === spec.pk || x.name === spec.pk);
    if (c) pkCols = [c.name];
  } else if (spec.datePk) {
    const c = cols.find((x) => x.name === spec.cols?.[legacyCols[0].name]);
    if (c) pkCols = [c.name];
  } else {
    // default: the identity column, else first NOT NULL int col
    const ident = cols.find((c) => c.identity);
    if (ident) pkCols = [ident.name];
    else {
      const nnInt = cols.find((c) => !c.nullable && c.type === 'int' && !c.added);
      if (nnInt) pkCols = [nnInt.name];
    }
  }
  if (pkCols.length === 0 && !spec.noPk) errors.push(`${oldName}: no PK determined`);

  tables.push({ old: oldName, ...spec, cols, pkCols });
}

for (const t of Object.keys(legacy)) {
  if (SKIPPED_TABLES.includes(t)) continue;
  if (!TABLE_MAP[t]) errors.push(`legacy table ${t} missing from TABLE_MAP`);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}

// ---------- foreign keys ----------
// [table, column, refTable, refColumn, compositeWithCompany?]
const FK_RULES = [
  ['company_id', 'companies', 'id'],
  ['status_id', 'statuses', 'id'],
  ['user_id', 'users', 'id'],
  ['object_id', 'objects', 'id'],
  ['module_id', 'modules', 'id'],
  ['module_code', 'modules', 'id'],
  ['user_type_id', 'user_types', 'id'],
  ['account_id', 'accounts', 'id'],
  ['department_id', 'departments', 'id'],
  ['cost_center_id', 'cost_centers', 'id'],
  ['customer_id', 'customers', 'id'],
  ['vendor_id', 'vendors', 'id'],
  ['item_id', 'items', 'id'],
  ['employee_id', 'employees', 'id'],
  ['employee_type_id', 'employee_types', 'id'],
  ['machine_id', 'machines', 'id'],
  ['job_card_id', 'job_cards', 'id'],
  ['print_job_id', 'print_jobs', 'id'],
  ['delay_reason_id', 'delay_reasons', 'id'],
  ['quotation_id', 'quotations', 'id'],
  ['sales_order_id', 'sales_orders', 'id'],
  ['delivery_challan_id', 'delivery_challans', 'id'],
  ['invoice_id', 'invoices', 'id'],
  ['inventory_order_id', 'inventory_orders', 'id'],
  ['supply_id', 'supplies', 'id'],
  ['default_object_id', 'objects', 'id'],
  ['operation_id', 'operations', 'id'],
];

function fksFor(t) {
  const fks = [];
  for (const c of t.cols) {
    for (const [col, rt, rc] of FK_RULES) {
      if (c.name !== col) continue;
      if (rt === t.name) continue; // no self fks for now
      const reft = tables.find((x) => x.name === rt);
      if (!reft) continue;
      // composite FK when the referenced PK includes company_id
      const refHasCompanyInPk = reft.pkCols.includes('company_id');
      const thisHasCompany = t.cols.some((x) => x.name === 'company_id');
      if (refHasCompanyInPk && thisHasCompany && c.name !== 'company_id') {
        fks.push({ cols: [c.name, 'company_id'], ref: rt, refCols: [rc, 'company_id'] });
      } else {
        fks.push({ cols: [c.name], ref: rt, refCols: [rc] });
      }
    }
  }
  // explicit extra FKs
  const extra = EXTRA_FKS[t.name] ?? [];
  for (const [col, rt, rc] of extra) fks.push({ cols: [col], ref: rt, refCols: [rc] });
  return fks;
}

const EXTRA_FKS = {
  user_privileges: [['operation_code', 'operation_codes', 'code']],
  privilege_matrix: [['object_id', 'objects', 'id'], ['operation_code', 'operation_codes', 'code']],
  user_modules: [],
  vouchers: [],
};

// voucher_type_id needs composite FK (voucher_types PK = id + company_id)
for (const t of tables) {
  const c = t.cols.find((x) => x.name === 'voucher_type_id');
  if (c && t.cols.some((x) => x.name === 'company_id')) {
    t.fksOverride = (t.fksOverride ?? []).concat([{ cols: ['voucher_type_id', 'company_id'], ref: 'voucher_types', refCols: ['id', 'company_id'] }]);
  }
}

// ---------- creation order (FK-safe) ----------
const CREATE_ORDER = [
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

const byName = new Map(tables.map((t) => [t.name, t]));
const ordered = CREATE_ORDER.map((n) => byName.get(n));
const missingOrder = tables.filter((t) => !CREATE_ORDER.includes(t.name));
if (missingOrder.length) errors.push(`tables missing CREATE_ORDER: ${missingOrder.map((t) => t.name)}`);
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }

// ---------- emit SQL ----------
function colDef(c) {
  const parts = [`"${c.name}"`, pgType(c)];
  if (c.identity) parts.push('generated by default as identity');
  if (c.name === 'version') parts.push('not null default 1');
  else if (c.name === 'company_id') parts.push('not null');
  else if (c.name === 'created_at' || c.name === 'updated_at') parts.push('not null default now()');
  else if (!c.nullable && !c.identity) parts.push('not null');
  return parts.join(' ');
}

const statements = [];
const ddl = [];

for (const t of ordered) {
  const lines = t.cols.map((c) => `  ${colDef(c)}`);
  if (t.pkCols.length) lines.push(`  primary key (${t.pkCols.map((c) => `"${c}"`).join(', ')})`);
  ddl.push(`create table "${t.name}" (\n${lines.join(',\n')}\n)`);
}

// foreign keys after all tables exist
for (const t of ordered) {
  const fks = [...fksFor(t), ...(t.fksOverride ?? [])];
  // de-dupe composite voucher fks against rule-generated ones
  const seenFk = new Set();
  for (const fk of fks) {
    const key = fk.cols.join(',');
    if (seenFk.has(key)) continue;
    seenFk.add(key);
    const cname = `fk_${t.name}_${fk.cols[0]}`;
    ddl.push(
      `alter table "${t.name}" add constraint "${cname}" ` +
      `foreign key (${fk.cols.map((c) => `"${c}"`).join(', ')}) ` +
      `references "${fk.ref}" (${fk.refCols.map((c) => `"${c}"`).join(', ')})`,
    );
  }
}

// indexes on company_id and common FK columns
const INDEX_COLS = new Set([
  'company_id', 'status_id', 'user_id', 'account_id', 'department_id',
  'cost_center_id', 'customer_id', 'vendor_id', 'item_id', 'employee_id',
  'machine_id', 'job_card_id', 'print_job_id', 'object_id', 'operation_id',
  'voucher_type_id', 'quotation_id', 'sales_order_id', 'delivery_challan_id',
  'invoice_id', 'inventory_order_id', 'supply_id',
]);
for (const t of ordered) {
  for (const c of t.cols) {
    if (!INDEX_COLS.has(c.name)) continue;
    if (t.pkCols.includes(c.name) && t.pkCols.length === 1) continue;
    ddl.push(`create index "idx_${t.name}_${c.name}" on "${t.name}" ("${c.name}")`);
  }
}

statements.push(...ddl);

const upSql = statements.join(';\n\n') + ';\n';
const downSql =
  [...ordered].reverse().map((t) => `drop table if exists "${t.name}" cascade;`).join('\n') + '\n';

const migrationTs = `// GENERATED by scripts/gen-legacy-schema.mjs — do not edit by hand.
// Legacy SQL Server schema (VanguardRef) ported to PostgreSQL.
import { sql, type Kysely } from 'kysely';

const UP_STATEMENTS = ${JSON.stringify(statements, null, 2)};

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const stmt of UP_STATEMENTS) {
    await sql.raw(stmt).execute(db);
  }
}

const DOWN_STATEMENTS = ${JSON.stringify([...ordered].reverse().map((t) => `drop table if exists "${t.name}" cascade`), null, 2)};

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const stmt of DOWN_STATEMENTS) {
    await sql.raw(stmt).execute(db);
  }
}
`;
// strip the unused upSql/downSql vars warning by not emitting them
void upSql; void downSql;

writeFileSync(path.join(pkgDir, 'migrations', '0002_legacy_schema.ts'), migrationTs);

// ---------- mapping.md ----------
const lines = [];
lines.push('# Database Mapping: Legacy SQL Server -> PostgreSQL');
lines.push('');
lines.push('Generated by `packages/db/scripts/gen-legacy-schema.mjs` from the restored `VanguardRef` schema.');
lines.push('Every table gained `company_id` (where applicable), `created_at`, `updated_at` and `version`');
lines.push('columns for optimistic locking. `money` -> `numeric(19,4)`, `datetime` -> `timestamptz`,');
lines.push('`bit` -> `boolean`, `varchar`/`nvarchar` -> `text`.');
lines.push('');
lines.push('## Tables');
lines.push('');
lines.push('| Legacy | New | Primary key | Notes |');
lines.push('|---|---|---|---|');
const NOTES = {
  accounts: 'Chart of accounts (was ACCHD).',
  companies: 'Company master (was ACMST); INAMCODE is the company key used everywhere as company_id.',
  voucher_types: 'Composite PK (id, company_id) preserved from (INVTCODE, INAMCODE).',
  user_logs: 'Audit trail written by every write procedure (was USLOG).',
  special_journals_archive: 'Legacy copy of SPJNL kept for fidelity.',
  temp_vouchers_archive: 'Legacy copy of VCTMP.',
  vendors_legacy: 'Legacy copy of VENDR.',
  titles_archive: 'Legacy copy of TITLE.',
  material_order_payments: 'MORDR1 guessed as paid material orders — OPEN QUESTION.',
  due_installments: 'PGDIP purpose unclear — OPEN QUESTION.',
  research_rows: 'RSRCH had no PK and float columns; floats mapped to numeric per money rule.',
  staging_excel: 'Import staging; exact feature unknown — OPEN QUESTION.',
  staging_payable: 'Import staging (was EXCEP); exact feature unknown — OPEN QUESTION.',
  staging_receivable: 'Import staging (was EXCER); exact feature unknown — OPEN QUESTION.',
  employee_logs: 'Unused by current procedures — OPEN QUESTION.',
  fatwa_entries: 'Religious content table, possibly unrelated to ERP core.',
  stat_lookup: 'Purpose unclear — OPEN QUESTION.',
  shift_slabs: 'One row per date; PK is the slab date.',
  attendance: 'Composite PK (employee_id, attendance_date, punch_time, punch_type).',
  process_boards: 'Process/board combos for job-delay display.',
};
for (const t of ordered) {
  const pk = t.pkCols.length ? t.pkCols.join(' + ') : '(none)';
  lines.push(`| ${t.old} | ${t.name} | ${pk} | ${NOTES[t.name] ?? ''} |`);
}
lines.push('');
lines.push('## Column conventions');
lines.push('');
lines.push('- `INAMCODE` -> `company_id` (FK to `companies.id`), except on `companies` itself.');
lines.push('- `INYSCODE` -> `status_id` (FK to `statuses.id`).');
lines.push('- `*VRSN` version columns -> `version` (integer, optimistic locking).');
lines.push('- `IN*CODE` keys -> `id`; references -> `<entity>_id`.');
lines.push('- `VC*`/`NV*` -> `text`; `MN*` -> `numeric(19,4)`; `DT*` -> `timestamptz`; `BT*` -> `boolean`; `TI*` -> `smallint`; `BI*` -> `bigint`.');
lines.push('- Added everywhere (except global lookups): `company_id`, `created_at`, `updated_at`, `version`.');
lines.push('');
lines.push('## Skipped');
lines.push('');
lines.push('- `sysdiagrams` — SQL Server diagramming artifact, not business data.');
lines.push('- `sp_helpdiagram*`, `sp_*diagram*` procedures — SQL Server internals, not ported.');
lines.push('');
lines.push('## Column-level mapping');
lines.push('');
for (const t of ordered) {
  lines.push(`### ${t.old} -> ${t.name}`);
  lines.push('');
  lines.push('| Legacy column | New column | Type |');
  lines.push('|---|---|---|');
  for (const c of t.cols) {
    const ty = c.added ? '(added)' : pgType(c);
    lines.push(`| ${c.old ?? '—'} | ${c.name} | ${ty} |`);
  }
  lines.push('');
}

mkdirSync(path.join(repoRoot, 'docs', 'db'), { recursive: true });
writeFileSync(path.join(repoRoot, 'docs', 'db', 'mapping.md'), lines.join('\n'));

console.log(`generated ${ordered.length} tables -> migrations/0002_legacy_schema.ts`);
console.log(`wrote docs/db/mapping.md`);

