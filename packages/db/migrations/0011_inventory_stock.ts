import { sql, type Kysely } from 'kysely';

// Inventory core: items/supplies stock columns, stock_movements ledger,
// stock_movement_post() — the ONLY path that changes on-hand quantities —
// and a guard trigger that rejects direct balance updates.
// Done-when: concurrent issues cannot make stock negative (row-lock +
// quantity >= amount guard + CHECK quantity >= 0 backstop).
export async function up(db: Kysely<unknown>): Promise<void> {
  // ---- stock columns -------------------------------------------------------
  await sql`alter table items
    add column quantity integer not null default 0 check (quantity >= 0),
    add column reorder_level integer check (reorder_level is null or reorder_level >= 0)`.execute(db);
  await sql`alter table supplies
    add column reorder_level integer check (reorder_level is null or reorder_level >= 0),
    add constraint supplies_quantity_nonneg check (quantity is null or quantity >= 0)`.execute(db);

  // ---- movement ledger -----------------------------------------------------
  await sql`create table stock_movements (
    id bigint generated always as identity primary key,
    company_id integer not null references companies (id),
    item_id integer references items (id),
    supply_id integer references supplies (id),
    direction text not null check (direction in ('in', 'out')),
    quantity integer not null check (quantity > 0),
    movement_date timestamptz not null default now(),
    reference_type text,
    reference_id integer,
    notes text,
    status_id integer not null default 90,
    version integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((item_id is not null) <> (supply_id is not null))
  )`.execute(db);
  await sql`create index stock_movements_co_idx on stock_movements (company_id, movement_date)`;
  await sql`create index stock_movements_item_idx on stock_movements (item_id)`;
  await sql`create index stock_movements_supply_idx on stock_movements (supply_id)`;

  // ---- guard: balances move only inside stock_movement_post ---------------
  // The function sets app.stock_movement='on' (transaction-local) before
  // touching quantity; any other UPDATE of the balance column is rejected.
  await sql`create or replace function stock_balance_guard() returns trigger
  language plpgsql as $$
  begin
    if current_setting('app.stock_movement', true) is distinct from 'on' then
      raise exception 'stock_only_via_movements' using errcode = 'VGR02';
    end if;
    return NEW;
  end $$`.execute(db);
  await sql`create trigger items_quantity_guard
    before update of quantity on items
    for each row execute function stock_balance_guard()`.execute(db);
  await sql`create trigger supplies_quantity_guard
    before update of quantity on supplies
    for each row execute function stock_balance_guard()`.execute(db);

  // ---- the single write path ----------------------------------------------
  // direction 'in'  -> on_hand += quantity
  // direction 'out' -> on_hand -= quantity, guarded by on_hand >= quantity
  // The UPDATE takes a row lock; a concurrent issue waits, then re-evaluates
  // the WHERE clause — it can never drive the balance negative.
  await sql`create or replace function stock_movement_post(
    p_company_id integer, p_item_id integer, p_supply_id integer,
    p_direction text, p_quantity integer, p_movement_date timestamptz,
    p_reference_type text, p_reference_id integer, p_notes text
  ) returns stock_movements language plpgsql as $$
  declare v_row stock_movements%rowtype; v_updated integer;
  begin
    if (p_item_id is null) = (p_supply_id is null) then
      raise exception 'exactly_one_target' using errcode = 'VGR02';
    end if;
    if p_direction not in ('in', 'out') then
      raise exception 'invalid_direction' using errcode = 'VGR02';
    end if;
    if p_quantity is null or p_quantity <= 0 then
      raise exception 'invalid_quantity' using errcode = 'VGR02';
    end if;
    if p_item_id is not null and not exists (
      select 1 from items i where i.id = p_item_id and i.company_id = p_company_id) then
      raise exception 'item_not_found:%', p_item_id using errcode = 'VGR03';
    end if;
    if p_supply_id is not null and not exists (
      select 1 from supplies s where s.id = p_supply_id and s.company_id = p_company_id) then
      raise exception 'supply_not_found:%', p_supply_id using errcode = 'VGR03';
    end if;

    perform set_config('app.stock_movement', 'on', true);

    if p_item_id is not null then
      if p_direction = 'in' then
        update items set quantity = quantity + p_quantity,
          version = version + 1, updated_at = now()
         where id = p_item_id and company_id = p_company_id;
      else
        update items set quantity = quantity - p_quantity,
          version = version + 1, updated_at = now()
         where id = p_item_id and company_id = p_company_id
           and quantity >= p_quantity;
      end if;
    else
      if p_direction = 'in' then
        update supplies set quantity = coalesce(quantity, 0) + p_quantity,
          version = version + 1, updated_at = now()
         where id = p_supply_id and company_id = p_company_id;
      else
        update supplies set quantity = coalesce(quantity, 0) - p_quantity,
          version = version + 1, updated_at = now()
         where id = p_supply_id and company_id = p_company_id
           and coalesce(quantity, 0) >= p_quantity;
      end if;
    end if;
    get diagnostics v_updated = row_count;
    if v_updated = 0 then
      raise exception 'insufficient_stock' using errcode = 'VGR02';
    end if;

    insert into stock_movements (company_id, item_id, supply_id, direction,
      quantity, movement_date, reference_type, reference_id, notes, status_id)
    values (p_company_id, p_item_id, p_supply_id, p_direction, p_quantity,
      coalesce(p_movement_date, now()), p_reference_type, p_reference_id,
      p_notes, 90)
    returning * into v_row;
    return v_row;
  end $$`.execute(db);

  // ---- permission/audit objects under the Inventory module (id 3) ---------
  await sql`insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (131, 'Items', 'ITEMS', 'Items', 3, 1, 1, 10),
    (132, 'Supplies', 'SUPPL', 'Supplies', 3, 1, 2, 10),
    (133, 'Stock Movements', 'Stock in/out', 'StockMovements', 3, 1, 3, 10),
    (134, 'Stock Levels', 'On-hand & low stock', 'StockLevels', 3, 1, 4, 10)
    on conflict (id) do nothing`.execute(db);

  await sql`insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 9300 + o.id * 10 + row_number() over (order by oc.code), 10, 1, o.id, oc.code
    from objects o cross join operation_codes oc
    where o.id in (131, 132, 133, 134)
      and not exists (select 1 from user_privileges up
                      where up.user_id = 10 and up.company_id = 1
                        and up.object_id = o.id and up.operation_code = oc.code)`.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`delete from user_privileges where object_id in (131, 132, 133, 134)`.execute(db);
  await sql`delete from objects where id in (131, 132, 133, 134)`.execute(db);
  await sql`drop function if exists stock_movement_post(integer, integer, integer, text, integer, timestamptz, text, integer, text) cascade`.execute(db);
  await sql`drop trigger if exists supplies_quantity_guard on supplies`.execute(db);
  await sql`drop trigger if exists items_quantity_guard on items`.execute(db);
  await sql`drop function if exists stock_balance_guard() cascade`.execute(db);
  await sql`drop table if exists stock_movements`.execute(db);
  await sql`alter table supplies drop constraint if exists supplies_quantity_nonneg,
    drop column if exists reorder_level`.execute(db);
  await sql`alter table items drop column if exists quantity,
    drop column if exists reorder_level`.execute(db);
}
