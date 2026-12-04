import { CommerceSettings, Order } from '../types';
import { PrintableReceiptData, printTaxInvoice, printThermalReceipt } from './receiptPrinter';

// The shop's part of every printed bill, straight from Settings (Business
// profile + Bill details). taxRate is the rate this bill was actually charged.
export function shopPrintSettings(
  settings: CommerceSettings,
  taxRate: number
): NonNullable<PrintableReceiptData['storeSettings']> {
  const b = settings.bill;
  return {
    storeName: b.companyName,
    tagline: b.tagline,
    address: b.address,
    cityState: b.cityState,
    phone: b.phone,
    email: b.email,
    gstin: b.gstin,
    pan: b.pan,
    taxRate,
    placeOfSupply: b.placeOfSupply,
    registerLabel: b.registerLabel,
    hsnCode: b.hsnCode,
    thankYou: b.thankYou,
    footer: b.footer,
    qrLabel: b.qrLabel,
    invoiceTitle: b.invoiceTitle,
    terms: b.terms,
    signatory: b.signatory,
    showQr: b.showQr,
    showBarcode: b.showBarcode,
    paperWidth: settings.paperWidth,
  };
}

// Every place that prints a shop bill builds the print the same way: the
// bill's own items, amounts, payments and tax rate, plus the shop's lines.
export function receiptDataFor(bill: Order, settings: CommerceSettings): PrintableReceiptData {
  return {
    // Its QR code opens this bill online (see utils/billQr.ts).
    billId: bill.id,
    orderNumber: bill.orderNumber,
    createdAt: bill.createdAt,
    customerName: bill.customerName,
    customerPhone: bill.customerPhone,
    customerEmail: bill.customerEmail,
    customerGstin: bill.customerGstin,
    items: bill.items,
    subtotal: bill.subtotal,
    discount: bill.discount,
    discountReason: bill.discountReason,
    discountPercent: bill.discountPercent,
    taxAmount: bill.taxAmount,
    grandTotal: bill.grandTotal,
    taxInclusive: bill.taxInclusive,
    cardCharge: bill.cardCharge,
    cardChargePct: bill.cardChargePct,
    paymentMethod: bill.paymentMethod,
    paymentSplits: bill.paymentSplits,
    changeAmount: bill.changeAmount,
    // Always the rate this bill was actually charged, never today's settings.
    storeSettings: shopPrintSettings(settings, bill.taxRate ?? 0),
  };
}

export function printBill(bill: Order, settings: CommerceSettings, kind: 'SLIP' | 'TAX_INVOICE'): Promise<boolean> {
  const data = receiptDataFor(bill, settings);
  return kind === 'SLIP' ? printThermalReceipt(data) : printTaxInvoice(data);
}
