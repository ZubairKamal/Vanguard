import { sql, type Kysely } from 'kysely';

// Receivables & payables on top of the SPJNL sub-ledger:
//  - special_journals.customer_id links receivables to a customer;
//    customers.credit_limit enables credit warnings.
//  - special_journal_payments records each receipt/payment against a posted
//    special journal; every payment posts its own journal legs in the same
//    transaction, so the control-account ledger always equals
//    sum(amount - paid_amount) over open documents.
//  - special_journal_pay / special_journal_payment_reverse are the only
//    write paths; special_journal_reverse now refuses documents that still
//    have payments (reverse the payments first).
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`alter table special_journals
    add column customer_id integer references customers (id)`.execute(db);
  await sql`create index special_journals_customer_idx
    on special_journals (company_id, customer_id) where customer_id is not null`.execute(db);

  await sql`alter table customers
    add column credit_limit numeric(14,2) check (credit_limit is null or credit_limit >= 0)`.execute(db);

  await sql`create table special_journal_payments (
    id bigint generated always as identity primary key,
    special_journal_id integer not null references special_journals (id),
    company_id integer not null references companies (id),
    amount numeric(14,2) not null check (amount > 0),
    payment_account_id integer not null references accounts (id),
    payment_date timestamptz not null,
    description text,
    status_id integer not null default 90,
    version integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`.execute(db);
  await sql`create index sj_payments_journal_idx
    on special_journal_payments (special_journal_id)`.execute(db);
  await sql`create index sj_payments_company_idx
    on special_journal_payments (company_id, status_id)`.execute(db);

  // ---- payment against a posted special journal ----------------------------
  // Receivable (12): DR payment account (cash/bank) / CR Accounts Receivable.
  // Payable    (11): DR Accounts Payable / CR payment account.
  await sql`create or replace function special_journal_pay(
    p_id integer, p_amount numeric, p_account_id integer,
    p_payment_date timestamptz, p_description text default null
  ) returns special_journal_payments language plpgsql as $$
  declare
    v special_journals%rowtype; v_pay special_journal_payments%rowtype;
    v_ap integer; v_ar integer; v_dr integer; v_cr integer; v_legs jsonb;
    v_outstanding numeric;
  begin
    select * into v from special_journals where id = p_id for update;
    if v.id is null then raise exception 'special_journal_not_found' using errcode = 'VGR03'; end if;
    if v.status_id <> 90 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    if p_amount is null or p_amount <= 0 then
      raise exception 'invalid_amount' using errcode = 'VGR02';
    end if;
    v_outstanding := v.amount - coalesce(v.paid_amount, 0);
    if p_amount > v_outstanding then
      raise exception 'overpayment:% > %', p_amount, v_outstanding using errcode = 'VGR02';
    end if;
    perform assert_period_open(v.company_id, p_payment_date);
    if not exists (select 1 from accounts a
                    where a.id = p_account_id and a.company_id = v.company_id) then
      raise exception 'account_not_found:%', p_account_id using errcode = 'VGR03';
    end if;

    v_ap := resolve_account(v.company_id, 'Accounts Payable', 200);
    v_ar := resolve_account(v.company_id, 'Accounts Receivable', 120);
    if v.voucher_type_id = 11 then v_dr := v_ap; v_cr := p_account_id;
    else v_dr := p_account_id; v_cr := v_ar; end if;

    insert into special_journal_payments
      (special_journal_id, company_id, amount, payment_account_id,
       payment_date, description, status_id)
    values (v.id, v.company_id, p_amount, p_account_id, p_payment_date,
            coalesce(p_description, 'Payment for special journal ' || v.id), 90)
    returning * into v_pay;

    select jsonb_agg(jsonb_build_object(
      'account_id', a, 'amount', p_amount, 'direction', d,
      'department_id', v.department_id, 'vendor_id', v.vendor_id))
      into v_legs
      from (values (v_dr, 'debit'), (v_cr, 'credit')) as t(a, d);

    perform journal_document_create(v.company_id, p_payment_date,
      'Payment ' || v_pay.id || ' for special journal ' || v.id,
      coalesce(p_description, 'Settlement of special journal ' || v.id),
      null, v_legs, 90, 'special_journal_payment', v_pay.id::integer);

    update special_journals
       set paid_amount = coalesce(paid_amount, 0) + p_amount,
           paid_date = p_payment_date,
           version = version + 1, updated_at = now()
     where id = v.id;

    return v_pay;
  end $$`.execute(db);

  // ---- reverse a payment: mirror legs, restore paid_amount ------------------
  await sql`create or replace function special_journal_payment_reverse(
    p_id integer
  ) returns special_journal_payments language plpgsql as $$
  declare
    v special_journal_payments%rowtype; v_sj special_journals%rowtype;
    v_legs jsonb;
  begin
    select * into v from special_journal_payments where id = p_id for update;
    if v.id is null then raise exception 'payment_not_found' using errcode = 'VGR03'; end if;
    if v.status_id <> 90 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    select * into v_sj from special_journals where id = v.special_journal_id for update;
    if v_sj.status_id <> 90 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;

    select jsonb_agg(jsonb_build_object(
      'account_id', je.account_id, 'amount', je.amount,
      'direction', case when je.voucher_type_id = 11 then 'credit' else 'debit' end,
      'department_id', je.department_id, 'vendor_id', je.vendor_id))
      into v_legs
      from journal_entries je
     where je.company_id = v.company_id
       and je.reference_type = 'special_journal_payment'
       and je.reference_id = v.id;
    if v_legs is not null then
      perform journal_document_create(v.company_id, now(),
        'Reversal of payment ' || v.id, 'Reversal of special journal payment ' || v.id,
        null, v_legs, 90, 'special_journal_payment_reversal', v.id::integer);
    end if;

    update special_journals
       set paid_amount = greatest(coalesce(paid_amount, 0) - v.amount, 0),
           version = version + 1, updated_at = now()
     where id = v_sj.id;

    update special_journal_payments
       set status_id = 70, version = version + 1, updated_at = now()
     where id = v.id
     returning * into v;
    return v;
  end $$`.execute(db);

  // ---- document reversal must not orphan payments ---------------------------
  await sql`create or replace function special_journal_reverse(p_id integer) returns special_journals
  language plpgsql as $$
  declare v special_journals%rowtype; v_legs jsonb;
  begin
    select * into v from special_journals where id = p_id for update;
    if v.id is null or v.status_id <> 90 then
      raise exception 'invalid_transition' using errcode = 'VGR05';
    end if;
    if coalesce(v.paid_amount, 0) > 0 then
      raise exception 'has_payments' using errcode = 'VGR06';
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
  end $$`.execute(db);

  // ---- permission object: Receivables & Payables reports --------------------
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (66, 'Receivables & Payables', 'Aging, overdue & credit', 'Receivables', 1, 1, 6, 10)
    on conflict (id) do nothing`.execute(db);
  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9500 + o.id * 10 + row_number() over (order by oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id = 66
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id = 66`.execute(db);
  await sql`delete from objects where id = 66`.execute(db);
  // restore the previous special_journal_reverse (no payments guard)
  await sql`create or replace function special_journal_reverse(p_id integer) returns special_journals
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
  end $$`.execute(db);
  await sql`drop function if exists special_journal_payment_reverse(integer) cascade`.execute(db);
  await sql`drop function if exists special_journal_pay(integer, numeric, integer, timestamptz, text) cascade`.execute(db);
  await sql`drop table if exists special_journal_payments`.execute(db);
  await sql`alter table customers drop column if exists credit_limit`.execute(db);
  await sql`drop index if exists special_journals_customer_idx`.execute(db);
  await sql`alter table special_journals drop column if exists customer_id`.execute(db);
}
