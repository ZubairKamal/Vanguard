import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`create extension if not exists pgcrypto`.execute(db);

  await sql`
    create table if not exists audit_log (
      id bigserial primary key,
      user_id integer not null,
      company_id integer not null,
      object_code integer not null,
      operation_code integer not null,
      occurred_at timestamptz not null default now(),
      entity_key bigint not null,
      description text not null
    )
  `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop table if exists audit_log`.execute(db);
}
