import { sql, type Kysely } from 'kysely';

// Auth/RBAC/audit infrastructure:
//  - auth_refresh_tokens: rotating refresh sessions (hash stored, never raw JWT)
//  - users: lockout + failed-attempt tracking
//  - user_logs: before/after JSONB for audit
//  - security objects + Login/Logout operations for audit FKs
//  - Settings module + Companies object + admin grants (demo resource for guards)
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    create table auth_refresh_tokens (
      id uuid primary key default gen_random_uuid(),
      user_id integer not null references users (id),
      company_id integer not null references companies (id),
      token_hash text not null unique,
      family_id uuid not null,
      expires_at timestamptz not null,
      revoked_at timestamptz,
      replaced_by uuid,
      ip text,
      user_agent text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `.execute(db);
  await sql`create index auth_refresh_tokens_user_idx on auth_refresh_tokens (user_id)`.execute(db);
  await sql`create index auth_refresh_tokens_family_idx on auth_refresh_tokens (family_id)`.execute(db);

  await sql`alter table users
    add column failed_login_attempts integer not null default 0,
    add column locked_until timestamptz,
    add column last_login_at timestamptz`.execute(db);

  await sql`alter table user_logs
    add column before_state jsonb,
    add column after_state jsonb`.execute(db);

  // Security/audit objects referenced by user_logs.object_id (FK -> objects.id)
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (140, 'Users', 'USERS', 'Users', 6, 1, 1, 10),
    (450, 'User Administration', 'User admin events', 'Users', 6, 1, 2, 10),
    (470, 'User Privileges', 'USPRV', 'Usprv', 6, 1, 3, 10),
    (999, 'API Operations', 'Generic API-level audit events', null, null, 1, 99, 10)
    on conflict (id) do nothing`.execute(db);

  // Login/logout audit operations (operations.id is integer PK, seed used 1-8)
  await sql`insert into operations (id, name, description, status_id) values
    (9, 'Login', 'User login', 10),
    (10, 'Logout', 'User logout', 10)
    on conflict (id) do nothing`.execute(db);

  // Settings module + Companies object for the guarded demo resource
  await sql`insert into modules (id, name, sort_order) values (7, 'Settings', 7)
    on conflict (id) do nothing`.execute(db);
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (600, 'Companies', 'Company settings', 'Companies', 7, 1, 1, 10)
    on conflict (id) do nothing`.execute(db);

  // Grant the seeded superuser (10/1) every operation on the new objects
  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9000 + o.id * 10 + row_number() over (order by oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id in (140, 450, 470, 600, 999)
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id in (140, 450, 470, 600, 999)`.execute(db);
  await sql`delete from objects where id in (140, 450, 470, 600, 999)`.execute(db);
  await sql`delete from operations where id in (9, 10)`.execute(db);
  await sql`delete from modules where id = 7`.execute(db);
  await sql`alter table user_logs drop column if exists before_state, drop column if exists after_state`.execute(db);
  await sql`alter table users
    drop column if exists failed_login_attempts,
    drop column if exists locked_until,
    drop column if exists last_login_at`.execute(db);
  await sql`drop table if exists auth_refresh_tokens`.execute(db);
}
