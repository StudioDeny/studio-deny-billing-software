-- db/migrations/0011_settings_everything.sql
-- Everything the shop sets lives in Settings and is saved in pos_settings:
--   * VIP customer amount, low-stock level, default bill discount, slip
--     paper width (80 / 58 mm) and auto-print after payment;
--   * the bill details - the shop's own copy of every line printed on a
--     bill (name, address, GSTIN, PAN, terms, HSN, ...). Billing only: the
--     website's Invoice settings are not touched. Filled in here with what
--     the bills print today, so the next print looks exactly the same;
--   * the bill number series (SDS) and website invoice series (SDW). Each
--     series counts on its own; numbers already given are never changed;
--   * GST slab defaults are 0 % for a new database. The live slab rates the
--     owner has set stay exactly as they are.
-- Bills already made are not changed in any way.
begin;

alter table public.pos_settings
  add column if not exists vip_spend_threshold numeric not null default 40000 check (vip_spend_threshold >= 0),
  add column if not exists low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  add column if not exists default_discount_pct numeric not null default 0 check (default_discount_pct between 0 and 100),
  add column if not exists paper_width text not null default '80MM' check (paper_width in ('80MM', '58MM')),
  add column if not exists auto_print boolean not null default true,
  add column if not exists bill_details jsonb not null default '{}'::jsonb,
  add column if not exists web_invoice_prefix text not null default 'SDW';

-- New databases start at 0 % GST; the owner sets the slab in Settings.
alter table public.pos_settings alter column tax_rate_low set default 0;
alter table public.pos_settings alter column tax_rate_high set default 0;

create or replace function public.pos_slab_tax_rate(p_taxable numeric)
returns numeric
language sql
stable
as $$
  select case
    when p_taxable <= coalesce(s.tax_threshold, 2599) then coalesce(s.tax_rate_low, 0)
    else coalesce(s.tax_rate_high, 0)
  end
  from (select 1) one
  left join lateral (select * from public.pos_settings limit 1) s on true;
$$;

-- Bill details: what is printed today, so nothing on the bill changes.
update public.pos_settings s
set bill_details = jsonb_build_object(
  'company_name', coalesce(nullif(btrim(i.brand_name), ''), 'STUDIO DENY'),
  'tagline', 'HIGH-CLASS STREETWEAR FLAGSHIP',
  'address', coalesce(i.address, ''),
  'city_state', '',
  'phone', coalesce(i.phone, ''),
  'email', coalesce(i.email, ''),
  'gstin', coalesce(i.gstin, ''),
  'pan', '',
  'place_of_supply', 'Andhra Pradesh (37)',
  'register_label', 'POS Register #01',
  'hsn_code', '6109.10',
  'thank_you_note', '',
  'footer_note', 'ALL SALES FINAL ON CAPSULE RELEASES · DENY POS TERMINAL #01',
  'qr_label', 'Scan for full bill',
  'invoice_title', 'TAX INVOICE',
  'terms', E'1. All sales final on limited capsule garments. Returns accepted within 7 days in unworn condition with tags.\n2. This is a computer-generated GST tax invoice issued by Studio Deny POS Terminal.',
  'signatory_label', 'Authorized Signatory',
  'show_qr', true,
  'show_barcode', true
)
from (select 1) one
left join lateral (select * from public.invoice_settings order by updated_at desc nulls last limit 1) i on true
where s.bill_details = '{}'::jsonb;

-- Bill number series: shop bills have always been SDS-YYMM-NNNN; the old
-- 'SD' value here was never used. From now on the series is this setting.
update public.pos_settings set invoice_prefix = 'SDS' where invoice_prefix = 'SD';
alter table public.pos_settings alter column invoice_prefix set default 'SDS';
alter table public.pos_settings
  add constraint pos_settings_invoice_prefix_format check (invoice_prefix ~ '^[A-Z0-9]{2,8}$'),
  add constraint pos_settings_web_invoice_prefix_format check (web_invoice_prefix ~ '^[A-Z0-9]{2,8}$');

create or replace function public.pos_assign_bill_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_series text;
begin
  select upper(btrim(invoice_prefix)) into v_series from public.pos_settings limit 1;
  new.bill_number := public.pos_next_invoice_no(coalesce(nullif(v_series, ''), 'SDS'), coalesce(new.created_at, now()));
  return new;
end;
$$;

create or replace function public.pos_assign_web_invoice_no()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_series text;
begin
  if new.status = 'DELIVERED' and new.invoice_no is null then
    select upper(btrim(web_invoice_prefix)) into v_series from public.pos_settings limit 1;
    new.invoice_no := public.pos_next_invoice_no(coalesce(nullif(v_series, ''), 'SDW'), coalesce(new.delivered_at, now()));
  end if;
  return new;
end;
$$;

commit;
