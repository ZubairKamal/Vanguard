// Ported accounting procedures (docs/spec/procedures.md).
// Sources: spTransAdd/spTransEdit (voucher create + reversal),
// spGjrnlAdd (balanced journal legs), spSpjnlAdd/Pay/Rec cores,
// report procs (trial balance / ledger queries).
// Deliberate deviations from legacy (bugs/flaws we do not repeat):
//  - all writes are single-transaction functions; no COMMIT inside procs
//  - ids via max(id)+1 under a transaction-scoped advisory lock
//  - period-closed and debit=credit enforced in the DB
//  - contra/control accounts resolved by name with seeded-id fallback
//    (legacy hardcoded 100/101/401/115/etc.)
// Status codes: 10 Draft, 20 Approved, 90 Posted, 70 Reversed, 40 Discarded.
// journal_entries.voucher_type_id doubles as leg direction
// (11 = debit, 12 = credit) exactly as legacy GJRNL INVTCODE did.
import { sql, type Kysely } from 'kysely';

const FNS = [
  // Reject writes into a closed accounting period.
  `create or replace function assert_period_open(p_company integer, p_date timestamptz)
  returns void language plpgsql as $$
  declare v_status text;
  begin
    select status into v_status from accounting_periods
     where company_id = p_company
       and year = extract(year from p_date)::int
       and month = extract(month from p_date)::int;
    if v_status = 'closed' then
      raise exception 'period_closed' using errcode = 'VGR04';
    end if;
  end $$`,

  // Balance enforcement: every pair_number must net to zero at commit.
  `create or replace function check_journal_pair_balance() returns trigger
  language plpgsql as $$
  declare v_company integer; v_pair text; v_diff numeric;
  begin
    if TG_OP = 'DELETE' then
      v_company := OLD.company_id; v_pair := OLD.pair_number;
    else
      v_company := NEW.company_id; v_pair := NEW.pair_number;
    end if;
    if v_pair is null then return null; end if;
    select coalesce(sum(case when voucher_type_id = 11 then amount
                             when voucher_type_id = 12 then -amount else 0 end), 0)
      into v_diff
      from journal_entries
     where company_id = v_company and pair_number = v_pair;
    if v_diff <> 0 then
      raise exception 'unbalanced_journal_pair % diff %', v_pair, v_diff using errcode = 'VGR02';
    end if;
    return null;
  end $$`,

  // Resolve a ledger control account by name, falling back to the seeded id.
  `create or replace function resolve_account(p_company integer, p_name text, p_fallback integer)
  returns integer language plpgsql stable as $$
  declare v_id integer;
  begin
    select id into v_id from accounts
     where company_id = p_company and name = p_name order by id limit 1;
    return coalesce(v_id, p_fallback);
  end $$`,

  // spGjrnlAdd core: insert a balanced set of journal legs.
  // p_legs jsonb: [{account_id, amount, direction:'debit'|'credit',
  //                 department_id?, vendor_id?, employee_type_id?}]
  // Posted legs (status 90) also update account_balances in the same call.
  `create or replace function journal_document_create(
    p_company_id integer, p_entry_date timestamptz, p_title text, p_description text,
    p_month text, p_legs jsonb, p_status_id integer,
    p_reference_type text, p_reference_id integer
  ) returns setof journal_entries language plpgsql as $$
  declare
    v_leg jsonb; v_id integer; v_first_id integer; v_pair text;
    v_dr numeric := 0; v_cr numeric := 0; v_count integer := 0;
    v_acct integer; v_amt numeric; v_dir text;
    v_posted journal_entries%rowtype;
  begin
    perform assert_period_open(p_company_id, p_entry_date);
    perform pg_advisory_xact_lock(hashtext('journal_entries_id'));
    select coalesce(max(id), 0) into v_id from journal_entries;
    v_first_id := v_id + 1;

    for v_leg in select * from jsonb_array_elements(p_legs) loop
      v_acct := (v_leg->>'account_id')::integer;
      v_amt := (v_leg->>'amount')::numeric;
      v_dir := v_leg->>'direction';
      if v_amt is null or v_amt <= 0 then
        raise exception 'invalid_amount' using errcode = 'VGR02';
      end if;
      if not exists (select 1 from accounts a where a.id = v_acct and a.company_id = p_company_id) then
        raise exception 'account_not_found:%', v_acct using errcode = 'VGR03';
      end if;
      if v_dir = 'debit' then v_dr := v_dr + v_amt;
      elsif v_dir = 'credit' then v_cr := v_cr + v_amt;
      else raise exception 'invalid_direction' using errcode = 'VGR02';
      end if;
      v_count := v_count + 1;
    end loop;
    if v_count < 2 or v_dr <> v_cr then
      raise exception 'unbalanced_journal' using errcode = 'VGR02';
    end if;

    v_pair := 'GJ-' || v_first_id;
    for v_leg in select * from jsonb_array_elements(p_legs) loop
      v_id := v_id + 1;
      insert into journal_entries (
        id, voucher_type_id, pair_number, entry_date, account_id, department_id,
        title, description, amount, month, company_id, vendor_id, employee_type_id,
        reference_type, reference_id, status_id
      ) values (
        v_id,
        case when v_leg->>'direction' = 'debit' then 11 else 12 end,
        v_pair, p_entry_date, (v_leg->>'account_id')::integer,
        nullif(v_leg->>'department_id', '')::integer, p_title, p_description,
        (v_leg->>'amount')::numeric, p_month, p_company_id,
        nullif(v_leg->>'vendor_id', '')::integer,
        nullif(v_leg->>'employee_type_id', '')::integer,
        p_reference_type, p_reference_id, p_status_id
      );
    end loop;

    if p_status_id = 90 then
      for v_posted in select je.* from journal_entries je
                      where je.company_id = p_company_id and je.pair_number = v_pair loop
        perform apply_leg_to_balance(v_posted);
      end loop;
    end if;
    return query
      select * from journal_entries
       where company_id = p_company_id and pair_number = v_pair order by id;
  end $$`,

  // Apply one posted leg to account_balances (signed: debit +, credit -).
  `create or replace function apply_leg_to_balance(p_leg journal_entries)
  returns void language plpgsql as $$
  declare v_delta numeric;
  begin
    v_delta := case when p_leg.voucher_type_id = 11 then p_leg.amount else -p_leg.amount end;
    insert into account_balances (account_id, is_debit_balance, balance, company_id)
    values (p_leg.account_id, v_delta >= 0, v_delta, p_leg.company_id)
    on conflict (account_id) do update
      set balance = account_balances.balance + v_delta,
          is_debit_balance = (account_balances.balance + v_delta) >= 0,
          company_id = excluded.company_id,
          version = account_balances.version + 1,
          updated_at = now();
  end $$`,

  // ---------- vouchers (TRANS) ----------
  `create or replace function voucher_create_draft(
    p_company_id integer, p_voucher_type_id integer, p_voucher_date timestamptz,
    p_account_id integer, p_department_id integer, p_cost_center_id integer,
    p_title text, p_description text, p_amount numeric,
    p_invoice_number text, p_cheque_number text, p_month text
  ) returns vouchers language plpgsql as $$
  declare v_row vouchers%rowtype; v_id integer; v_num text; v_vt voucher_types%rowtype;
  begin
    perform assert_period_open(p_company_id, p_voucher_date);
    if p_amount is null or p_amount <= 0 then
      raise exception 'invalid_amount' using errcode = 'VGR02';
    end if;
    if not exists (select 1 from accounts a where a.id = p_account_id and a.company_id = p_company_id) then
      raise exception 'account_not_found:%', p_account_id using errcode = 'VGR03';
    end if;
    perform pg_advisory_xact_lock(hashtext('vouchers_id'));
    select coalesce(max(id), 0) + 1 into v_id from vouchers;

    select * into v_vt from voucher_types
     where company_id = p_company_id and id = p_voucher_type_id;
    if v_vt.id is null then
      raise exception 'voucher_type_not_found:%', p_voucher_type_id using errcode = 'VGR03';
    end if;
    update voucher_types set number_counter = number_counter + 1, updated_at = now()
     where company_id = p_company_id and id = p_voucher_type_id
     returning * into v_vt;
    v_num := coalesce(nullif(v_vt.acronym, ''), 'V') || '-' || lpad(v_vt.number_counter::text, 4, '0');

    insert into vouchers (id, voucher_type_id, number, voucher_date, account_id,
      department_id, title, description, amount, cost_center_id, invoice_number,
      cheque_number, month, company_id, status_id)
    values (v_id, p_voucher_type_id, v_num, p_voucher_date, p_account_id,
      p_department_id, p_title, p_description, p_amount, p_cost_center_id,
      p_invoice_number, p_cheque_number, p_month, p_company_id, 10)
    returning * into v_row;
    return v_row;
  end $$`,

  `create or replace function voucher_transition(p_id integer, p_from integer, p_to integer)
  returns vouchers language plpgsql as $$
  declare v_row vouchers%rowtype;
  begin
    update vouchers set status_id = p_to, version = version + 1, updated_at = now()
     where id = p_id and status_id = p_from
     returning * into v_row;
    if v_row.id is null then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    return v_row;
  end $$`,

  // Post: book the balanced journal legs + move cost-center funds.
  // Types 1/2 = cash, 3/4 = bank. Payments (1,3) reduce the fund, receipts add.
  `create or replace function voucher_post(p_id integer) returns vouchers
  language plpgsql as $$
  declare
    v vouchers%rowtype; v_cash integer; v_bank integer;
    v_dr_acct integer; v_cr_acct integer; v_legs jsonb;
  begin
    select * into v from vouchers where id = p_id for update;
    if v.id is null or v.status_id <> 20 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    perform assert_period_open(v.company_id, v.voucher_date);

    v_cash := resolve_account(v.company_id, 'Cash in Hand', 100);
    v_bank := resolve_account(v.company_id, 'Bank - Main', 110);
    if v.voucher_type_id in (1, 2) then
      if v.voucher_type_id = 1 then v_dr_acct := v.account_id; v_cr_acct := v_cash;
      else v_dr_acct := v_cash; v_cr_acct := v.account_id; end if;
    else
      if v.voucher_type_id = 3 then v_dr_acct := v.account_id; v_cr_acct := v_bank;
      else v_dr_acct := v_bank; v_cr_acct := v.account_id; end if;
    end if;

    select jsonb_agg(jsonb_build_object(
      'account_id', a, 'amount', v.amount, 'direction', d,
      'department_id', v.department_id))
      into v_legs
      from (values (v_dr_acct, 'debit'), (v_cr_acct, 'credit')) as t(a, d);

    perform journal_document_create(v.company_id, v.voucher_date, v.title, v.description,
      v.month, v_legs, 90, 'voucher', v.id);

    if v.cost_center_id is not null then
      if v.voucher_type_id in (1, 2) then
        update cost_centers set cash_balance = cash_balance +
          case when v.voucher_type_id = 1 then -v.amount else v.amount end,
          version = version + 1, updated_at = now()
         where id = v.cost_center_id and company_id = v.company_id;
      else
        update cost_centers set bank_balance = bank_balance +
          case when v.voucher_type_id = 3 then -v.amount else v.amount end,
          version = version + 1, updated_at = now()
         where id = v.cost_center_id and company_id = v.company_id;
      end if;
    end if;

    return voucher_transition(v.id, 20, 90);
  end $$`,

  // Reversal: mirror voucher + swapped legs, original -> Reversed.
  `create or replace function voucher_reverse(p_id integer) returns vouchers
  language plpgsql as $$
  declare
    v vouchers%rowtype; v_new vouchers%rowtype; v_new_id integer;
    v_legs jsonb;
  begin
    select * into v from vouchers where id = p_id for update;
    if v.id is null or v.status_id <> 90 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;

    perform pg_advisory_xact_lock(hashtext('vouchers_id'));
    select coalesce(max(id), 0) + 1 into v_new_id from vouchers;
    insert into vouchers (id, voucher_type_id, number, voucher_date, account_id,
      department_id, title, description, amount, cost_center_id, invoice_number,
      cheque_number, month, company_id, status_id)
    values (v_new_id, v.voucher_type_id, 'REV-' || v.number, v.voucher_date,
      v.account_id, v.department_id, 'Reversal: ' || coalesce(v.title, ''),
      v.description, v.amount, v.cost_center_id, v.invoice_number,
      v.cheque_number, v.month, v.company_id, 90)
    returning * into v_new;

    select jsonb_agg(jsonb_build_object(
      'account_id', je.account_id, 'amount', je.amount,
      'direction', case when je.voucher_type_id = 11 then 'credit' else 'debit' end,
      'department_id', je.department_id))
      into v_legs
      from journal_entries je
     where je.company_id = v.company_id and je.reference_type = 'voucher' and je.reference_id = v.id;

    if v_legs is not null then
      perform journal_document_create(v.company_id, v.voucher_date, v_new.title, v_new.description,
        v.month, v_legs, 90, 'voucher_reversal', v.id);
    end if;

    if v.cost_center_id is not null then
      if v.voucher_type_id in (1, 2) then
        update cost_centers set cash_balance = cash_balance +
          case when v.voucher_type_id = 1 then v.amount else -v.amount end,
          version = version + 1, updated_at = now()
         where id = v.cost_center_id and company_id = v.company_id;
      else
        update cost_centers set bank_balance = bank_balance +
          case when v.voucher_type_id = 3 then v.amount else -v.amount end,
          version = version + 1, updated_at = now()
         where id = v.cost_center_id and company_id = v.company_id;
      end if;
    end if;

    perform voucher_transition(v.id, 90, 70);
    return v_new;
  end $$`,

  // ---------- general journal (GJRNL) ----------
  `create or replace function journal_approve(p_id integer) returns setof journal_entries
  language plpgsql as $$
  declare v_company integer; v_pair text;
  begin
    select company_id, pair_number into v_company, v_pair
      from journal_entries where id = p_id;
    if v_company is null then raise exception 'not_found' using errcode = 'VGR03'; end if;
    if not exists (select 1 from journal_entries
                    where company_id = v_company and pair_number = v_pair and status_id = 10) then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    return query
      update journal_entries set status_id = 20, version = version + 1, updated_at = now()
       where company_id = v_company and pair_number = v_pair and status_id = 10
       returning *;
  end $$`,

  `create or replace function journal_post(p_id integer) returns setof journal_entries
  language plpgsql as $$
  declare v_company integer; v_pair text; v_leg journal_entries%rowtype;
  begin
    select company_id, pair_number into v_company, v_pair
      from journal_entries where id = p_id;
    if v_company is null then raise exception 'not_found' using errcode = 'VGR03'; end if;
    if exists (select 1 from journal_entries
                where company_id = v_company and pair_number = v_pair and status_id <> 20) then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    return query
      update journal_entries set status_id = 90, version = version + 1, updated_at = now()
       where company_id = v_company and pair_number = v_pair and status_id = 20
       returning *;
    for v_leg in select * from journal_entries
                  where company_id = v_company and pair_number = v_pair and status_id = 90 loop
      perform apply_leg_to_balance(v_leg);
    end loop;
  end $$`,

  `create or replace function journal_reverse(p_id integer) returns setof journal_entries
  language plpgsql as $$
  declare v_company integer; v_pair text; v_first integer; v_legs jsonb;
  begin
    select company_id, pair_number into v_company, v_pair
      from journal_entries where id = p_id;
    if v_company is null then raise exception 'not_found' using errcode = 'VGR03'; end if;
    if exists (select 1 from journal_entries
                where company_id = v_company and pair_number = v_pair and status_id <> 90) then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    select min(id) into v_first from journal_entries
     where company_id = v_company and pair_number = v_pair;
    select jsonb_agg(jsonb_build_object(
      'account_id', je.account_id, 'amount', je.amount,
      'direction', case when je.voucher_type_id = 11 then 'credit' else 'debit' end,
      'department_id', je.department_id, 'vendor_id', je.vendor_id,
      'employee_type_id', je.employee_type_id))
      into v_legs
      from journal_entries je
     where je.company_id = v_company and je.pair_number = v_pair;
    return query select * from journal_document_create(v_company, now(),
      'Reversal of ' || v_pair, 'Reversal journal', null, v_legs, 90,
      'journal_reversal', v_first);
    update journal_entries set status_id = 70, version = version + 1, updated_at = now()
     where company_id = v_company and pair_number = v_pair;
  end $$`,

  // ---------- special journals (SPJNL) ----------
  `create or replace function special_journal_create_draft(
    p_company_id integer, p_voucher_type_id integer, p_vendor_id integer,
    p_amount numeric, p_entry_date timestamptz, p_due_date timestamptz,
    p_invoice_number text, p_department_id integer, p_account_id integer,
    p_cost_center_id integer, p_description text, p_job_card_id integer
  ) returns special_journals language plpgsql as $$
  declare v_row special_journals%rowtype; v_id integer;
  begin
    perform assert_period_open(p_company_id, p_entry_date);
    if p_voucher_type_id not in (11, 12) then
      raise exception 'invalid_voucher_type' using errcode = 'VGR02';
    end if;
    if p_amount is null or p_amount <= 0 then
      raise exception 'invalid_amount' using errcode = 'VGR02';
    end if;
    if not exists (select 1 from accounts a where a.id = p_account_id and a.company_id = p_company_id) then
      raise exception 'account_not_found:%', p_account_id using errcode = 'VGR03';
    end if;
    if p_vendor_id is not null and not exists (
      select 1 from vendors v where v.id = p_vendor_id and v.company_id = p_company_id) then
      raise exception 'vendor_not_found:%', p_vendor_id using errcode = 'VGR03';
    end if;
    perform pg_advisory_xact_lock(hashtext('special_journals_id'));
    select coalesce(max(id), 0) + 1 into v_id from special_journals;
    insert into special_journals (id, entry_date, vendor_id, amount, due_date,
      invoice_number, department_id, account_id, description, voucher_type_id,
      cost_center_id, company_id, job_card_id, status_id)
    values (v_id, p_entry_date, p_vendor_id, p_amount, p_due_date,
      p_invoice_number, p_department_id, p_account_id, p_description, p_voucher_type_id,
      p_cost_center_id, p_company_id, p_job_card_id, 10)
    returning * into v_row;
    return v_row;
  end $$`,

  `create or replace function special_journal_transition(p_id integer, p_from integer, p_to integer)
  returns special_journals language plpgsql as $$
  declare v_row special_journals%rowtype;
  begin
    update special_journals set status_id = p_to, version = version + 1, updated_at = now()
     where id = p_id and status_id = p_from
     returning * into v_row;
    if v_row.id is null then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    return v_row;
  end $$`,

  // Post: book the sub-ledger leg against the AP/AR control account.
  // Payable (11): DR expense account / CR Accounts Payable.
  // Receivable (12): DR Accounts Receivable / CR income account.
  `create or replace function special_journal_post(p_id integer) returns special_journals
  language plpgsql as $$
  declare
    v special_journals%rowtype; v_ap integer; v_ar integer;
    v_dr_acct integer; v_cr_acct integer; v_legs jsonb;
  begin
    select * into v from special_journals where id = p_id for update;
    if v.id is null or v.status_id <> 20 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    perform assert_period_open(v.company_id, v.entry_date);

    v_ap := resolve_account(v.company_id, 'Accounts Payable', 200);
    v_ar := resolve_account(v.company_id, 'Accounts Receivable', 120);
    if v.voucher_type_id = 11 then v_dr_acct := v.account_id; v_cr_acct := v_ap;
    else v_dr_acct := v_ar; v_cr_acct := v.account_id; end if;

    select jsonb_agg(jsonb_build_object(
      'account_id', a, 'amount', v.amount, 'direction', d,
      'department_id', v.department_id, 'vendor_id', v.vendor_id))
      into v_legs
      from (values (v_dr_acct, 'debit'), (v_cr_acct, 'credit')) as t(a, d);

    perform journal_document_create(v.company_id, v.entry_date, v.description,
      'Special journal ' || v.id, null, v_legs, 90, 'special_journal', v.id);
    return special_journal_transition(v.id, 20, 90);
  end $$`,

  `create or replace function special_journal_reverse(p_id integer) returns special_journals
  language plpgsql as $$
  declare v special_journals%rowtype; v_legs jsonb;
  begin
    select * into v from special_journals where id = p_id for update;
    if v.id is null or v.status_id <> 90 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    select jsonb_agg(jsonb_build_object(
      'account_id', je.account_id, 'amount', je.amount,
      'direction', case when je.voucher_type_id = 11 then 'credit' else 'debit' end,
      'department_id', je.department_id, 'vendor_id', je.vendor_id))
      into v_legs
      from journal_entries je
     where je.company_id = v.company_id and je.reference_type = 'special_journal' and je.reference_id = v.id;
    if v_legs is not null then
      perform journal_document_create(v.company_id, now(), 'Reversal of special journal ' || v.id,
        v.description, null, v_legs, 90, 'special_journal_reversal', v.id);
    end if;
    return special_journal_transition(v.id, 90, 70);
  end $$`,

  // ---------- periods ----------
  `create or replace function accounting_period_close(
    p_company_id integer, p_year integer, p_month integer, p_user_id integer
  ) returns accounting_periods language plpgsql as $$
  declare v_row accounting_periods%rowtype;
  begin
    insert into accounting_periods (company_id, year, month, status, closed_at, closed_by)
    values (p_company_id, p_year, p_month, 'closed', now(), p_user_id)
    on conflict (company_id, year, month) do update
      set status = 'closed', closed_at = now(), closed_by = p_user_id,
          version = accounting_periods.version + 1, updated_at = now()
    returning * into v_row;
    return v_row;
  end $$`,

  // ---------- reports ----------
  // Trial balance: posted legs grouped by account; debit/credit columns.
  `create or replace function trial_balance(
    p_company_id integer, p_from timestamptz, p_to timestamptz
  ) returns table(account_id integer, account_name text, parent_type smallint,
                  debit numeric, credit numeric, net numeric)
  language sql stable as $$
    select je.account_id, a.name, a.parent_type,
      coalesce(sum(case when je.voucher_type_id = 11 then je.amount else 0 end), 0) as debit,
      coalesce(sum(case when je.voucher_type_id = 12 then je.amount else 0 end), 0) as credit,
      coalesce(sum(case when je.voucher_type_id = 11 then je.amount
                        when je.voucher_type_id = 12 then -je.amount else 0 end), 0) as net
    from journal_entries je
    join accounts a on a.id = je.account_id
    where je.company_id = p_company_id and je.status_id = 90
      and (p_from is null or je.entry_date >= p_from)
      and (p_to is null or je.entry_date < p_to)
    group by je.account_id, a.name, a.parent_type
    order by je.account_id
  $$`,

  // Account ledger: posted legs for one account with running balance.
  `create or replace function account_ledger(
    p_company_id integer, p_account_id integer, p_from timestamptz, p_to timestamptz
  ) returns table(entry_id integer, entry_date timestamptz, pair_number text,
                  direction text, amount numeric, title text, description text,
                  reference_type text, running_balance numeric)
  language sql stable as $$
    select je.id, je.entry_date, je.pair_number,
      case when je.voucher_type_id = 11 then 'debit' else 'credit' end,
      je.amount, je.title, je.description, je.reference_type,
      sum(case when je.voucher_type_id = 11 then je.amount else -je.amount end)
        over (order by je.entry_date, je.id) as running_balance
    from journal_entries je
    where je.company_id = p_company_id and je.account_id = p_account_id
      and je.status_id = 90
      and (p_from is null or je.entry_date >= p_from)
      and (p_to is null or je.entry_date < p_to)
    order by je.entry_date, je.id
  $$`,
];

