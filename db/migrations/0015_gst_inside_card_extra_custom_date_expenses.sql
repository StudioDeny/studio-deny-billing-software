-- db/migrations/0015_gst_inside_card_extra_custom_date_expenses.sql
-- 1. GST inside the final amount (new bills): the customer pays subtotal minus
--    discounts, and the GST is taken out of that amount instead of added on
--    top. The 5 % / high slab is picked from that final amount.
-- 2. Card extra %: Settings -> Card. Charged only on the card part of a bill,
--    shown as its own line, no GST on it. The card payment row keeps what the
--    machine charged (bill part + extra).
-- 3. Custom date bill: the OWNER can give a bill any date and time. Its number
--    comes from that date's month series.
-- 4. Expenses: what the shop spends, behind the new EXPENSES permission.
--
-- Bills already made are not changed in any way: they stay tax_inclusive =
-- false, card_charge = 0, and keep their numbers, items, GST and totals.
-- Every new pos_checkout argument is optional, so a terminal still running
-- the previous build keeps billing exactly as before.
begin;

alter table public.pos_bills
  add column if not exists tax_inclusive boolean not null default false,
  add column if not exists card_charge numeric not null default 0 check (card_charge >= 0),
  add column if not exists card_charge_pct numeric not null default 0 check (card_charge_pct between 0 and 100),
  add column if not exists custom_date boolean not null default false;

