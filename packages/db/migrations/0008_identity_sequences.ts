import { sql, type Kysely } from 'kysely';

// The 0003 seed inserts explicit ids into identity columns, which leaves every
// identity sequence behind the table's max(id) — the next INSERT then fails
// with a duplicate-key error (first hit by the master-data CRUD endpoints).
// Restart each identity sequence at max(id)+1. Idempotent and safe to re-run.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    do $$
    declare
      r record;
      next_id bigint;
    begin
      for r in
        select n.nspname as schema_name, c.relname as table_name, a.attname as column_name
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = 'public'
          and c.relkind = 'r'
          and a.attidentity <> ''
      loop
        execute format('select coalesce(max(%I), 0) + 1 from %I.%I',
                       r.column_name, r.schema_name, r.table_name)
          into next_id;
        execute format('alter table %I.%I alter column %I restart with %s',
                       r.schema_name, r.table_name, r.column_name, next_id);
      end loop;
    end $$
  `.execute(db);
}

export async function down(_db: Kysely<unknown>): Promise<void> {
  // Sequence positions are derived state — nothing to undo.
}
