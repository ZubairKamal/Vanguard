import { sql, type Kysely } from 'kysely';

// Menu hierarchy + icon for dynamic sidebar rendering.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table objects
    add column parent_id integer references objects (id),
    add column icon text`.execute(db);
  await sql`create index objects_parent_idx on objects (parent_id)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index if exists objects_parent_idx`.execute(db);
  await sql`alter table objects drop column if exists parent_id, drop column if exists icon`.execute(db);
}
