// PL/pgSQL ports of legacy Combo/Filter lookup procedures (read-only).
// Convention: RETURNS TABLE (...cols..., retval integer); empty set == legacy 2001.
import { sql, type Kysely } from 'kysely';

const FNS = [
  // literal TRUE/FALSE attendance-type combo (legacy spEmslbCombo)
  `create or replace function attendance_type_flag_combo()
  returns table (inatcode integer, vcattype text, retval integer) language sql as $$
    select * from (values (1,'TRUE',101),(0,'FALSE',101)) v(inatcode,vcattype,retval)
    order by 1
  $$`,
  // literal attendance combo (legacy spAttndCombo)
  `create or replace function attendance_combo()
  returns table (inatcode integer, vcattype text, retval integer) language sql as $$
    select * from (values (1,'REGULAR',101),(3,'NIGHT SHIFT',101),(4,'OFF DAY OT',101)) v(inatcode,vcattype,retval)
  $$`,
  `create or replace function process_board_combo()
  returns table (inpccode integer, vcpcdesc text, retval integer) language sql as $$
    select id, description || ' (' || id || ')', 101 from process_boards order by description
  $$`,
  `create or replace function machine_combo()
  returns table (inmccode integer, vcmcname text, retval integer) language sql as $$
    select id, acronym || ' (' || id || ')', 101 from machines order by acronym
  $$`,
  `create or replace function invoice_job_combo()
  returns table (iniccode integer, vcicnmbr text, retval integer) language sql as $$
    select id, number || ' (' || id || ')', 101 from invoices order by number
  $$`,
  `create or replace function employee_type_combo()
  returns table (inetcode integer, vcetname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from employee_types
  $$`,
  `create or replace function customer_combo()
  returns table (incscode integer, vccsname text, retval integer) language sql as $$
    select id, name, 101 from customers order by name
  $$`,
  `create or replace function sales_order_combo()
  returns table (inpocode integer, vcponmbr text, retval integer) language sql as $$
    select po.id, po.number || ' (' || coalesce(c.name,'') || ')', 101
    from sales_orders po left join customers c on c.id = po.customer_id
  $$`,
  `create or replace function employee_combo()
  returns table (inemcode integer, vcemname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from employees where status_id = 10 order by name
  $$`,
  // legacy WHERE precedence kept: (company AND type 0-4) OR type 0
  `create or replace function voucher_type_combo(p_inamcode integer)
  returns table (invtcode integer, vcvtdesc text, retval integer) language sql as $$
    select id, description, 101 from voucher_types
    where company_id = p_inamcode and id between 0 and 4 or id = 0
  $$`,
  `create or replace function department_combo(p_inamcode integer)
  returns table (indpcode integer, vcdpdesc text, retval integer) language sql as $$
    select id, name, 101 from departments
    where company_id = p_inamcode and status_id <> 40 order by name
  $$`,
  `create or replace function invoice_combo(p_inamcode integer)
  returns table (iniccode integer, vcicnmbr text, retval integer) language sql as $$
    select i.id, i.number || ' (' || coalesce(c.name,'') || ')', 101
    from invoices i left join customers c on c.id = i.customer_id
    where i.company_id = p_inamcode and i.status_id = 10
    order by i.invoice_date desc
  $$`,
  `create or replace function quotation_combo(p_inamcode integer)
  returns table (inqtcode integer, vcqtnmbr text, retval integer) language sql as $$
    select q.id, q.customer_reference || ' (' || coalesce(c.name,'') || ')', 101
    from quotations q left join customers c on c.id = q.customer_id
    where q.company_id = p_inamcode and q.status_id = 10
    order by q.customer_reference_date desc
  $$`,
  `create or replace function supply_combo()
  returns table (grp integer, inspcode integer, vcspdesc text, retval integer) language sql as $$
    select * from (
      select 1 as grp, id as inspcode, description as vcspdesc, 101 as retval from supplies where id = 0
      union
      select 2, id, description || ' (' || quantity || ')', 101 from supplies
    ) s order by 1, 3
  $$`,
  `create or replace function item_combo()
  returns table (initcode integer, vcitname text, retval integer) language sql as $$
    select id,
           case when length(type) > 20 then left(type,20) || '...' else type end, 101
    from items order by type
  $$`,
  // account combos: legacy INACCODE/VCACNAME -> id/name with ' : id' suffix label
  `create or replace function account_combo()
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = 10 and id between 0 and 21
  $$`,
  `create or replace function account_gjrn_combo(p_inamcode integer)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = p_inamcode and status_id <> 40 order by name
  $$`,
  `create or replace function account_trans_combo(p_inamcode integer)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = p_inamcode and id > 101 and status_id <> 40
  $$`,
  `create or replace function account_dr_gjrn_combo(p_inamcode integer)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = p_inamcode and id > 99 and id <> 556 and status_id <> 40
  $$`,
  // legacy spAcchdCrGjrnlCombo was identical to the DR variant
  `create or replace function account_cr_gjrn_combo(p_inamcode integer)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = p_inamcode and id > 99 and id <> 556 and status_id <> 40
  $$`,
  `create or replace function account_rec_combo(p_inamcode integer)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = p_inamcode and status_id <> 40
      and (id in (100,101,115) or id between 400 and 499)
    order by name
  $$`,
  `create or replace function account_spjnl_combo(p_inamcode integer)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || ' : ' || id, 101 from accounts
    where company_id = p_inamcode
      and ((id between 102 and 199) or (id between 500 and 599 and id <> 556))
      and status_id <> 40
    order by name
  $$`,
  `create or replace function vendor_combo()
  returns table (invncode integer, vcvnname text, retval integer) language sql as $$
    select id, name, 101 from vendors order by name
  $$`,
  `create or replace function cost_center_combo(p_inamcode integer)
  returns table (incccode integer, vcccdsc text, retval integer) language sql as $$
    select id,
      case when id = 0 then name
           else name || '   (Bank: ' || to_char(bank_balance,'FM999,999,999,990')
                || '; Cash: ' || to_char(cash_balance,'FM999,999,999,990') || ')' end,
      101
    from cost_centers where company_id = p_inamcode
  $$`,
  `create or replace function title_filter(p_filter text)
  returns table (intltcode integer, vctldesc text, retval integer) language sql as $$
    select id, description, 101 from titles
    where description ilike '%' || p_filter || '%' order by description
  $$`,
  `create or replace function department_filter(p_filter text)
  returns table (indpcode integer, vcdpdesc text, retval integer) language sql as $$
    select id, name || '~' || id, 101 from departments
    where name ilike '%' || p_filter || '%'
  $$`,
  `create or replace function account_filter(p_filter text)
  returns table (inaccode integer, vcacname text, retval integer) language sql as $$
    select id, name || '~' || id, 101 from accounts
    where name ilike '%' || p_filter || '%'
  $$`,
  `create or replace function delivery_challan_combo(p_inamcode integer)
  returns table (indccode integer, vdcnmbr text, retval integer) language sql as $$
    select d.id, d.number || ' (' || coalesce(c.name,'') || ')', 101
    from delivery_challans d left join customers c on c.id = d.customer_id
    where d.company_id = p_inamcode and d.status_id = 10
    order by d.challan_date desc
  $$`,
  `create or replace function voucher_type_spjnl_combo(p_inamcode integer)
  returns table (invtcode integer, vcvtdesc text, retval integer) language sql as $$
    select id, description, 101 from voucher_types
    where company_id = p_inamcode and id in (11,12)
  $$`,
  `create or replace function voucher_type_invty_combo()
  returns table (invtcode integer, vcvtdesc text, retval integer) language sql as $$
    select id, case id when 11 then 'RECEIVED' when 12 then 'ISSUED' end, 101
    from voucher_types where company_id = 10 and id in (11,12)
  $$`,
];

const DROP = [
  'attendance_type_flag_combo', 'attendance_combo', 'process_board_combo',
  'machine_combo', 'invoice_job_combo', 'employee_type_combo', 'customer_combo',
  'sales_order_combo', 'employee_combo', 'voucher_type_combo', 'department_combo',
  'invoice_combo', 'quotation_combo', 'supply_combo', 'item_combo',
  'account_combo', 'account_gjrn_combo', 'account_trans_combo',
  'account_dr_gjrn_combo', 'account_cr_gjrn_combo', 'account_rec_combo',
  'account_spjnl_combo', 'vendor_combo', 'cost_center_combo', 'title_filter',
  'department_filter', 'account_filter', 'delivery_challan_combo',
  'voucher_type_spjnl_combo', 'voucher_type_invty_combo',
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
