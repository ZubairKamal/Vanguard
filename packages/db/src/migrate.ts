import { promises as fs } from 'node:fs';
import path from 'node:path';

import { FileMigrationProvider, Migrator } from 'kysely';

import { createDb } from './index';

// Run from the package directory (pnpm --filter @vanguard/db migrate / db:setup).
const migrationsDir = path.resolve(process.cwd(), 'migrations');

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not set');
  }

  const db = createDb({ databaseUrl });
  const migrator = new Migrator({
    db,
    provider: new FileMigrationProvider({
      fs,
      path,
      migrationFolder: migrationsDir,
    }),
  });

  const { error, results } = await migrator.migrateToLatest();

  results?.forEach((result) => {
    if (result.status === 'Success') {
      console.log(`migration "${result.migrationName}" was executed successfully`);
    } else if (result.status === 'Error') {
      console.error(`failed to execute migration "${result.migrationName}"`);
    }
  });

  if (error) {
    console.error('migration failed:', error);
    process.exitCode = 1;
  } else {
    console.log('migrations up to date');
  }

  await db.destroy();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
