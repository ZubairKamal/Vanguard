import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';

import type { Database } from './types';

export type { Database } from './types';
export type * from './types';

const { Pool } = pg;

export interface DbConfig {
  databaseUrl: string;
}

export function createDb(config: DbConfig): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new Pool({ connectionString: config.databaseUrl, max: 10 }),
    }),
  });
}

export async function checkDatabaseHealth(db: Kysely<Database>): Promise<boolean> {
  const result = await sql<{ ok: number }>`select 1 as ok`.execute(db);
  return result.rows.length === 1;
}
