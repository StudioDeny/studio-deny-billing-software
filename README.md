# Studio Deny Billing

Live: https://studio-deny-billing-software.vercel.app

In-store billing for Studio Deny. It uses the same Supabase database as studiodeny.com, so products, prices and stock are always the same in the store and on the website. Products are created in the website admin.

**What it does**

- **New bill** – pick items by colour and size (filter by category and by size), or scan a price-tag barcode to add that size straight away; item and bill discounts (a default bill discount can be set); cash / UPI / card / other, or **SPLIT** (two parts – type one, the other is the rest); print the 80 mm (or 58 mm) slip or the A4 tax invoice.
- **GST inside the total** – the customer pays the amount after discounts (₹1,300 − ₹200 = ₹1,100) and the GST is taken out of it (taxable ₹1,048 + GST ₹52). The slab is picked from that final amount. Bills made before 4 Dec 2026 added GST on top and stay exactly as they were.
- **Card extra** – Settings → Card sets an extra % on card payments, charged only on the card part of a bill and printed as its own line (no GST on it).
- **Custom date bill** – the owner can turn on CUSTOM DATE BILL on the counter and give a bill any date and time; it is numbered in that month's series.
- **UPI** – the shop's UPI IDs are kept in Settings → UPI. At the counter the cashier picks one and the customer scans a QR with the bill amount filled in; **PAID** saves the bill, **NOT PAID** goes back to choose another way to pay. Each bill remembers which UPI ID it was paid to (shown in the app, never printed).
- **Bill QR code** – the QR on a printed bill opens that bill as a web page that looks exactly like the print. No sign-in; the phone needs internet. Voided bills are marked.
- **Bills** – shop bills and website orders; reprint, void (stock goes back), see how each bill was paid.
- **Sales audit** – store vs website, in-hand cash, UPI per UPI ID, card, discounts per staff member, and **net profit** (store sales, or minus expenses with the toggle); for today, the last 7 days, this month, **any month** or **any dates**.
- **Expenses** – what the shop spends: cause, date (now or picked), amount, mode of payment; this month and this year totals, filters by day / week / month / year / any dates. Behind the **Expenses** permission (owner has it).
- **Monthly bills** – every invoice plus the sales & GST report in one PDF, for a month or **any dates**.
- **Price tags** – pick a product; every colour × size gets its barcode (a saved SKU code like SD000123, made the first time), price and real MRP, with tags = stock. Hang tag, sticker or box label.
- **Customers**, **products & stock** (stock per colour × size, with history).
- **Settings** – everything is editable and saved in the database:
  - **Business profile** – name, tagline, address, phone, email, GSTIN, PAN printed on bills (billing's own copy; the website's invoices are not changed).
  - **Bill details** – every line on the slip and A4 invoice (thank-you line, bottom line, QR words, invoice title, line under the date, signature line, place of supply, HSN code, terms), barcode and QR on/off, with a live preview. A line left empty is not printed.
  - **Billing & tax** – shop bill series (SDS) and website invoice series (SDW), default discount %, GST slab (threshold, rate at/below, rate above). The owner can still set a custom tax % on a single bill.
  - **Customers & stock** – VIP amount, low-stock pieces.
  - **Card** – extra % on card payments (0 = none).
  - **UPI**, **Printer** (model, 80 / 58 mm paper, auto-print after payment), **Staff & roles** (add staff by username – the login is made by the database, no email is sent).

Bills already made never change: they keep their number, items, GST rate and totals.

## Bill numbers

- Shop bills: `SDS-YYMM-0001` (restarts every month)
- Website invoices: `SDW-YYMM-0001`, given when the order is delivered

The series can be changed in Settings → Billing & tax; each series counts on its own. Numbers come from the database, so there are no gaps.

## Set up

1. **Database** – run the files in `db/migrations/` in order in the Supabase SQL editor (all are already applied to the live database).
2. **App**
   ```bash
   cp .env.example .env   # VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY
   npm ci
   npm run dev            # local
   npm run build          # for hosting (dist/)
   ```
   Pushing `main` deploys to Vercel. Optional `VITE_PUBLIC_APP_URL` sets the address the bill QR codes open (by default, wherever the app is running when the bill is printed – so print from the deployed app).

## Code map

- `src/pages/` – one folder per screen; `src/pages/public/PublicBillPage.tsx` is the page the bill QR opens
- `src/api/pos.ts` – products, bills, customers, staff, stock, settings; `src/api/shop.ts` – bill details; `src/api/upi.ts` – UPI IDs; `src/api/publicBill.ts` – one bill for the QR page; `src/api/monthlyReport.ts` – GST report data
- `src/services/store.ts` – the app's shared state
- `src/utils/receiptPrinter.ts` – the slip and A4 invoice (used for printing and for the QR page); `src/utils/printBill.ts` – every print goes through it
- `db/migrations/` – database changes for billing

Developed and maintained by [AR Tech Studio](https://artechstudio.co.in).