alter table public.pos_settings
  add column if not exists card_charge_pct numeric not null default 0 check (card_charge_pct between 0 and 100);

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------
create table if not exists public.pos_expenses (
  id uuid primary key default gen_random_uuid(),
  cause text not null check (char_length(btrim(cause)) between 1 and 200),
  amount numeric not null check (amount > 0),
  payment_mode text not null check (payment_mode in ('CASH', 'UPI', 'CARD', 'BANK', 'OTHER')),
  spent_at timestamptz not null default now(),
  staff_id uuid references public.pos_staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_pos_expenses_spent_at on public.pos_expenses (spent_at desc);

alter table public.pos_expenses enable row level security;
drop policy if exists "pos_expenses: read requires EXPENSES" on public.pos_expenses;
create policy "pos_expenses: read requires EXPENSES" on public.pos_expenses
  for select using (public.has_permission('EXPENSES'));
drop policy if exists "pos_expenses: insert requires EXPENSES" on public.pos_expenses;
create policy "pos_expenses: insert requires EXPENSES" on public.pos_expenses
  for insert with check (public.has_permission('EXPENSES'));
drop policy if exists "pos_expenses: update requires EXPENSES" on public.pos_expenses;
create policy "pos_expenses: update requires EXPENSES" on public.pos_expenses
  for update using (public.has_permission('EXPENSES')) with check (public.has_permission('EXPENSES'));
drop policy if exists "pos_expenses: delete requires EXPENSES" on public.pos_expenses;
create policy "pos_expenses: delete requires EXPENSES" on public.pos_expenses
  for delete using (public.has_permission('EXPENSES'));

grant select, insert, update, delete on public.pos_expenses to authenticated;

-- Owners get the new permission ticked (the database already lets an OWNER
-- through; this makes the Expenses page show in their menu).
update public.pos_staff
set permissions = array_append(permissions, 'EXPENSES')
where role = 'OWNER' and not ('EXPENSES' = any(permissions));

-- ---------------------------------------------------------------------------
-- pos_checkout
-- ---------------------------------------------------------------------------
-- New optional arguments at the end, so the old signature has to go first
-- (two candidates would make PostgREST refuse the call).
drop function if exists public.pos_checkout(jsonb, uuid, uuid, numeric, text, numeric, jsonb, text, numeric, numeric, text);

create or replace function public.pos_checkout(
  p_items jsonb,
  p_customer_id uuid,
  p_staff_id uuid,
  p_discount numeric,
  p_discount_reason text,
  p_shipping_fee numeric,
  p_payments jsonb,
  p_notes text,
  p_custom_tax_rate numeric default null,
  p_tax_amount numeric default null,
  p_customer_gstin text default null,
  -- true = GST is inside the final amount (every bill from this build on).
  p_tax_inclusive boolean default false,
  -- The card extra % the counter showed; must match Settings -> Card.
  -- null = no card extra (older builds).
  p_card_charge_pct numeric default null,
  -- OWNER only: the bill's date and time. null = now.
  p_billed_at timestamptz default null
)
returns public.pos_bills
language plpgsql
as $function$
declare
  v_bill public.pos_bills;
  v_item jsonb;
  v_pay jsonb;
  v_subtotal numeric := 0;
  v_amount numeric;
  v_taxable numeric;
  v_tax_rate numeric;
  v_tax_amount numeric;
  v_bill_amount numeric;
  v_grand_total numeric;
  v_card_pct numeric := 0;
  v_card_charge numeric := 0;
  v_row_charge numeric;
  v_settings_card_pct numeric;
  v_variant public.product_variants;
  v_product public.products;
  v_new_stock integer;
  v_line_total numeric;
  v_variant_id uuid;
  v_billed_at timestamptz := coalesce(p_billed_at, now());
  v_gstin text := nullif(upper(regexp_replace(coalesce(p_customer_gstin, ''), '\s', '', 'g')), '');
begin
  if not public.has_permission('BILLING') then
    raise exception 'not authorized';
  end if;
  if p_billed_at is not null and not public.is_pos_owner() then
    raise exception 'not authorized: only the OWNER can give a bill a custom date';
  end if;

  -- p_discount is the bill-level discount only; item discounts are already
  -- netted out of each line (and so out of v_subtotal).
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_subtotal := v_subtotal
      + ((v_item->>'unit_price')::numeric * (v_item->>'qty')::integer)
      - coalesce((v_item->>'item_discount')::numeric, 0);
  end loop;

  v_amount := greatest(0, v_subtotal - coalesce(p_discount, 0));
  if p_tax_inclusive then
    -- GST inside the final amount: 1100 at 5 % -> GST 52, taxable 1048.
    v_tax_rate := public.pos_resolve_tax_rate(v_amount, p_custom_tax_rate);
    v_tax_amount := round(v_amount * v_tax_rate / (100 + v_tax_rate));
    v_taxable := v_amount - v_tax_amount;
    v_bill_amount := v_amount;
  elsif p_tax_amount is not null and p_custom_tax_rate is null then
    -- LEGACY client (pre-0005 build still deployed): it computed the tax
    -- itself and the customer has already paid that total - record it as is.
    v_taxable := v_amount;
    v_tax_amount := p_tax_amount;
    v_tax_rate := case when v_taxable > 0 then round(p_tax_amount * 100 / v_taxable, 2) else 0 end;
    v_bill_amount := v_taxable + v_tax_amount;
  else
    -- GST added on top (builds before 0015).
    v_taxable := v_amount;
    v_tax_rate := public.pos_resolve_tax_rate(v_taxable, p_custom_tax_rate);
    v_tax_amount := round(v_taxable * v_tax_rate / 100);
    v_bill_amount := v_taxable + v_tax_amount;
  end if;

  -- Card extra: only on the card rows, each rounded to whole rupees.
  if p_card_charge_pct is not null then
    select coalesce(card_charge_pct, 0) into v_settings_card_pct from public.pos_settings limit 1;
    v_settings_card_pct := coalesce(v_settings_card_pct, 0);
    if p_card_charge_pct <> v_settings_card_pct then
      raise exception 'The card extra was changed in Settings (it is now % percent). Reload the billing page and try again.', v_settings_card_pct;
    end if;
    v_card_pct := v_settings_card_pct;
    if v_card_pct > 0 then
      for v_pay in select * from jsonb_array_elements(p_payments) loop
        if v_pay->>'method' = 'CARD' then
          v_card_charge := v_card_charge + round((v_pay->>'amount')::numeric * v_card_pct / 100);
        end if;
      end loop;
    end if;
  end if;

  v_grand_total := v_bill_amount + coalesce(p_shipping_fee, 0) + v_card_charge;

  insert into public.pos_bills (
    pos_customer_id, staff_id, subtotal, discount, discount_reason, tax_amount, tax_rate, tax_is_custom,
    shipping_fee, grand_total, notes, customer_gstin,
    tax_inclusive, card_charge, card_charge_pct, custom_date, created_at
  ) values (
    p_customer_id, p_staff_id, v_subtotal, coalesce(p_discount, 0), p_discount_reason, v_tax_amount, v_tax_rate,
    p_custom_tax_rate is not null, coalesce(p_shipping_fee, 0), v_grand_total, p_notes, v_gstin,
    coalesce(p_tax_inclusive, false), v_card_charge, case when v_card_charge > 0 then v_card_pct else 0 end,
    p_billed_at is not null, v_billed_at
  ) returning * into v_bill;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;

    if v_variant_id is not null then
      select * into v_variant from public.product_variants where id = v_variant_id for update;
      if v_variant is null then
        raise exception 'variant % not found', v_variant_id;
      end if;
      if v_variant.stock < (v_item->>'qty')::integer then
        raise exception 'insufficient stock for variant %: have %, need %', v_variant.sku, v_variant.stock, v_item->>'qty';
      end if;
      v_new_stock := v_variant.stock - (v_item->>'qty')::integer;
      update public.product_variants set stock = v_new_stock where id = v_variant.id;
    else
      select * into v_product from public.products where slug = v_item->>'product_slug' for update;
      if v_product is null then
        raise exception 'product % not found', v_item->>'product_slug';
      end if;
      if v_product.stock < (v_item->>'qty')::integer then
        raise exception 'insufficient stock for %: have %, need %', v_product.slug, v_product.stock, v_item->>'qty';
      end if;
      v_new_stock := v_product.stock - (v_item->>'qty')::integer;
      update public.products set stock = v_new_stock where slug = v_product.slug;
    end if;

    v_line_total := ((v_item->>'unit_price')::numeric * (v_item->>'qty')::integer)
      - coalesce((v_item->>'item_discount')::numeric, 0);

    insert into public.pos_bill_items (
      bill_id, variant_id, product_slug, product_name, size, color, qty, unit_price, item_discount, line_total
    ) values (
      v_bill.id, v_variant_id, v_item->>'product_slug', v_item->>'product_name',
      v_item->>'size', v_item->>'color', (v_item->>'qty')::integer,
      (v_item->>'unit_price')::numeric, coalesce((v_item->>'item_discount')::numeric, 0), v_line_total
    );

    -- Stock history keeps the real time the stock moved.
    insert into public.pos_inventory_logs (
      variant_id, product_slug, change_qty, new_stock, reason, bill_id, staff_id
    ) values (
      v_variant_id, v_item->>'product_slug', -((v_item->>'qty')::integer), v_new_stock, 'SALE', v_bill.id, p_staff_id
    );
  end loop;

  for v_pay in select * from jsonb_array_elements(p_payments) loop
    v_row_charge := case
      when v_card_pct > 0 and v_pay->>'method' = 'CARD' then round((v_pay->>'amount')::numeric * v_card_pct / 100)
      else 0
    end;
    insert into public.pos_payment_transactions (bill_id, method, amount, tendered, change_amount, upi_account, created_at)
    values (
      v_bill.id, v_pay->>'method', (v_pay->>'amount')::numeric + v_row_charge,
      nullif(v_pay->>'tendered', '')::numeric, nullif(v_pay->>'change_amount', '')::numeric,
      case when v_pay->>'method' = 'UPI' then nullif(left(btrim(coalesce(v_pay->>'upi_account', '')), 120), '') end,
      v_billed_at
    );
  end loop;

  if p_customer_id is not null then
    update public.pos_customers
    set orders_count = orders_count + 1,
        total_spend = total_spend + v_grand_total,
        gstin = coalesce(v_gstin, gstin)
    where id = p_customer_id;
  end if;

  return v_bill;
end;
$function$;

-- ---------------------------------------------------------------------------
-- pos_edit_bill: an edited bill keeps the way its GST was worked out (inside
-- or on top) and keeps its card extra.
-- ---------------------------------------------------------------------------
create or replace function public.pos_edit_bill(
  p_bill_id uuid,
  p_items jsonb,
  p_discount numeric,
  p_discount_reason text,
  p_shipping_fee numeric,
  p_notes text,
  p_editor_staff_id uuid,
  p_custom_tax_rate numeric default null,
  p_tax_amount numeric default null
)
returns public.pos_bills
language plpgsql
security invoker
as $$
declare
  v_bill public.pos_bills;
  v_old_item public.pos_bill_items;
  v_item jsonb;
  v_variant_id uuid;
  v_new_stock integer;
  v_subtotal numeric := 0;
  v_amount numeric;
  v_taxable numeric;
  v_tax_rate numeric;
  v_tax_amount numeric;
  v_bill_amount numeric;
  v_grand_total numeric;
  v_old_total numeric;
begin
  if not public.is_pos_owner() then
    raise exception 'not authorized: only the OWNER can edit a settled bill';
  end if;

  select * into v_bill from public.pos_bills where id = p_bill_id for update;
  if v_bill is null then
    raise exception 'bill % not found', p_bill_id;
  end if;
  v_old_total := v_bill.grand_total;

  for v_old_item in select * from public.pos_bill_items where bill_id = p_bill_id loop
    if v_old_item.variant_id is not null then
      update public.product_variants set stock = stock + v_old_item.qty where id = v_old_item.variant_id;
    else
      update public.products set stock = stock + v_old_item.qty where slug = v_old_item.product_slug;
    end if;
  end loop;
  delete from public.pos_bill_items where bill_id = p_bill_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_subtotal := v_subtotal
      + ((v_item->>'unit_price')::numeric * (v_item->>'qty')::integer)
      - coalesce((v_item->>'item_discount')::numeric, 0);
  end loop;

  v_amount := greatest(0, v_subtotal - coalesce(p_discount, 0));
  if v_bill.tax_inclusive then
    v_tax_rate := public.pos_resolve_tax_rate(v_amount, p_custom_tax_rate);
    v_tax_amount := round(v_amount * v_tax_rate / (100 + v_tax_rate));
    v_taxable := v_amount - v_tax_amount;
    v_bill_amount := v_amount;
  elsif p_tax_amount is not null and p_custom_tax_rate is null then
    -- LEGACY client (pre-0005 build still deployed): it computed the tax
    -- itself and the customer has already paid that total - record it as is.
    v_taxable := v_amount;
    v_tax_amount := p_tax_amount;
    v_tax_rate := case when v_taxable > 0 then round(p_tax_amount * 100 / v_taxable, 2) else 0 end;
    v_bill_amount := v_taxable + v_tax_amount;
  else
    v_taxable := v_amount;
    v_tax_rate := public.pos_resolve_tax_rate(v_taxable, p_custom_tax_rate);
    v_tax_amount := round(v_taxable * v_tax_rate / 100);
    v_bill_amount := v_taxable + v_tax_amount;
  end if;
  v_grand_total := v_bill_amount + coalesce(p_shipping_fee, 0) + coalesce(v_bill.card_charge, 0);

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_variant_id := nullif(v_item->>'variant_id', '')::uuid;

    if v_variant_id is not null then
      update public.product_variants set stock = greatest(0, stock - (v_item->>'qty')::integer)
        where id = v_variant_id
        returning stock into v_new_stock;
    else
      update public.products set stock = greatest(0, stock - (v_item->>'qty')::integer)
        where slug = v_item->>'product_slug'
        returning stock into v_new_stock;
    end if;

    insert into public.pos_bill_items (
      bill_id, variant_id, product_slug, product_name, size, color, qty, unit_price, item_discount, line_total
    ) values (
      p_bill_id, v_variant_id, v_item->>'product_slug', v_item->>'product_name',
      v_item->>'size', v_item->>'color', (v_item->>'qty')::integer,
      (v_item->>'unit_price')::numeric, coalesce((v_item->>'item_discount')::numeric, 0),
      ((v_item->>'unit_price')::numeric * (v_item->>'qty')::integer) - coalesce((v_item->>'item_discount')::numeric, 0)
    );

    insert into public.pos_inventory_logs (variant_id, product_slug, change_qty, new_stock, reason, bill_id, staff_id, note)
    values (v_variant_id, v_item->>'product_slug', -((v_item->>'qty')::integer), v_new_stock, 'EDIT', p_bill_id, p_editor_staff_id, 'Bill edited');
  end loop;

  update public.pos_bills
  set subtotal = v_subtotal,
      discount = coalesce(p_discount, 0),
      discount_reason = p_discount_reason,
      tax_amount = v_tax_amount,
      tax_rate = v_tax_rate,
      tax_is_custom = p_custom_tax_rate is not null,
      shipping_fee = coalesce(p_shipping_fee, 0),
      grand_total = v_grand_total,
      notes = p_notes
  where id = p_bill_id
  returning * into v_bill;

  if v_bill.pos_customer_id is not null then
    update public.pos_customers
    set total_spend = greatest(0, total_spend - v_old_total + v_grand_total)
    where id = v_bill.pos_customer_id;
  end if;

  return v_bill;
end;
$$;

commit;
