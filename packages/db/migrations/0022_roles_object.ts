import { sql, type Kysely } from 'kysely';

// The Roles menu object (id 600 was already taken by Companies, so the 0018
// insert was skipped). Insert it at a free id and grant admin privileges.
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id)
    values (602, 'Roles', 'Role management & permission matrix', 'Roles', 6, 1, 20, 10)
    on conflict (id) do nothing`.execute(db);
  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9620 + row_number() over (order by oc.code), 10, 1, 602, oc.code
    from operation_codes oc
    where not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = 602 and up.operation_code = oc.code)`.execute(db);
  // Administrator system role gets the new object too
  await sql`insert into role_permissions (role_id, object_id, can_view, can_add, can_edit, can_delete)
    select r.id, 602, true, true, true, true
    from roles r
    where r.slug = 'administrator' and r.is_system
    on conflict (role_id, object_id) do nothing`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id = 602`.execute(db);
  await sql`delete from role_permissions where object_id = 602`.execute(db);
  await sql`delete from objects where id = 602`.execute(db);
}
