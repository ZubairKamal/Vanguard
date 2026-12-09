import { sql, type Kysely } from 'kysely';

// Sales pipeline: Quotation -> Sales Order (PO) -> Job Card -> Delivery
// Challan -> Invoice, each hop a single PL/pgSQL function that carries the
// previous document's lines forward. Conversion is once-only (unique
// indexes + FOR UPDATE locks). invoice_post() writes the ledger journal and
// the stock issue movements in the same transaction — a failure anywhere
// rolls back everything, and partial unique indexes on stock_movements make
// a second issue of the same stock impossible.
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---- links ----------------------------------------------------------------
  await sql`alter table job_cards
    add column sales_order_id integer references sales_orders (id)`.execute(db);
  await sql`alter table delivery_challans
    add column job_card_id integer references job_cards (id)`.execute(db);
  await sql`create index job_cards_sales_order_idx on job_cards (sales_order_id)`;
  await sql`create index delivery_challans_job_card_idx on delivery_challans (job_card_id)`;

  // ---- once-only conversion -------------------------------------------------
  await sql`create unique index sales_orders_quotation_uq
    on sales_orders (company_id, quotation_id)`.execute(db);
  await sql`create unique index job_cards_order_uq
    on job_cards (company_id, sales_order_id) where sales_order_id is not null`.execute(db);
  await sql`create unique index delivery_challans_job_card_uq
    on delivery_challans (company_id, job_card_id) where job_card_id is not null`.execute(db);
  await sql`create unique index invoices_challan_uq
    on invoices (company_id, delivery_challan_id)`.execute(db);

  // ---- never issue the same stock twice --------------------------------------
  // One 'out' movement per (reference, item) / (reference, supply).
  await sql`create unique index stock_movements_issue_item_uq
    on stock_movements (reference_type, reference_id, item_id)
    where direction = 'out' and item_id is not null`.execute(db);
  await sql`create unique index stock_movements_issue_supply_uq
    on stock_movements (reference_type, reference_id, supply_id)
    where direction = 'out' and supply_id is not null`.execute(db);

  // ---- Quotation -> Sales Order ----------------------------------------------
  // Copies customer/address and every quotation line (with the legacy
  // ' -- auto generated' description suffix). Marks the quotation Approved.
  await sql`create or replace function quotation_convert(p_quotation_id integer)
  returns sales_orders language plpgsql as $$
  declare
    v_q quotations%rowtype; v_so sales_orders%rowtype; v_c customers%rowtype;
  begin
    select * into v_q from quotations where id = p_quotation_id for update;
    if not found then
      raise exception 'quotation_not_found' using errcode = 'VGR03';
    end if;
    if v_q.status_id = 40 then
      raise exception 'document_discarded' using errcode = 'VGR05';
    end if;
    if exists (select 1 from sales_orders so
                where so.company_id = v_q.company_id and so.quotation_id = v_q.id) then
      raise exception 'already_converted' using errcode = 'VGR05';
    end if;
    select * into v_c from customers where id = v_q.customer_id;

    insert into sales_orders (customer_id, customer_account, number, order_date,
      address, amount, delivery_date, quotation_id, company_id, status_id)
    values (v_q.customer_id, v_c.name, null, now(), v_c.address, v_q.amount,
      coalesce(v_q.quotation_reference_date, now())
        + coalesce(v_q.payment_term_days, 0) * interval '1 day',
      v_q.id, v_q.company_id, 10)
    returning * into v_so;
    update sales_orders set number = 'PO-' || v_so.id
     where id = v_so.id returning * into v_so;

    insert into sales_order_items (sales_order_id, item_id, quantity, rate,
      description, company_id)
    select v_so.id, qi.item_id, qi.quantity, qi.rate,
      case when qi.description is null then null
           else qi.description || ' -- auto generated' end,
      qi.company_id
      from quotation_items qi where qi.quotation_id = v_q.id;

    update quotations set status_id = 20, version = version + 1, updated_at = now()
     where id = v_q.id;
    return v_so;
  end $$`.execute(db);

  // ---- Sales Order -> Job Card ------------------------------------------------
  // Checks stock for every ordered item (aggregate per item), then creates the
  // print_jobs spec row and the job_cards row carrying the order forward.
  await sql`create or replace function job_card_create_from_order(
    p_sales_order_id integer, p_machine_id integer, p_vendor_id integer,
    p_job jsonb default '{}'::jsonb
  ) returns job_cards language plpgsql as $$
  declare
    v_so sales_orders%rowtype; v_pj print_jobs%rowtype; v_jc job_cards%rowtype;
    v_line record; v_bulk numeric; v_colors integer; v_sides integer;
  begin
    select * into v_so from sales_orders where id = p_sales_order_id for update;
    if not found then
      raise exception 'sales_order_not_found' using errcode = 'VGR03';
    end if;
    if v_so.status_id = 40 then
      raise exception 'document_discarded' using errcode = 'VGR05';
    end if;
    if exists (select 1 from job_cards jc
                where jc.company_id = v_so.company_id and jc.sales_order_id = v_so.id) then
      raise exception 'already_converted' using errcode = 'VGR05';
    end if;
    if not exists (select 1 from machines m
                    where m.id = p_machine_id and m.company_id = v_so.company_id) then
      raise exception 'machine_not_found' using errcode = 'VGR03';
    end if;
    if not exists (select 1 from vendors v
                    where v.id = p_vendor_id and v.company_id = v_so.company_id) then
      raise exception 'vendor_not_found' using errcode = 'VGR03';
    end if;

    -- stock check: on-hand must cover the ordered quantity per item
    for v_line in
      select soi.item_id, sum(soi.quantity) as qty
        from sales_order_items soi
       where soi.sales_order_id = v_so.id
       group by soi.item_id
    loop
      if not exists (select 1 from items i
                      where i.id = v_line.item_id and i.company_id = v_so.company_id
                        and i.quantity >= v_line.qty) then
        raise exception 'insufficient_stock:item:%', v_line.item_id
          using errcode = 'VGR02';
      end if;
    end loop;

    select coalesce(sum(quantity), 0) into v_bulk
      from sales_order_items where sales_order_id = v_so.id;
    v_colors := nullif(p_job->>'colors', '')::integer;
    v_sides := nullif(p_job->>'sides', '')::integer;

    insert into print_jobs (description, job_type, vendor_id, company, board_size,
      press_size, cut_size, press_uploads, sheet_size, colors, sides, rate,
      status_id, company_id)
    values ('Job for ' || coalesce(v_so.number, 'SO-' || v_so.id),
      p_job->>'job_type', p_vendor_id,
      (select name from companies where id = v_so.company_id),
      p_job->>'board_size', p_job->>'press_size', p_job->>'cut_size',
      nullif(p_job->>'press_uploads', '')::integer, p_job->>'sheet_size',
      v_colors, v_sides, nullif(p_job->>'rate', '')::numeric, 10, v_so.company_id)
    returning * into v_pj;

    insert into job_cards (machine_id, vendor_id, print_job_id, sales_order_id,
      company, press_size, press_quantity, cut_size, cut_quantity, bulk_quantity,
      colors, sides, impressions, rate, job_date, total_amount, remarks,
      company_id, status_id)
    values (p_machine_id, p_vendor_id, v_pj.id, v_so.id, v_pj.company,
      p_job->>'press_size', nullif(p_job->>'press_quantity', '')::numeric,
      p_job->>'cut_size', nullif(p_job->>'cut_quantity', '')::numeric,
      v_bulk, v_colors, v_sides,
      case when v_colors is not null and v_sides is not null
           then v_bulk * v_colors * v_sides end,
      coalesce(nullif(p_job->>'rate', '')::numeric,
               v_so.amount / nullif(v_bulk, 0)),
      now(), v_so.amount, p_job->>'remarks', v_so.company_id, 10)
    returning * into v_jc;
    return v_jc;
  end $$`.execute(db);

  // ---- Job Card -> Delivery Challan -------------------------------------------
  await sql`create or replace function challan_convert(p_job_card_id integer)
  returns delivery_challans language plpgsql as $$
  declare
    v_jc job_cards%rowtype; v_so sales_orders%rowtype;
    v_dc delivery_challans%rowtype;
  begin
    select * into v_jc from job_cards where id = p_job_card_id for update;
    if not found then
      raise exception 'job_card_not_found' using errcode = 'VGR03';
    end if;
    if v_jc.status_id = 40 then
      raise exception 'document_discarded' using errcode = 'VGR05';
    end if;
    if v_jc.sales_order_id is null then
      raise exception 'no_sales_order' using errcode = 'VGR02';
    end if;
    if exists (select 1 from delivery_challans d
                where d.company_id = v_jc.company_id and d.job_card_id = v_jc.id) then
      raise exception 'already_converted' using errcode = 'VGR05';
    end if;
    select * into v_so from sales_orders where id = v_jc.sales_order_id;

    insert into delivery_challans (number, challan_date, customer_id,
      sales_order_id, job_card_id, company_id, status_id)
    values (null, now(), v_so.customer_id, v_so.id, v_jc.id, v_jc.company_id, 10)
    returning * into v_dc;
    update delivery_challans set number = 'DC-' || v_dc.id,
      challan_reference = 'DC-' || v_dc.id
     where id = v_dc.id returning * into v_dc;

    insert into delivery_challan_items (delivery_challan_id, item_id, quantity,
      rate, description, company_id)
    select v_dc.id, soi.item_id, soi.quantity, soi.rate,
      case when soi.description is null then null
           else soi.description || ' -- auto generated' end,
      soi.company_id
      from sales_order_items soi where soi.sales_order_id = v_so.id;
    return v_dc;
  end $$`.execute(db);

  // ---- Challan -> Invoice -------------------------------------------------------
  // amount = SUM(qty x rate) of the carried-forward lines.
  await sql`create or replace function invoice_convert(p_challan_id integer)
  returns invoices language plpgsql as $$
  declare
    v_dc delivery_challans%rowtype;
    v_inv invoices%rowtype; v_amount numeric;
  begin
    select * into v_dc from delivery_challans where id = p_challan_id for update;
    if not found then
      raise exception 'challan_not_found' using errcode = 'VGR03';
    end if;
    if v_dc.status_id = 40 then
      raise exception 'document_discarded' using errcode = 'VGR05';
    end if;
    if exists (select 1 from invoices i
                where i.company_id = v_dc.company_id and i.delivery_challan_id = v_dc.id) then
      raise exception 'already_converted' using errcode = 'VGR05';
    end if;
    select coalesce(sum(dci.quantity * dci.rate), 0) into v_amount
      from delivery_challan_items dci where dci.delivery_challan_id = v_dc.id;

    -- customer carried forward from the challan (itself from the order)
    insert into invoices (number, invoice_date, customer_id, amount,
      delivery_challan_id, company_id, status_id)
    values (null, now(), v_dc.customer_id, v_amount, v_dc.id, v_dc.company_id, 10)
    returning * into v_inv;
    update invoices set number = 'INV-' || v_inv.id
     where id = v_inv.id returning * into v_inv;

    insert into invoice_items (invoice_id, item_id, quantity, rate, description,
      company_id)
    select v_inv.id, dci.item_id, dci.quantity, dci.rate,
      case when dci.description is null then null
           else dci.description || ' -- auto generated' end,
      dci.company_id
      from delivery_challan_items dci where dci.delivery_challan_id = v_dc.id;
    return v_inv;
  end $$`.execute(db);

  // ---- Invoice post: ledger + stock in ONE transaction ---------------------------
  // Journal: DR Accounts Receivable / CR Printing Income for the invoice
  // amount (status 90 => balances applied inside journal_document_create).
  // Stock: one 'out' movement per item via stock_movement_post; the partial
  // unique indexes + row locks make a second issue impossible, and any
  // failure (closed period, insufficient stock, unbalanced) rolls back the
  // whole call — no partial data.
  await sql`create or replace function invoice_post(p_invoice_id integer)
  returns invoices language plpgsql as $$
  declare
    v_inv invoices%rowtype; v_ar integer; v_inc integer;
    v_legs jsonb; v_line record;
  begin
    select * into v_inv from invoices where id = p_invoice_id for update;
    if not found then
      raise exception 'invoice_not_found' using errcode = 'VGR03';
    end if;
    if v_inv.status_id = 90 then
      raise exception 'already_posted' using errcode = 'VGR05';
    end if;
    if v_inv.status_id = 40 then
      raise exception 'document_discarded' using errcode = 'VGR05';
    end if;
    if v_inv.status_id <> 10 then
      raise exception 'invalid_status' using errcode = 'VGR05';
    end if;
    if v_inv.amount is null or v_inv.amount <= 0 then
      raise exception 'invalid_amount' using errcode = 'VGR02';
    end if;

    perform assert_period_open(v_inv.company_id,
      coalesce(v_inv.invoice_date, now()));

    v_ar := resolve_account(v_inv.company_id, 'Accounts Receivable', 120);
    v_inc := resolve_account(v_inv.company_id, 'Printing Income', 301);
    v_legs := jsonb_build_array(
      jsonb_build_object('account_id', v_ar, 'amount', v_inv.amount,
                         'direction', 'debit'),
      jsonb_build_object('account_id', v_inc, 'amount', v_inv.amount,
                         'direction', 'credit'));
    perform journal_document_create(v_inv.company_id,
      coalesce(v_inv.invoice_date, now()),
      'Invoice ' || coalesce(v_inv.number, '#' || v_inv.id),
      'Receivable posting for invoice ' || v_inv.id,
      null, v_legs, 90, 'invoice', v_inv.id);

    for v_line in
      select item_id, sum(quantity) as qty
        from invoice_items where invoice_id = v_inv.id
       group by item_id
    loop
      perform stock_movement_post(v_inv.company_id, v_line.item_id, null, 'out',
        v_line.qty::integer, coalesce(v_inv.invoice_date, now()), 'invoice', v_inv.id,
        'Invoice ' || coalesce(v_inv.number, '#' || v_inv.id));
    end loop;

    update invoices set status_id = 90, version = version + 1, updated_at = now()
     where id = v_inv.id returning * into v_inv;
    return v_inv;
  end $$`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`drop function if exists invoice_post(integer) cascade`.execute(db);
  await sql`drop function if exists invoice_convert(integer) cascade`.execute(db);
  await sql`drop function if exists challan_convert(integer) cascade`.execute(db);
  await sql`drop function if exists job_card_create_from_order(integer, integer, integer, jsonb) cascade`.execute(db);
  await sql`drop function if exists quotation_convert(integer) cascade`.execute(db);
  await sql`drop index if exists stock_movements_issue_supply_uq`.execute(db);
  await sql`drop index if exists stock_movements_issue_item_uq`.execute(db);
  await sql`drop index if exists invoices_challan_uq`.execute(db);
  await sql`drop index if exists delivery_challans_job_card_uq`.execute(db);
  await sql`drop index if exists job_cards_order_uq`.execute(db);
  await sql`drop index if exists sales_orders_quotation_uq`.execute(db);
  await sql`drop index if exists delivery_challans_job_card_idx`.execute(db);
  await sql`drop index if exists job_cards_sales_order_idx`.execute(db);
  await sql`alter table delivery_challans drop column if exists job_card_id`.execute(db);
  await sql`alter table job_cards drop column if exists sales_order_id`.execute(db);
}
