import { BillDetails } from '../types';
import { DbBillDetails, DbInvoiceSettings } from '../types/supabase';

// The bill details: billing's own copy of everything printed on a bill,
// kept in pos_settings.bill_details and changed in Settings (Business
// profile + Bill details). The website's Invoice settings are not touched.
//
// A line never saved prints what Studio Deny bills have always printed, so
// a bill reprinted today looks the same as when it was first printed. A
// line saved empty is left off the bill. The shop's name, address and
// GSTIN fall back to the website's Invoice settings until saved here;
// phone and email were never printed, so they start empty - nothing is
// made up.

export const BILL_DEFAULTS = {
  companyName: 'STUDIO DENY',
  tagline: 'HIGH-CLASS STREETWEAR FLAGSHIP',
  placeOfSupply: 'Andhra Pradesh (37)',
  registerLabel: 'POS Register #01',
  hsnCode: '6109.10',
  thankYou: '',
  footer: 'ALL SALES FINAL ON CAPSULE RELEASES · DENY POS TERMINAL #01',
  qrLabel: 'Scan for full bill',
  invoiceTitle: 'TAX INVOICE',
  terms:
    '1. All sales final on limited capsule garments. Returns accepted within 7 days in unworn condition with tags.\n' +
    '2. This is a computer-generated GST tax invoice issued by Studio Deny POS Terminal.',
  signatory: 'Authorized Signatory',
};

export function billDetailsFromDb(db: DbBillDetails | null | undefined, website?: Partial<DbInvoiceSettings> | null): BillDetails {
  const d = db || {};
  const web = website || {};
  return {
    companyName: d.company_name || web.brand_name || BILL_DEFAULTS.companyName,
    tagline: d.tagline ?? BILL_DEFAULTS.tagline,
    address: d.address ?? web.address ?? '',
    cityState: d.city_state ?? '',
    phone: d.phone ?? '',
    email: d.email ?? '',
    gstin: d.gstin ?? web.gstin ?? '',
    pan: d.pan ?? '',
    placeOfSupply: d.place_of_supply ?? BILL_DEFAULTS.placeOfSupply,
    registerLabel: d.register_label ?? BILL_DEFAULTS.registerLabel,
    hsnCode: d.hsn_code ?? BILL_DEFAULTS.hsnCode,
    thankYou: d.thank_you_note ?? BILL_DEFAULTS.thankYou,
    footer: d.footer_note ?? BILL_DEFAULTS.footer,
    qrLabel: d.qr_label ?? BILL_DEFAULTS.qrLabel,
    invoiceTitle: d.invoice_title ?? BILL_DEFAULTS.invoiceTitle,
    terms: d.terms ?? BILL_DEFAULTS.terms,
    signatory: d.signatory_label ?? BILL_DEFAULTS.signatory,
    showQr: d.show_qr ?? true,
    showBarcode: d.show_barcode ?? true,
  };
}

// Saved trimmed. An emptied line is saved as '' so it stays off the bill.
export function billDetailsToDb(b: BillDetails): DbBillDetails {
  const t = (v: string) => (v || '').trim();
  return {
    company_name: t(b.companyName),
    tagline: t(b.tagline),
    address: t(b.address),
    city_state: t(b.cityState),
    phone: t(b.phone),
    email: t(b.email),
    gstin: t(b.gstin).toUpperCase(),
    pan: t(b.pan).toUpperCase(),
    place_of_supply: t(b.placeOfSupply),
    register_label: t(b.registerLabel),
    hsn_code: t(b.hsnCode),
    thank_you_note: t(b.thankYou),
    footer_note: t(b.footer),
    qr_label: t(b.qrLabel),
    invoice_title: t(b.invoiceTitle),
    terms: (b.terms || '').replace(/\s+$/, ''),
    signatory_label: t(b.signatory),
    show_qr: !!b.showQr,
    show_barcode: !!b.showBarcode,
  };
}
