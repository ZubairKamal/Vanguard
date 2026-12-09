// PL/pgSQL ports of legacy security/auth/audit/lookup procedures.
// Conventions:
//  - Write/auth procs: OUT params + RETURNS record (p_retval last).
//  - Read procs: RETURNS TABLE with a trailing `retval` column (101 per row;
//    an empty result set means the legacy 2001 "not found").
import { sql, type Kysely } from 'kysely';

const FNS = [
  // ---------- auth ----------
  `create or replace function users_login(
    p_vcusidnt text, p_vcuspswd text, p_inamcode integer,
    out p_inuscode integer, out p_vcusname text, out p_vcamdesc text,
    out p_vcobiurl text, out p_retval integer
  ) returns record language plpgsql as $$
declare
  v_hash text := upper(encode(digest(p_vcuspswd, 'sha1'), 'hex'));
begin
  select u.id, u.name, c.name into p_inuscode, p_vcusname, p_vcamdesc
  from users u join companies c on c.id = u.company_id
  where u.username = p_vcusidnt and u.password_hash = v_hash and u.company_id = p_inamcode;
  if not found then
    p_retval := 1003; -- invalid user id or password
    return;
  end if;
  p_vcobiurl := null; -- legacy column was commented out
  update users set is_logged_in = true
  where username = p_vcusidnt and password_hash = v_hash and company_id = p_inamcode;
  p_retval := 101;
end $$`,

  `create or replace function authenticate_user(
    p_inuscode integer, p_inamcode integer, p_inobcode integer,
    p_inopcode text, out p_retval integer
  ) returns integer language plpgsql as $$
declare
  v_code text := case p_inopcode
    when '10' then 'VIEW' when '20' then 'ADD' when '30' then 'DELETE'
    when '40' then 'EDIT' when '50' then 'DISCARD' when '60' then 'REVERSE'
    else upper(p_inopcode) end;
begin
  -- legacy used CHARINDEX(needle||',', haystack): substring match on op string.
  -- operation_code is now a single named code per row (FK -> operation_codes).
  -- company_id filter added: legacy ignored p_inamcode here (security fix).
  perform 1 from user_privileges
  where user_id = p_inuscode and object_id = p_inobcode and company_id = p_inamcode
    and operation_code = v_code
  limit 1;
  if not found then
    p_retval := 1001; -- insufficient privileges
    return;
  end if;
  p_retval := 101;
end $$`,

  `create or replace function users_authenticate(
    p_inuscode integer, p_inamcode integer, p_inobcode integer,
    p_inopcode text, out p_retval integer
  ) returns integer language plpgsql as $$
declare
  v_code text := case p_inopcode
    when '10' then 'VIEW' when '20' then 'ADD' when '30' then 'DELETE'
    when '40' then 'EDIT' when '50' then 'DISCARD' when '60' then 'REVERSE'
    else upper(p_inopcode) end;
begin
  perform 1 from user_privileges
  where company_id = p_inamcode and user_id = p_inuscode and object_id = p_inobcode
    and operation_code = v_code
  limit 1;
  if not found then
    p_retval := 1001;
    return;
  end if;
  p_retval := 101;
end $$`,

  // ---------- audit ----------
  `create or replace function user_log_add(
    p_inuscode integer, p_inamcode integer, p_inobcode integer, p_inopcode integer,
    p_inulkeyv integer, p_vculdesc text, out p_retval integer
  ) returns integer language plpgsql as $$
begin
  insert into user_logs (user_id, company_id, object_id, operation_id, entity_key, description)
  values (p_inuscode, p_inamcode, p_inobcode, p_inopcode, p_inulkeyv, p_vculdesc);
  get diagnostics p_retval = row_count;
  if p_retval = 0 then
    p_retval := 2004; -- user log failure
    return;
  end if;
  p_retval := 101;
exception when others then
  p_retval := 2004;
end $$`,

  `create or replace function check_version_no(
    p_objtname text, p_inobcode integer, p_inobvrsn integer, out p_retval integer
  ) returns integer language plpgsql as $$
begin
  -- legacy only implemented ACCHD and TRANS; kept for parity.
  if p_objtname = 'ACCHD' then
    if exists (select 1 from accounts where id = p_inobcode and version = p_inobvrsn) then
      p_retval := 101;
    else
      p_retval := 2003;
    end if;
  elsif p_objtname = 'TRANS' then
    if exists (select 1 from vouchers where id = p_inobcode and version = p_inobvrsn) then
      p_retval := 101;
    else
      p_retval := 2003;
    end if;
  else
    p_retval := 2001; -- unknown object (legacy fell through with no retval)
  end if;
end $$`,

  // ---------- users CRUD ----------
  `create or replace function users_add(
    p_inuslogn integer, p_vcusidnt text, p_vcusname text, p_vcuspswd text,
    p_inamcode integer, p_inyscode integer, p_inusvrsn integer,
    out p_inuscode integer, out p_retval integer
  ) returns record language plpgsql as $$
declare
  v_desc text;
  v_log integer;
begin
  select coalesce(max(id), 0) + 10 into p_inuscode from users;
  insert into users (id, username, name, password_hash, user_type_id, company_id,
                     department_id, is_logged_in, default_object_id, status_id, version)
  values (p_inuscode, p_vcusidnt, p_vcusname,
          upper(encode(digest(p_vcuspswd, 'sha1'), 'hex')), 0, p_inamcode,
          0, false, 0, 10, 0);
  v_desc := 'The user ''' || p_vcusname || ''' has added record no. ''' || p_inuscode || ''' of ''Users.''';
  v_log := user_log_add(p_inuslogn, 10, 140, 2, p_inuscode, v_desc); -- operations.id 2 = Add
  if v_log = 2004 then
    raise exception 'user log failed' using errcode = 'VGR01';
  end if;
  p_retval := 101;
exception when sqlstate 'VGR01' then
  p_retval := 2004;
end $$`,

  `create or replace function users_delete(
    p_inuslogn integer, p_inuscode integer, p_inamcode integer, p_inusvrsn integer,
    out p_retval integer
  ) returns integer language plpgsql as $$
declare
  v_rows integer;
  v_version integer;
  v_name text;
  v_desc text;
  v_log integer;
begin
  delete from users where id = p_inuscode and version = p_inusvrsn;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select version into v_version from users where id = p_inuscode;
    if not found then
      p_retval := 2001; return;
    elsif p_inusvrsn is distinct from v_version then
      p_retval := 2003; return;
    end if;
  end if;
  select name into v_name from users where id = p_inuscode;
  v_desc := 'The user "' || v_name || '" has deleted record no. "' || p_inuscode || ' of "Users."';
  v_log := user_log_add(p_inuslogn, p_inamcode, 450, 4, p_inuscode, v_desc); -- operations.id 4 = Delete
  if v_log = 2004 then
    raise exception 'user log failed' using errcode = 'VGR01';
  end if;
  p_retval := 101;
exception when sqlstate 'VGR01' then
  p_retval := 2004;
end $$`,

  `create or replace function users_edit(
    p_inuslogn integer, p_inuscode integer, p_vcusidnt text, p_vcusname text,
    p_vcuspswd text, p_inamcode integer, p_inamlogn integer, p_inyscode integer,
    p_inusvrsn integer, out p_retval integer
  ) returns integer language plpgsql as $$
declare
  v_rows integer;
  v_version integer;
  v_oldhash text;
  v_name text;
  v_desc text;
  v_log integer;
begin
  select version, password_hash into v_version, v_oldhash from users where id = p_inuscode;
  update users set
    username = p_vcusidnt,
    name = p_vcusname,
    password_hash = case when p_vcuspswd is distinct from v_oldhash
                         then upper(encode(digest(p_vcuspswd, 'sha1'), 'hex'))
                         else password_hash end,
    company_id = p_inamcode,
    status_id = case when status_id = 30 then 20 else p_inyscode end,
    version = version + 1
  where id = p_inuscode and version = p_inusvrsn;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select version into v_version from users where id = p_inuscode;
    if not found then
      p_retval := 2001; return;
    elsif p_inusvrsn is distinct from v_version then
      p_retval := 2003; return;
    end if;
  end if;
  select name into v_name from users where id = p_inuscode;
  v_desc := 'The user "' || v_name || '" has modified record no. "' || p_inuscode || ' of "Users."';
  v_log := user_log_add(p_inuslogn, p_inamlogn, 450, 3, p_inuscode, v_desc); -- operations.id 3 = Edit
  if v_log = 2004 then
    raise exception 'user log failed' using errcode = 'VGR01';
  end if;
  p_retval := 101;
exception when sqlstate 'VGR01' then
  p_retval := 2004;
end $$`,

  `create or replace function users_edit_1(
    p_inuslogn integer, p_inuscode integer, p_vcusidnt text, p_vcusname text,
    p_vcuspswd text, p_inutcode integer, p_inamcode integer, p_indpcode integer,
    p_inobcode integer, p_inyscode integer, p_inusvrsn integer,
    out p_retval integer
  ) returns integer language plpgsql as $$
declare
  v_rows integer;
  v_version integer;
  v_oldtype integer;
  v_oldhash text;
  v_name text;
  v_desc text;
  v_log integer;
begin
  select version, user_type_id, password_hash into v_version, v_oldtype, v_oldhash
  from users where id = p_inuscode and company_id = p_inamcode;
  if not found then
    p_retval := 2001; return;
  end if;

  -- legacy deleted all USPRV rows when user type changed (superuser exempt)
  if p_inutcode is distinct from v_oldtype then
    delete from user_privileges
    where user_id = p_inuscode and company_id = p_inamcode
      and not (user_id = 10 and company_id = 10);
  end if;

  -- superuser (10/10) promoted to type 1 gets all ops on all objects
  -- (one user_privileges row per operation_code — normalized model)
  if p_inutcode = 1 and p_inuscode = 10 and p_inamcode = 10 then
    insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select coalesce((select max(id) from user_privileges), 0)
             + row_number() over (order by o.id, oc.code),
           p_inuscode, p_inamcode, o.id, oc.code
    from objects o cross join operation_codes oc
    where not exists (
      select 1 from user_privileges up where up.user_id = p_inuscode
        and up.company_id = p_inamcode and up.object_id = o.id
        and up.operation_code = oc.code
    );
  end if;

  update users set
    username = p_vcusidnt,
    name = p_vcusname,
    password_hash = case when p_vcuspswd is distinct from v_oldhash
                         then upper(encode(digest(p_vcuspswd, 'sha1'), 'hex'))
                         else password_hash end,
    user_type_id = p_inutcode,
    company_id = p_inamcode,
    department_id = p_indpcode,
    default_object_id = p_inobcode,
    status_id = case when status_id = 30 then 20
                     when p_inyscode = 30 then 30
                     else status_id end,
    version = version + 1
  where id = p_inuscode and company_id = p_inamcode and version = p_inusvrsn;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select version into v_version from users where id = p_inuscode and company_id = p_inamcode;
    if not found then
      p_retval := 2001; return;
    elsif p_inusvrsn is distinct from v_version then
      p_retval := 2003; return;
    end if;
  end if;
  select name into v_name from users where id = p_inuscode;
  v_desc := 'The user ''' || v_name || ''' has modified record no. ''' || p_inuscode || ''' of ''Users.''';
  v_log := user_log_add(p_inuslogn, 10, 140, 3, p_inuscode, v_desc); -- operations.id 3 = Edit
  if v_log = 2004 then
    raise exception 'user log failed' using errcode = 'VGR01';
  end if;
  p_retval := 101;
exception when sqlstate 'VGR01' then
  p_retval := 2004;
end $$`,

  // ---------- users reads ----------
  `create or replace function users_detail(
    p_inamcode integer, p_inuscode integer
  ) returns table (
    inuscode integer, vcusidnt text, vcusname text, vcdpdesc text,
    vcuspswd text, inutcode integer, vcutname text, inamcode integer,
    indpcode integer, btuslogn boolean, inobcode integer, vcobdesc text,
    inyscode integer, vcysdesc text, vcasobjt text, inusvrsn integer, retval integer
  ) language plpgsql as $$
begin
  if exists (select 1 from users where company_id = p_inamcode and id = p_inuscode) then
    return query
    select u.id, u.username, u.name, d.name, u.password_hash, u.user_type_id,
           t.name, u.company_id, u.department_id, u.is_logged_in, u.default_object_id,
           o.description, u.status_id, s.description,
           null::text as assigned_objects, -- legacy VCUSMODL XML column not ported
           u.version, 101
    from users u
    left join departments d on d.id = u.department_id and d.company_id = u.company_id
    left join user_types t on t.id = u.user_type_id
    left join statuses s on s.id = u.status_id
    left join objects o on o.id = u.default_object_id
    where u.company_id = p_inamcode and u.id = p_inuscode;
  else
    return query select 0, null::text, null::text, null::text, null::text,
                        0, null::text, 0, 0, null::boolean, 0, null::text,
                        0, null::text, null::text, 0, 101;
  end if;
end $$`,

  `create or replace function users_grid(p_inamcode integer)
  returns table (
    inuscode integer, vcusidnt text, vcusname text, vcuspswd text,
    inutcode integer, inamcode integer, vcamdesc text, indpcode integer,
    btuslogn boolean, inobcode integer, inyscode integer, vcysdesc text,
    inusvrsn integer, retval integer
  ) language plpgsql as $$
begin
  return query
  select u.id, u.username, u.name, u.password_hash, u.user_type_id, u.company_id,
         c.name, u.department_id, u.is_logged_in, u.default_object_id,
         u.status_id, s.description, u.version, 101
  from users u
  left join companies c on c.id = u.company_id
  left join statuses s on s.id = u.status_id
  where u.status_id not in (40, 50)
  order by u.id;
end $$`,

  `create or replace function users_grid_1(
    p_inamcode integer, p_search text
  ) returns table (
    inuscode integer, vcusidnt text, vcusname text, inutcode integer,
    vcutname text, vcdpdesc text, retval integer
  ) language plpgsql as $$
begin
  return query
  select u.id, u.username, u.name, u.user_type_id, t.name, d.name, 101
  from users u
  left join departments d on d.id = u.department_id and d.company_id = u.company_id
  left join user_types t on t.id = u.user_type_id
  where u.company_id = p_inamcode and u.status_id = 10
    and (u.username ilike '%' || p_search || '%'
         or d.name ilike '%' || p_search || '%')
  order by u.id;
end $$`,

  `create or replace function user_combo(p_inamcode integer)
  returns table (inuscode integer, vcusname text, retval integer) language plpgsql as $$
begin
  return query select id, name, 101 from users where company_id = p_inamcode order by id;
end $$`,

  `create or replace function user_log_detail(
    p_inamcode integer, p_inobcode integer, p_inulkeyv integer
  ) returns table (
    inulcode bigint, inuscode integer, inopcode integer, vcopdesc text,
    dtultime timestamptz, inulkeyv integer, vculdesc text, retval integer
  ) language plpgsql as $$
begin
  return query
  select l.id, l.user_id, l.operation_id, o.description, l.occurred_at,
         l.entity_key, l.description, 101
  from user_logs l join operations o on o.id = l.operation_id
  where l.company_id = p_inamcode and l.object_id = p_inobcode and l.entity_key = p_inulkeyv
  order by l.id desc;
end $$`,

  `create or replace function user_module_grid(p_inamcode integer)
  returns table (inumcode bigint, inuscode integer, inamcode integer, vcamdesc text, tiymcode smallint, retval integer)
  language plpgsql as $$
begin
  return query
  select m.id, m.user_id, m.company_id, c.name, m.module_id, 101
  from user_modules m left join companies c on c.id = m.company_id
  where m.company_id = p_inamcode;
end $$`,

  // ---------- user privileges ----------
  `create or replace function user_privilege_add(
    p_inuslogn integer, p_inuscode integer, p_inamcode integer, p_inobcode integer,
    p_vcopcode text, p_inupvrsn integer,
    out p_inupcode bigint, out p_retval integer
  ) returns record language plpgsql as $$
declare v_name text; v_desc text; v_log integer;
begin
  select coalesce(max(id), 0) + 1 into p_inupcode from user_privileges;
  insert into user_privileges (id, user_id, company_id, object_id, operation_code, version)
  values (p_inupcode, p_inuscode, p_inamcode, p_inobcode, p_vcopcode, 0);
  select name into v_name from users where id = p_inuscode;
  v_desc := 'The user "' || v_name || '" has added record no. "' || p_inupcode || ' of "User Privileges."';
  v_log := user_log_add(p_inuslogn, p_inamcode, 470, 2, p_inupcode::integer, v_desc); -- operations.id 2 = Add
  if v_log = 2004 then
    raise exception 'user log failed' using errcode = 'VGR01';
  end if;
  p_retval := 101;
exception when sqlstate 'VGR01' then
  p_retval := 2004;
end $$`,

  `create or replace function user_privilege_delete(
    p_inuscode integer, p_inupcode bigint, p_inupvrsn integer, out p_retval integer
  ) returns integer language plpgsql as $$
declare v_rows integer; v_version integer; v_name text; v_desc text; v_log integer;
begin
  delete from user_privileges where id = p_inupcode and version = p_inupvrsn;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select version into v_version from user_privileges where id = p_inupcode;
    if not found then
      p_retval := 2001; return;
    elsif p_inupvrsn is distinct from v_version then
      p_retval := 2003; return;
    end if;
  end if;
  select name into v_name from users where id = p_inuscode;
  v_desc := 'The user "' || v_name || '" has deleted record no. "' || p_inupcode || ' of "User Privileges."';
  v_log := user_log_add(p_inuscode, 10, 470, 4, p_inupcode::integer, v_desc); -- operations.id 4 = Delete
  if v_log = 2004 then
    raise exception 'user log failed' using errcode = 'VGR01';
  end if;
  p_retval := 101;
exception when sqlstate 'VGR01' then
  p_retval := 2004;
end $$`,

  `create or replace function user_privilege_detail(
    p_inamcode integer, p_inuscode integer
  ) returns table (
    inamcode integer, inuscode integer, inobcode integer, vcobdesc text,
    vcopcode text, vcopdesc text, retval integer
  ) language plpgsql as $$
begin
  -- legacy joined YOPRN on VCYNCODE which does not exist; mapped to operation_codes.code
  return query
  select up.company_id, up.user_id, up.object_id, o.description,
         up.operation_code, oc.description, 101
  from user_privileges up
  join objects o on o.id = up.object_id
  left join operation_codes oc on oc.code = up.operation_code
  where up.company_id = p_inamcode and up.user_id = p_inuscode
  order by o.description;
end $$`,

  `create or replace function user_privilege_grid(p_inuscode integer)
  returns table (
    inupcode bigint, inuscode integer, vcusname text, inamcode integer,
    vcamdesc text, inobcode integer, vcobdesc text, vcopcode text,
    vcopdesc text, inupvrsn integer, retval integer
  ) language plpgsql as $$
begin
  return query
  select up.id, up.user_id, u.name, up.company_id, c.name, up.object_id,
         o.description, up.operation_code, oc.description, up.version, 101
  from user_privileges up
  left join users u on u.id = up.user_id
  left join companies c on c.id = up.company_id
  left join objects o on o.id = up.object_id
  left join operation_codes oc on oc.code = up.operation_code
  where up.user_id = p_inuscode
  order by up.user_id, o.description;
end $$`,

  `create or replace function user_privilege_update_all(
    p_inamcode integer, p_inuscode integer, out p_retval integer
  ) returns integer language plpgsql as $$
declare v_count integer;
begin
  -- normalized model: one row per (object, operation_code); "all" = every code
  delete from user_privileges where company_id = p_inamcode and user_id = p_inuscode;
  insert into user_privileges (id, user_id, company_id, object_id, operation_code)
  select coalesce((select max(id) from user_privileges), 0)
           + row_number() over (order by o.id, oc.code),
         p_inuscode, p_inamcode, o.id, oc.code
  from objects o cross join operation_codes oc
  where o.module_id in (select module_id from user_modules
                        where user_id = p_inuscode and company_id = p_inamcode);
  get diagnostics v_count = row_count;
  if v_count = 0 then
    p_retval := 2001; return;
  end if;
  p_retval := 101;
end $$`,

  `create or replace function user_privilege_update_none(
    p_inamcode integer, p_inuscode integer, out p_retval integer
  ) returns integer language plpgsql as $$
declare v_count integer;
begin
  -- "none" = revoke every grant for this user+company
  delete from user_privileges where company_id = p_inamcode and user_id = p_inuscode;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    p_retval := 2001; return;
  end if;
  p_retval := 101;
end $$`,

  `create or replace function user_privilege_update_single(
    p_inamcode integer, p_inuscode integer, p_inobcode integer,
    p_vcopcode text, out p_retval integer
  ) returns integer language plpgsql as $$
declare v_count integer;
begin
  -- normalized model: replace the object's grants with the single given code
  -- (p_vcopcode is a named code from operation_codes; '0'/'NONE' revokes all)
  delete from user_privileges
  where company_id = p_inamcode and user_id = p_inuscode and object_id = p_inobcode;
  if upper(p_vcopcode) not in ('0', 'NONE', '') then
    insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    values (coalesce((select max(id) from user_privileges), 0) + 1,
            p_inuscode, p_inamcode, p_inobcode, upper(p_vcopcode));
  end if;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    p_retval := 2001; return;
  end if;
  p_retval := 101;
end $$`,

  // ---------- lookups ----------
  `create or replace function user_type_combo()
  returns table (inutcode integer, vcutname text, retval integer) language plpgsql as $$
begin
  return query select id, name, 101 from user_types order by id;
end $$`,

  `create or replace function companies_combo()
  returns table (inamcode integer, vcamdesc text, retval integer) language plpgsql as $$
begin
  return query select id, name, 101 from companies order by id;
end $$`,

  `create or replace function feature_list(p_tiymcode smallint, p_inamcode integer)
  returns table (
    tiyfcode integer, vcyfname text, vcobndes text, vcyfpnam text,
    tiymcode smallint, tiysort smallint, retval integer
  ) language plpgsql as $$
begin
  -- legacy actually read YOBJT (menu objects), not YFEAT
  return query
  select o.id, o.description, o.node_description, '', o.module_id, o.sort_order, 101
  from objects o
  where o.module_id = p_tiymcode and o.sort_order is not null
  order by o.sort_order;
end $$`,

  `create or replace function module_list(p_inuscode integer, p_inamcode integer)
  returns table (tiymcode smallint, vcymname text, tiymsort smallint, retval integer)
  language plpgsql as $$
begin
  return query
  select distinct m.id, m.name, m.sort_order, 101
  from user_privileges up
  join objects o on o.id = up.object_id
  join modules m on m.id = o.module_id
  where up.user_id = p_inuscode
  order by m.sort_order;
end $$`,

  `create or replace function object_combo()
  returns table (inobcode integer, vcobdesc text, retval integer) language plpgsql as $$
begin
  return query select id, description, 101 from objects where module_id is not null order by description;
end $$`,

  `create or replace function object_detail(p_inamcode integer, p_inuscode integer)
  returns table (
    inamcode integer, inuscode integer, inobcode integer, vcobdesc text,
    vcopcode text, vcopdesc text, retval integer
  ) language plpgsql as $$
begin
  return query
  select up.company_id, up.user_id, up.object_id, o.description,
         up.operation_code, oc.description, 101
  from user_privileges up
  join objects o on o.id = up.object_id
  left join operation_codes oc on oc.code = up.operation_code;
end $$`,

  `create or replace function operation_code_combo()
  returns table (vcopcode text, vcopdesc text, retval integer) language plpgsql as $$
begin
  return query select code, description, 101 from operation_codes;
end $$`,

  `create or replace function status_combo()
  returns table (inyscode integer, vcysdesc text, retval integer) language plpgsql as $$
begin
  return query select id, description, 101 from statuses where description is not null;
end $$`,

  `create or replace function status_spjnl_combo()
  returns table (inyscode integer, vcysdesc text, retval integer) language plpgsql as $$
begin
  return query select id, description, 101 from statuses where id in (10, 40, 50);
end $$`,

  `create or replace function status_reverse_spjnl_combo()
  returns table (inyscode integer, vcysdesc text, retval integer) language plpgsql as $$
begin
  return query select id, description, 101 from statuses where id in (10, 40, 50, 70);
end $$`,
];

const DROP = [
  'users_login', 'authenticate_user', 'users_authenticate', 'user_log_add',
  'check_version_no', 'users_add', 'users_delete', 'users_edit', 'users_edit_1',
  'users_detail', 'users_grid', 'users_grid_1', 'user_combo', 'user_log_detail',
  'user_module_grid', 'user_privilege_add', 'user_privilege_delete',
  'user_privilege_detail', 'user_privilege_grid', 'user_privilege_update_all',
  'user_privilege_update_none', 'user_privilege_update_single',
  'user_type_combo', 'companies_combo', 'feature_list', 'module_list',
  'object_combo', 'object_detail', 'operation_code_combo', 'status_combo',
  'status_spjnl_combo', 'status_reverse_spjnl_combo',
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const fn of FNS) {
    await sql.raw(fn).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const name of DROP) {
    await sql.raw(`drop function if exists ${name} cascade`).execute(db);
  }
}
