#!/usr/bin/env node
// Creates the target database if missing, then runs Kysely migrations.
// Usage: pnpm --filter @vanguard/db db:setup   (reads ../../.env or env)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..', '..');

dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.join(repoRoot, '.env.local') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const url = new URL(databaseUrl);
const dbName = url.pathname.replace(/^\//, '');
if (!dbName) {
  console.error('DATABASE_URL must include a database name, e.g. .../vanguard_erp');
  process.exit(1);
}

// Connect to the default 'postgres' maintenance database to create the target.
const adminUrl = new URL(databaseUrl);
adminUrl.pathname = '/postgres';

const client = new pg.Client({ connectionString: adminUrl.toString() });

try {
  await client.connect();
  const { rows } = await client.query('select 1 from pg_database where datname = $1', [dbName]);
  if (rows.length === 0) {
    // Identifier can't be parameterized; dbName comes from DATABASE_URL.
    await client.query(`create database "${dbName.replace(/"/g, '""')}"`);
    console.log(`created database "${dbName}"`);
  } else {
    console.log(`database "${dbName}" already exists`);
  }
} catch (err) {
  console.error('failed to ensure database exists:', err.message ?? err);
  process.exit(1);
} finally {
  await client.end();
}

const migrate = spawnSync('pnpm', ['exec', 'tsx', 'src/migrate.ts'], {
  cwd: pkgDir,
  env: { ...process.env, DATABASE_URL: databaseUrl },
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(migrate.status ?? 1);
