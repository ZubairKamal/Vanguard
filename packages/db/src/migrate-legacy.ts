import { writeFileSync } from 'node:fs';

import { createDb } from './index';
import { loadSpec } from './legacy-migration/spec';
import { FakeLegacySource } from './legacy-migration/source';
import { MssqlSource } from './legacy-migration/mssql-source';
import { loadSource, runLegacyMigration } from './legacy-migration/migrate';
import { projectSource, buildReconciliation } from './legacy-migration/reconcile';
import type { LegacySource } from './legacy-migration/types';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}

// Usage (from packages/db):
//   pnpm exec tsx src/migrate-legacy.ts --source=fake [--seed=42] [--report=out.json]
//   pnpm exec tsx src/migrate-legacy.ts --source=mssql [--report=out.json]
// Requires DATABASE_URL. For --source=mssql also MSSQL_CONNECTION_STRING
// and the optional `mssql` package (pnpm add mssql).

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.split('=').slice(1).join('=');
}

async function main(): Promise<void> {
  const sourceName = arg('source') ?? 'fake';
  const reportPath = arg('report');

  const source: LegacySource =
    sourceName === 'mssql'
      ? new MssqlSource(arg('conn'))
      : new FakeLegacySource(Number(arg('seed') ?? 42));

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  const db = createDb({ databaseUrl });

  try {
    const input = await loadSource(source);
    const migration = await runLegacyMigration(db, input);

    const spec = loadSpec();
    const defaultCompanyId = migration.companies[0]!;
    const projected = projectSource(spec, input.rows, defaultCompanyId);
    const report = await buildReconciliation(
      db,
      spec,
      input.rows,
      projected,
      migration.companies,
      input.sourceName,
    );

    const summary = {
      source: migration.source,
      companies: migration.companies,
      tables: migration.tables.length,
      totalRows: migration.totalRows,
      inserted: migration.tables.reduce((s, t) => s + t.inserted, 0),
      updated: migration.tables.reduce((s, t) => s + t.updated, 0),
      passwordsNulled: migration.passwordsNulled,
      sequencesFixed: migration.sequencesFixed,
      mismatches: report.mismatches,
    };
    console.log(JSON.stringify(summary, null, 2));
    if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2));
    if (report.mismatches.length > 0) process.exitCode = 1;
  } finally {
    if (source instanceof MssqlSource) await source.close();
    await db.destroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
