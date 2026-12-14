import { sql, type Kysely } from 'kysely';

// Dedicated account lifecycle status for users (the shared `statuses`
// table encodes document workflow states, not account states).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table users
    add column account_status text not null default 'active'
    check (account_status in ('active','inactive','suspended','pending'))`.execute(db);
  await sql`create index users_account_status_idx on users (company_id, account_status)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index if exists users_account_status_idx`.execute(db);
  await sql`alter table users drop column if exists account_status`.execute(db);
}
