import { CommerceSettings } from '../types';

// Mirrors public.pos_slab_tax_rate() in the database, which is authoritative -
// this copy only drives the live preview on screen before the bill is saved.
export function slabTaxRate(
  taxableAmount: number,
  settings: Pick<CommerceSettings, 'taxThreshold' | 'taxRateLow' | 'taxRateHigh'>
): number {
  return taxableAmount <= settings.taxThreshold ? settings.taxRateLow : settings.taxRateHigh;
}

export function taxFor(taxableAmount: number, rate: number): number {
  return Math.round((taxableAmount * rate) / 100);
}

// Intra-state supply splits evenly into CGST + SGST; half of an odd paisa
// goes to CGST so the two always add back up to the whole tax.
export function splitCgstSgst(taxAmount: number): { cgst: number; sgst: number } {
  const cgst = Math.round((taxAmount / 2) * 100) / 100;
  return { cgst, sgst: Math.round((taxAmount - cgst) * 100) / 100 };
}

export function formatRate(rate: number): string {
  return Number.isInteger(rate) ? String(rate) : rate.toFixed(2).replace(/0+$/, '');
}

// GST inside an amount the customer pays (every bill from 2026-12-04 on):
// 1100 at 5 % -> GST 52, taxable value 1048. Mirrors pos_checkout
// (db/migrations/0015), which is authoritative. Whole rupees, as before.
export function taxInside(amount: number, rate: number): number {
  if (amount <= 0 || rate <= 0) return 0;
  return Math.round((amount * rate) / (100 + rate) + 1e-9);
}

// Card extra on one card payment (Settings -> Card), whole rupees - the
// database adds the same to each card row.
export function cardExtraFor(cardPart: number, pct: number): number {
  if (cardPart <= 0 || pct <= 0) return 0;
  return Math.round((cardPart * pct) / 100 + 1e-9);
}

type BillAmounts = {
  subtotal: number;
  discount: number;
  taxAmount: number;
  grandTotal: number;
  shippingFee?: number;
  cardCharge?: number;
  taxInclusive?: boolean;
};

// The bill's own total, before any card extra: what TOTAL prints.
export function billAmountBeforeCardExtra(b: BillAmounts): number {
  return b.grandTotal - (b.cardCharge || 0);
}

// Taxable value of any bill. Old bills added GST on top (subtotal - discount);
// new ones have it inside the amount.
export function billTaxableValue(b: BillAmounts): number {
  return b.taxInclusive
    ? b.grandTotal - (b.cardCharge || 0) - (b.shippingFee || 0) - b.taxAmount
    : b.subtotal - b.discount;
}
