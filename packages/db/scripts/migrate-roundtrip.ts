import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FileMigrationProvider, Migrator } from 'kysely';

import { createDb } from '../src/index';

const here = path.dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const db = createDb({ databaseUrl: process.env.DATABASE_URL! });
  const migrator = new Migrator({
    db,
    provider: new FileMigrationProvider({
      fs,
      path,
      migrationFolder: path.resolve(here, '..', 'migrations'),
    }),
  });

  // migrate all the way down, then all the way up
  for (;;) {
    const r = await migrator.migrateDown();
    if (r.error) throw r.error;
    const names = r.results?.map((x) => `${x.migrationName}:${x.status}`) ?? [];
    if (names.length === 0) break;
    console.log('down:', names.join(', '));
  }
  console.log('down: complete');

  const up = await migrator.migrateToLatest();
  if (up.error) throw up.error;
  console.log('up:', up.results?.map((x) => `${x.migrationName}:${x.status}`).join(', '));

  await db.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