const DDL = [
  `drop trigger if exists journal_entries_balance_trg on journal_entries`,
  `create constraint trigger journal_entries_balance_trg
    after insert or update or delete on journal_entries
    deferrable initially deferred
    for each row execute function check_journal_pair_balance()`,
];

const DROPS = [
  `drop function if exists account_ledger(integer, integer, timestamptz, timestamptz) cascade`,
  `drop function if exists trial_balance(integer, timestamptz, timestamptz) cascade`,
  `drop function if exists accounting_period_close(integer, integer, integer, integer) cascade`,
  `drop function if exists special_journal_reverse(integer) cascade`,
  `drop function if exists special_journal_post(integer) cascade`,
  `drop function if exists special_journal_transition(integer, integer, integer) cascade`,
  `drop function if exists special_journal_create_draft(integer, integer, integer, numeric, timestamptz, timestamptz, text, integer, integer, integer, text, integer) cascade`,
  `drop function if exists journal_reverse(integer) cascade`,
  `drop function if exists journal_post(integer) cascade`,
  `drop function if exists journal_approve(integer) cascade`,
  `drop function if exists voucher_reverse(integer) cascade`,
  `drop function if exists voucher_post(integer) cascade`,
  `drop function if exists voucher_transition(integer, integer, integer) cascade`,
  `drop function if exists voucher_create_draft(integer, integer, timestamptz, integer, integer, integer, text, text, numeric, text, text, text) cascade`,
  `drop function if exists apply_leg_to_balance(journal_entries) cascade`,
  `drop function if exists journal_document_create(integer, timestamptz, text, text, text, jsonb, integer, text, integer) cascade`,
  `drop function if exists resolve_account(integer, text, integer) cascade`,
  `drop function if exists check_journal_pair_balance() cascade`,
  `drop function if exists assert_period_open(integer, timestamptz) cascade`,
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const fn of FNS) {
    await sql.raw(fn).execute(db);
  }
  for (const stmt of DDL) {
    await sql.raw(stmt).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw(`drop trigger if exists journal_entries_balance_trg on journal_entries`).execute(db);
  for (const stmt of DROPS) {
    await sql.raw(stmt).execute(db);
  }
}
