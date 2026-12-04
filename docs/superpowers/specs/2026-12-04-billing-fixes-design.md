# Billing fixes and new features (2026-12-04)

Nine changes the shop asked for, all inside Studio Deny billing. Bills already
made never change: they keep their numbers, items, GST and totals, and print
exactly as before.

## What was decided (with the shop)

1. **Split as a box** – a 5th box SPLIT next to UPI / CARD / CASH / OTHER. It opens
   two rows, Cash + UPI; type one amount and the other fills in the rest.
2. **GST inside the final amount** (new bills) – bill 1300, discount 200 → the
   customer pays 1100. GST is taken out of the 1100: taxable 1048 + CGST 26 +
   SGST 26 = 1100. The 5 % / high slab is picked from the 1100. Tax is rounded to
   whole rupees, as before. The owner's custom tax % works the same way (inside).
3. **Card extra %** – Settings → Card sets the % (0 = off). It is charged only on
   the card part of a bill (a split of 600 cash + 500 card adds 2 % of 500). It is a
   separate line on the bill, no GST on it: TOTAL 1100 · CARD CHARGE 2 % 22 ·
   AMOUNT PAID 1122. The card payment row records what the machine charged (base +
   extra).
4. **Size filter** – a size dropdown next to the category dropdown on the counter;
   it lists every size in the catalogue and shows products with that size in stock.
5. **Custom date bill** – a toggle next to ADD CUSTOMER GST, owner only, any date
   and time (future allowed). Everything else on the bill works as usual. The bill
   number comes from that date's month series (a November date gets the next
   SDS-2611 number).
6. **Price tags** – pick a product; every colour × size row is filled in with its
   SKU (the barcode), price and MRP. Tags per size default to the stock of that size
   and can be changed. The made-up category presets are removed.
7. **Names** – only PATRON PROFILE → MEMBER PROFILE on the counter. Sales audit
   words made simple: Cash received, Change given back, In-hand cash, Card, UPI,
   Sales before discount, Total received; headings Store / Website.
8. **Expenses** – new page right below Sales Audit, behind a new permission
   "Expenses" (owner has it; tick it for others in Staff & roles). Each expense:
   cause, date (now, or a picked date and time), amount, mode of payment (Cash, UPI,
   Card, Bank transfer, Other). Filters: Today, Week, Month, Pick month, Year, Custom
   range; totals for this month and this year.
9. **Net profit toggle** in the store part of Sales Audit (people with Expenses
   permission): off = store sales after discounts; on = that minus expenses for the
   same dates. Cash expenses do NOT change in-hand cash.

## How it is built

- Database migration `0015`: `pos_bills.tax_inclusive`, `card_charge`,
  `card_charge_pct`, `custom_date`; `pos_settings.card_charge_pct`; `pos_expenses`
  table (RLS: `has_permission('EXPENSES')`); `pos_checkout` gains
  `p_tax_inclusive`, `p_card_charge_pct`, `p_billed_at` (all optional, so an older
  open terminal keeps working exactly as before); `pos_edit_bill` keeps an
  inclusive bill inclusive. The database stays the authority for tax and card extra.
- `grand_total` is what the customer paid (includes the card extra), so payments,
  in-hand cash and totals add up. Taxable value of any bill =
  grand_total − card charge − shipping − tax (true for old bills too).
- Slip, A4 invoice, bill page, QR page and the monthly GST report show the inclusive
  layout only for inclusive bills; old bills print as before.

## Approaches considered

- Tax: keep exclusive and lower prices (rejected: the shop wants the final amount to
  be fixed) vs. GST inside the final amount (chosen).
- Card extra: computed in the app only vs. checked and computed by the database from
  Settings (chosen, so a stale screen can't save a different amount).
