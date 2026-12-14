import { sql, type Kysely } from 'kysely';

// Profile avatar URL/path for user accounts.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users add column avatar text`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users drop column if exists avatar`.execute(db);
}
