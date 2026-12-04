-- db/migrations/0016_variant_sku_codes.sql
-- Price tags: every colour x size row needs a SKU for its barcode, and none
-- had one. pos_ensure_variant_skus(product) gives each row of that product
-- that has no SKU a short code - SD000001, SD000002, ... - and saves it on
-- the row, so the code never changes and scanning a tag at the billing
-- counter finds that exact colour and size. A SKU that is already there
-- (typed in the website admin, or made earlier) is never changed.
-- Only the sku column is written; stock, sizes and prices are untouched (the
-- website's stock triggers do not fire on it).
begin;

create sequence if not exists public.pos_variant_sku_seq;

create or replace function public.pos_ensure_variant_skus(p_product_slug text)
returns setof public.product_variants
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row record;
  v_code text;
begin
  if not (public.has_permission('TAGS') or public.has_permission('PRODUCTS')) then
    raise exception 'not authorized';
  end if;

  for v_row in
    select id from public.product_variants
    where product_id = p_product_slug and (sku is null or btrim(sku) = '')
    -- Within a colour, sizes in shop order (S, M, L, XL...), then the rest.
    order by color nulls first,
      case upper(btrim(coalesce(size, '')))
        when 'XXXS' then 1 when 'XXS' then 2 when 'XS' then 3 when 'S' then 4 when 'M' then 5 when 'L' then 6
        when 'XL' then 7 when 'XXL' then 8 when '2XL' then 8 when 'XXXL' then 9 when '3XL' then 9
        when '4XL' then 10 when '5XL' then 11 else 50 end,
      size, created_at, id
    for update
  loop
    loop
      v_code := 'SD' || lpad(nextval('public.pos_variant_sku_seq')::text, 6, '0');
      exit when not exists (select 1 from public.product_variants where sku = v_code);
    end loop;
    update public.product_variants set sku = v_code where id = v_row.id;
  end loop;

  return query
    select * from public.product_variants where product_id = p_product_slug order by color nulls first, created_at, id;
end;
$$;

revoke all on function public.pos_ensure_variant_skus(text) from public, anon;
grant execute on function public.pos_ensure_variant_skus(text) to authenticated;

commit;
