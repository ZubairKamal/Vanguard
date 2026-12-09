import { sql, type Kysely } from 'kysely';

// Master-data modules for the CRUD template (docs/module-template.md):
//  - Masters module (id 8): Customers + Vendors objects
//  - Account Heads object under the existing Accounts module (id 1)
//  - grants for the seeded admin user (10/1) on all new objects
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`insert into modules (id, name, sort_order) values (8, 'Masters', 8)
    on conflict (id) do nothing`.execute(db);

  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (60, 'Account Heads', 'ACCHD', 'AccountHeads', 1, 1, 3, 10),
    (80, 'Customers', 'CUSTM', 'Customers', 8, 1, 1, 10),
    (90, 'Vendors', 'VENDR', 'Vendors', 8, 1, 2, 10)
    on conflict (id) do nothing`.execute(db);

  // Grant the seeded admin (user 10, company 1) every operation on the new objects
  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9100 + o.id * 10 + row_number() over (order by oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id in (60, 80, 90)
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id in (60, 80, 90)`.execute(db);
  await sql`delete from objects where id in (60, 80, 90)`.execute(db);
  await sql`delete from modules where id = 8`.execute(db);
}
