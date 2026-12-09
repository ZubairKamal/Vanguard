import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '../types';
import { loadSpec } from './spec';
import type { LegacyRow, LegacySource, MigrationResult } from './types';
import { PRESERVE_ON_UPDATE, projectRow } from './transform';

const CHUNK = 200;

function chunks<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * Loads every legacy table into PostgreSQL inside ONE transaction.
 * Idempotent: PK tables upsert on their legacy primary key; no-PK tables are
 * deleted (company-scoped where possible) and re-inserted. Legacy passwords
 * are never written — users.password_hash stays NULL (forced reset) and is
 * excluded from updates so later resets survive re-runs.
 */
export interface MigrationInput {
  sourceName: string;
  /** new-table-name -> legacy rows (keyed by legacy column names). */
  rows: Map<string, LegacyRow[]>;
}

/** Reads every spec table from the source; fails fast on missing tables. */
export async function loadSource(source: LegacySource): Promise<MigrationInput> {
  const spec = loadSpec();
  const rows = new Map<string, LegacyRow[]>();
  for (const name of spec.order) {
    const t = spec.tables[name]!;
    rows.set(name, await source.readTable(t.legacy));
  }
  return { sourceName: source.name, rows };
}

export async function runLegacyMigration(
  db: Kysely<Database>,
  input: MigrationInput,
  opts: { defaultCompanyId?: number } = {},
): Promise<MigrationResult> {
  const spec = loadSpec();
  const sourceRows = input.rows;

  const companyRows = sourceRows.get('companies') ?? [];
  const companies = [
    ...new Set(
      companyRows
        .map((r) => Number(r.INAMCODE))
        .filter((v) => Number.isFinite(v)),
    ),
  ];
  const defaultCompanyId = opts.defaultCompanyId ?? companies[0];
  if (!defaultCompanyId) throw new Error('source has no companies (ACMST) rows');

  const result: MigrationResult = {
    source: input.sourceName,
    companies,
    tables: [],
    totalRows: 0,
    passwordsNulled: 0,
    sequencesFixed: 0,
  };

  await db.transaction().execute(async (trx) => {
    // The stock guard only permits quantity writes inside stock_movement_post;
    // a bulk legacy load is the migration authority, so lift it for this tx.
    await sql`select set_config('app.stock_movement', 'on', true)`.execute(trx);

    for (const name of spec.order) {
      const t = spec.tables[name]!;
      const raw = sourceRows.get(name) ?? [];
      const projected = raw.map((r) => projectRow(t, r, defaultCompanyId));
      const load = t.noPk
        ? await loadNoPk(trx, name, t.columns.map((c) => c.name), projected, companies)
        : await loadUpsert(trx, name, t.pk, t.legacy, t.columns.map((c) => c.name), projected).catch(
            (e: unknown) => {
              throw new Error(`load ${name} (${t.legacy}): ${(e as Error).message}`);
            },
          );
      result.tables.push({ table: name, legacy: t.legacy, ...load });
      result.totalRows += load.inserted + load.updated;
    }

    // Passwords: count migrated users still without a usable hash.
    const pw = await sql<{ c: string }>`
      select count(*)::text as c from users
      where company_id = any(${companies}) and password_hash is null`.execute(trx);
    result.passwordsNulled = Number(pw.rows[0]?.c ?? 0);

    // Advance identity sequences past migrated ids so app inserts don't collide.
    for (const name of spec.order) {
      const t = spec.tables[name]!;
      if (t.pk.length === 1 && t.pk[0] === 'id') {
        const fixed = await fixSequence(trx, name);
        if (fixed) result.sequencesFixed++;
      }
    }
  });

  return result;
}

async function loadNoPk(
  trx: Transaction<Database>,
  table: string,
  cols: string[],
  rows: Record<string, unknown>[],
  companies: number[],
): Promise<{ inserted: number; updated: number }> {
  if (cols.includes('company_id')) {
    await sql`delete from ${sql.table(table)} where company_id = any(${companies})`.execute(trx);
  } else {
    await sql`delete from ${sql.table(table)}`.execute(trx);
  }
  let inserted = 0;
  for (const batch of chunks(rows, CHUNK)) {
    inserted += await insertRows(trx, table, cols, batch);
  }
  return { inserted, updated: 0 };
}

async function loadUpsert(
  trx: Transaction<Database>,
  table: string,
  pk: string[],
  legacy: string,
  cols: string[],
  rows: Record<string, unknown>[],
): Promise<{ inserted: number; updated: number }> {
  const preserve = new Set(PRESERVE_ON_UPDATE[table] ?? []);
  let updateCols = cols.filter((c) => !pk.includes(c) && !preserve.has(c));
  if (updateCols.length === 0) updateCols = [pk[0]!]; // no-op self-assign keeps xmax semantics
  const conflict = sql.join(pk.map((c) => sql.id(c)), sql`, `);
  const setClause =
    updateCols.length > 0
      ? sql` do update set ${sql.join(
          updateCols.map((c) => sql`${sql.id(c)} = excluded.${sql.id(c)}`),
          sql`, `,
        )}`
      : sql``;

  let inserted = 0;
  let updated = 0;
  for (const batch of chunks(rows, CHUNK)) {
    const colList = sql.join(cols.map((c) => sql.id(c)), sql`, `);
    const values = sql.join(
      batch.map(
        (r) => sql`(${sql.join(cols.map((c) => sql`${r[c] ?? null}`), sql`, `)})`,
      ),
      sql`, `,
    );
    const res = await sql<{ was_insert: boolean }>`
      insert into ${sql.table(table)} (${colList}) values ${values}
      on conflict (${conflict})${setClause}
      returning (xmax = 0) as was_insert`.execute(trx);
    for (const r of res.rows) {
      if (r.was_insert) inserted++;
      else updated++;
    }
  }
  void legacy;
  return { inserted, updated };
}

async function insertRows(
  trx: Transaction<Database>,
  table: string,
  cols: string[],
  rows: Record<string, unknown>[],
): Promise<number> {
  const colList = sql.join(cols.map((c) => sql.id(c)), sql`, `);
  const values = sql.join(
    rows.map((r) => sql`(${sql.join(cols.map((c) => sql`${r[c] ?? null}`), sql`, `)})`),
    sql`, `,
  );
  await sql`insert into ${sql.table(table)} (${colList}) values ${values}`.execute(trx);
  return rows.length;
}

async function fixSequence(trx: Transaction<Database>, table: string): Promise<boolean> {
  const seq = await sql<{ s: string | null }>`
    select pg_get_serial_sequence(${table}, 'id') as s`.execute(trx);
  const name = seq.rows[0]?.s;
  if (!name) return false;
  await sql`
    select setval(${name}::regclass,
      coalesce((select max("id") from ${sql.table(table)}), 1))`.execute(trx);
  return true;
}
