import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql, type Kysely } from 'kysely';

import { createDb, type Database } from '../index';
import { loadSpec } from './spec';
import { FakeLegacySource } from './source';
import { loadSource, runLegacyMigration, type MigrationInput } from './migrate';
import { projectSource, buildReconciliation, type ReconciliationReport } from './reconcile';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const COMPANIES = [9001, 9002];
const GLOBAL_ID_FLOOR = 900_000;

function stripVolatile(r: ReconciliationReport): unknown {
  const { generatedAt: _g, ...rest } = r;
  return rest;
}

(RUN ? describe : describe.skip)('legacy migration (fake source, real PostgreSQL)', () => {
  let db: Kysely<Database>;
  let input: MigrationInput;
  let migration: Awaited<ReturnType<typeof runLegacyMigration>>;
  let report: ReconciliationReport;
  let report2: ReconciliationReport;

  async function reconcile() {
    const spec = loadSpec();
    const projected = projectSource(spec, input.rows, migration.companies[0]!);
    return buildReconciliation(
      db,
      spec,
      input.rows,
      projected,
      migration.companies,
      input.sourceName,
    );
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    input = await loadSource(new FakeLegacySource(42));
    migration = await runLegacyMigration(db, input);
    report = await reconcile();
    // Second run — must produce the same result.
    const migration2 = await runLegacyMigration(db, input);
    expect(migration2.totalRows).toBe(migration.totalRows);
    report2 = await reconcile();
  }, 120_000);

  afterAll(async () => {
    // Remove every fake row: company-scoped by company_id, global by high ids.
    const spec = loadSpec();
    for (const name of [...spec.order].reverse()) {
      const t = spec.tables[name]!;
      const hasCompany = t.columns.some((c) => c.name === 'company_id');
      try {
        if (hasCompany) {
          await sql`delete from ${sql.table(name)} where company_id = any(${COMPANIES})`.execute(db);
        } else if (name === 'modules') {
          await sql`delete from modules where id >= 9000`.execute(db);
        } else if (name === 'privilege_matrix') {
          await sql`delete from privilege_matrix where object_id >= ${GLOBAL_ID_FLOOR}`.execute(db);
        } else if (name === 'employee_type_details') {
          await sql`delete from employee_type_details where employee_type_id >= ${GLOBAL_ID_FLOOR}`.execute(db);
        } else if (t.pk.length === 1 && t.pk[0] === 'id') {
          await sql`delete from ${sql.table(name)} where id >= ${GLOBAL_ID_FLOOR}`.execute(db);
        }
      } catch (e) {
        console.warn(`cleanup ${name}: ${(e as Error).message}`);
      }
    }
    // Alert-scan notifications aren't part of the legacy spec.
    await sql`delete from notifications where company_id = any(${COMPANIES})`.execute(db);
    await sql`delete from companies where id = any(${COMPANIES})`.execute(db);
    await db.destroy();
  });

  it('loads every spec table', () => {
    const spec = loadSpec();
    expect(migration.tables).toHaveLength(spec.order.length);
    expect(migration.totalRows).toBeGreaterThan(0);
    expect(migration.companies.sort()).toEqual(COMPANIES);
  });

  it('reconciliation reports zero mismatches on a clean load', () => {
    expect(report.mismatches).toEqual([]);
  });

  it('running it twice gives the same result', () => {
    expect(stripVolatile(report2)).toEqual(stripVolatile(report));
    // second run updated rows in place rather than duplicating them
    const dup = report2.tables.filter((t) => t.targetRows !== t.sourceRows);
    expect(dup).toEqual([]);
  });

  it('never migrates legacy passwords — forces a reset', () => {
    expect(report.usersPasswordsNulled).toBe(4);
    return db
      .selectFrom('users')
      .select('password_hash')
      .where('company_id', 'in', COMPANIES)
      .execute()
      .then((rows) => {
        expect(rows.length).toBe(4);
        for (const r of rows) expect(r.password_hash).toBeNull();
      });
  });

  it('preserves passwords reset after migration on re-run', async () => {
    const user = await db
      .selectFrom('users')
      .select('id')
      .where('company_id', '=', 9001)
      .executeTakeFirstOrThrow();
    await sql`update users set password_hash = '$argon2id$reset' where id = ${user.id}`.execute(db);
    await runLegacyMigration(db, input);
    const after = await db
      .selectFrom('users')
      .select('password_hash')
      .where('id', '=', user.id)
      .executeTakeFirstOrThrow();
    expect(after.password_hash).toBe('$argon2id$reset');
    await sql`update users set password_hash = null where id = ${user.id}`.execute(db);
  });

  it('reports every mismatch when target data diverges', async () => {
    // Flip a posted leg back to Entered (drops it from the trial balance) and
    // delete a supply row (drops stock on hand + row count).
    const leg = await db
      .selectFrom('journal_entries')
      .select('id')
      .where('company_id', '=', 9001)
      .where('status_id', '=', 90)
      .executeTakeFirstOrThrow();
    await sql`update journal_entries set status_id = 10 where id = ${leg.id}`.execute(db);
    const supply = await db
      .selectFrom('supplies')
      .select('id')
      .where('company_id', '=', 9001)
      .executeTakeFirstOrThrow();
    // The stock guard only allows quantity writes inside the movement path;
    // lift it for this test transaction.
    await db.transaction().execute(async (trx) => {
      await sql`select set_config('app.stock_movement', 'on', true)`.execute(trx);
      await sql`update supplies set quantity = quantity + 3 where id = ${supply.id}`.execute(trx);
    });
    await sql`delete from user_logs where company_id = 9001`.execute(db);

    const bad = await reconcile();
    expect(bad.mismatches.length).toBeGreaterThan(0);
    const text = bad.mismatches.join('\n');
    expect(text).toMatch(/trial balance account/);
    expect(text).toMatch(/stock supplies quantity/);
    expect(text).toMatch(/row count user_logs/);

    // Restore and confirm clean again.
    await sql`update journal_entries set status_id = 90 where id = ${leg.id}`.execute(db);
    await db.transaction().execute(async (trx) => {
      await sql`select set_config('app.stock_movement', 'on', true)`.execute(trx);
      await sql`update supplies set quantity = quantity - 3 where id = ${supply.id}`.execute(trx);
    });
    await runLegacyMigration(db, input); // re-inserts the deleted user_logs
    const good = await reconcile();
    expect(good.mismatches).toEqual([]);
  });
});
