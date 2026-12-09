import { sql, type Kysely } from 'kysely';

// Accounting core: workflow statuses, period closing, idempotency,
// permission objects, and the ported PL/pgSQL business procedures
// (docs/spec/procedures.md — spTransAdd/spGjrnlAdd/spSpjnl* cores,
// simplified where the legacy procs contained bugs; see comments).
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---- statuses: 10 Draft(Entered), 20 Approved, 90 Posted, 70 Reversed, 40 Discarded
  await sql`insert into statuses (id, description) values (90, 'Posted')
    on conflict (id) do nothing`.execute(db);

  // audit operation for posting (operations.id 8 'Reverse' already exists)
  await sql`insert into operations (id, name, description, status_id) values
    (11, 'Post', 'Post approved documents to the ledger', 10)
    on conflict (id) do nothing`.execute(db);

  // ---- accounting periods (monthly close; absent row = open)
  await sql`create table accounting_periods (
    id integer generated always as identity primary key,
    company_id integer not null references companies (id),
    year integer not null,
    month integer not null check (month between 1 and 12),
    status text not null default 'open' check (status in ('open', 'closed')),
    closed_at timestamptz,
    closed_by integer,
    version integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (company_id, year, month)
  )`.execute(db);

  // ---- idempotency keys for POST endpoints (double-submit safety)
  await sql`create table idempotency_keys (
    id bigint generated always as identity primary key,
    company_id integer not null references companies (id),
    key text not null,
    entity_type text not null,
    entity_id integer not null,
    created_at timestamptz not null default now(),
    unique (company_id, key)
  )`.execute(db);
  await sql`create index idempotency_keys_entity_idx on idempotency_keys (entity_type, entity_id)`.execute(db);

  // ---- permission/audit objects under the Accounts module (id 1)
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (61, 'Vouchers', 'TRANS', 'Vouchers', 1, 1, 4, 10),
    (62, 'Journal Entries', 'GJRNL', 'JournalEntries', 1, 1, 5, 10),
    (63, 'Special Journals', 'SPJNL', 'SpecialJournals', 1, 1, 6, 10),
    (64, 'Ledger & Trial Balance', 'GLDGR/trial balance', 'Ledger', 1, 1, 7, 10),
    (65, 'Accounting Periods', 'Period closing', 'Periods', 1, 1, 8, 10)
    on conflict (id) do nothing`.execute(db);

  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9200 + o.id * 10 + row_number() over (order by oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id in (61, 62, 63, 64, 65)
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);

  // indexes for ledger/report queries
  await sql`create index if not exists journal_entries_co_idx on journal_entries (company_id, account_id, entry_date)`;
  await sql`create index if not exists vouchers_co_idx on vouchers (company_id, voucher_date)`;
  await sql`create index if not exists special_journals_co_idx on special_journals (company_id, entry_date)`;
  await sql`create index if not exists journal_entries_pair_idx on journal_entries (company_id, pair_number)`;
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop index if exists journal_entries_pair_idx`.execute(db);
  await sql`drop index if exists special_journals_co_idx`.execute(db);
  await sql`drop index if exists vouchers_co_idx`.execute(db);
  await sql`drop index if exists journal_entries_co_idx`.execute(db);
  await sql`delete from user_privileges where object_id in (61, 62, 63, 64, 65)`.execute(db);
  await sql`delete from objects where id in (61, 62, 63, 64, 65)`.execute(db);
  await sql`drop table if exists idempotency_keys`.execute(db);
  await sql`drop table if exists accounting_periods`.execute(db);
  await sql`delete from operations where id = 11`.execute(db);
  await sql`delete from statuses where id = 90`.execute(db);
}
