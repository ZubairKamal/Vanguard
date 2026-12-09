import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // Permission objects gating report access, one per report group/module.
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (67, 'Financial Reports', 'RPTBAL/RPTINC etc.', 'FinancialReports', 1, 1, 9, 10),
    (68, 'Voucher Reports', 'Voucher & sub-ledger reports', 'VoucherReports', 1, 1, 10, 10),
    (135, 'Sales Reports', 'Document prints & sales reports', 'SalesReports', 2, 1, 9, 10),
    (545, 'Production Reports', 'Impression reports', 'ProductionReports', 4, 1, 9, 10),
    (582, 'HR Reports', 'Attendance reports', 'HRReports', 5, 1, 9, 10)
    on conflict (id) do nothing`.execute(db);
  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select (select coalesce(max(id), 0) from user_privileges)
             + row_number() over (order by o.id, oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id in (67, 68, 135, 545, 582)
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id in (67, 68, 135, 545, 582)`.execute(db);
  await sql`delete from objects where id in (67, 68, 135, 545, 582)`.execute(db);
}
