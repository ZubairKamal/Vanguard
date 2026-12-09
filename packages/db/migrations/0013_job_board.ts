import { sql, type Kysely } from 'kysely';

// Live job board: a stage column on job_cards (Design -> Printing ->
// Finishing -> Delivery), a notifications table for deadline/delay/low-stock
// alerts (deduplicated per company via a unique key), and permission objects
// for the board, delay reasons and notifications under Production (id 4).
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---- job card stage --------------------------------------------------------
  await sql`alter table job_cards
    add column stage text not null default 'design'
    check (stage in ('design','printing','finishing','delivery'))`.execute(db);
  await sql`create index job_cards_stage_idx on job_cards (company_id, stage, status_id)`.execute(db);

  // ---- notifications ---------------------------------------------------------
  await sql`create table notifications (
    id bigint generated always as identity primary key,
    company_id integer not null references companies (id),
    type text not null check (type in ('deadline','delayed','low_stock')),
    title text not null,
    body text,
    entity_type text,
    entity_id integer,
    dedupe_key text not null,
    read_at timestamptz,
    created_at timestamptz not null default now(),
    unique (company_id, dedupe_key)
  )`.execute(db);
  await sql`create index notifications_company_created_idx
    on notifications (company_id, created_at desc)`.execute(db);
  await sql`create index notifications_company_unread_idx
    on notifications (company_id) where read_at is null`.execute(db);

  // ---- permission/audit objects under the Production module (id 4) ----------
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (541, 'Job Board', 'Live production board', 'JobBoard', 4, 1, 5, 10),
    (542, 'Delay Reasons', 'Job delay reasons', 'DelayReasons', 4, 1, 6, 10),
    (543, 'Job Delays', 'Job delay records', 'JobDelays', 4, 1, 7, 10),
    (544, 'Notifications', 'Alerts & notifications', 'Notifications', 4, 1, 8, 10)
    on conflict (id) do nothing`.execute(db);

  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9400 + o.id * 10 + row_number() over (order by oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id in (541, 542, 543, 544)
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id in (541, 542, 543, 544)`.execute(db);
  await sql`delete from objects where id in (541, 542, 543, 544)`.execute(db);
  await sql`drop table if exists notifications`.execute(db);
  await sql`drop index if exists job_cards_stage_idx`.execute(db);
  await sql`alter table job_cards drop column if exists stage`.execute(db);
}
