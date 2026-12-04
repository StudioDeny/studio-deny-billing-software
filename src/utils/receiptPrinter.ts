import JsBarcode from 'jsbarcode';
import { variantLabel } from './singleItem';
import { formatINR } from './formatters';
import { billPageUrl, billQrSvg, textQrSvg } from './billQr';
import { BILL_DEFAULTS } from '../api/shop';

// The 80 mm (or 58 mm) slip and the A4 tax invoice are each built as one
// HTML document by one function, used for printing and for the page the
// bill's QR code opens - so the screen and the paper always match. Every
// line of shop text comes from Settings (Business profile + Bill details);
// a line left empty there is not printed.

export interface PrintableReceiptData {
  // The saved bill's id: its QR code opens this bill online. Without it
  // (the printer test) the QR carries the bill as text.
  billId?: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  customerGstin?: string;
  shippingAddress?: {
    street?: string;
    city?: string;
    state?: string;
    pincode?: string;
    country?: string;
  };
  items: Array<{
    name: string;
    variantName?: string;
    size?: string;
    color?: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  subtotal: number;
  discount: number;
  discountReason?: string;
  discountPercent?: number;
  taxAmount: number;
  // What the customer paid (card extra included).
  grandTotal: number;
  // true = GST is inside the amount (bills from 2026-12-04 on): the bill
  // prints the taxable value. Old bills print exactly as before.
  taxInclusive?: boolean;
  // Card extra (Settings -> Card) on the card part, inside grandTotal.
  cardCharge?: number;
  cardChargePct?: number;
  paymentMethod: string;
  paymentSplits?: Array<{
    method: string;
    amount: number;
  }>;
  changeAmount?: number;
  storeSettings?: {
    storeName?: string;
    tagline?: string;
    address?: string;
    cityState?: string;
    phone?: string;
    email?: string;
    gstin?: string;
    pan?: string;
    taxRate?: number;
    placeOfSupply?: string;
    registerLabel?: string;
    hsnCode?: string;
    thankYou?: string;
    footer?: string;
    qrLabel?: string;
    invoiceTitle?: string;
    terms?: string;
    signatory?: string;
    showQr?: boolean;
    showBarcode?: boolean;
    paperWidth?: '80MM' | '58MM';
  };
}

// The amounts under the items: the bill total before any card extra, and
// the taxable value when GST is inside it.
function billSums(data: PrintableReceiptData) {
  const cardExtra = Math.max(0, data.cardCharge || 0);
  const billTotal = data.grandTotal - cardExtra;
  return { cardExtra, billTotal, taxable: billTotal - data.taxAmount };
}

const pctText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ''));

// Shop text is typed in Settings, so it is escaped before going into HTML.
function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// The shop's lines with what Studio Deny bills have always printed when a
// line was never set (undefined); a line set to '' is left off.
function shopLines(data: PrintableReceiptData) {
  const st = data.storeSettings || {};
  const pick = (v: string | undefined, fallback: string) => (v === undefined ? fallback : v);
  return {
    storeName: st.storeName || BILL_DEFAULTS.companyName,
    tagline: pick(st.tagline, BILL_DEFAULTS.tagline),
    address: st.address || '',
    cityState: st.cityState || '',
    phone: st.phone || '',
    email: st.email || '',
    gstin: st.gstin || '',
    pan: st.pan || '',
    taxRate: st.taxRate ?? 0,
    placeOfSupply: pick(st.placeOfSupply, BILL_DEFAULTS.placeOfSupply),
    registerLabel: pick(st.registerLabel, BILL_DEFAULTS.registerLabel),
    hsnCode: pick(st.hsnCode, BILL_DEFAULTS.hsnCode),
    thankYou: pick(st.thankYou, BILL_DEFAULTS.thankYou),
    footer: pick(st.footer, BILL_DEFAULTS.footer),
    qrLabel: pick(st.qrLabel, BILL_DEFAULTS.qrLabel),
    invoiceTitle: pick(st.invoiceTitle, BILL_DEFAULTS.invoiceTitle),
    terms: pick(st.terms, BILL_DEFAULTS.terms),
    signatory: pick(st.signatory, BILL_DEFAULTS.signatory),
    showQr: st.showQr !== false,
    showBarcode: st.showBarcode !== false,
    narrow: st.paperWidth === '58MM',
  };
}

/**
 * Generates a real, scannable CODE128 barcode as inline SVG markup for the
 * given code (encodes the actual order number - not a decorative pattern).
 */
function getVectorBarcodeSvg(code: string, displayWidth = 180): string {
  const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const displayHeight = 32;
  try {
    JsBarcode(svgEl, code, {
      format: 'CODE128',
      width: 2,
      height: displayHeight,
      displayValue: false,
      margin: 0,
    });
    // JsBarcode sizes the SVG to the barcode's natural pixel width - for a
    // long order number that's often wider than the 180px slot on the
    // receipt, which is what was pushing it out of its box. Pin a viewBox
    // to that natural size, then force the display width/height back down
    // so it scales to fit instead of overflowing.
    const naturalWidth = parseFloat(svgEl.getAttribute('width') || String(displayWidth));
    const naturalHeight = parseFloat(svgEl.getAttribute('height') || String(displayHeight));
    svgEl.setAttribute('viewBox', `0 0 ${naturalWidth} ${naturalHeight}`);
    svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svgEl.setAttribute('width', String(displayWidth));
    svgEl.setAttribute('height', String(displayHeight));
  } catch {
    return `
      <div style="font-family: monospace; font-size: 10px; letter-spacing: 3px; font-weight: 700; color: #000000; margin-top: 3px; text-align: center;">${code}</div>
    `;
  }

  const barcodeMarkup = new XMLSerializer().serializeToString(svgEl);

  return `
    <div style="text-align: center; margin: 8px 0 4px;">
      <div style="display: inline-block; width: ${displayWidth}px; max-width: 100%;">${barcodeMarkup}</div>
      <div style="font-family: monospace; font-size: 10px; letter-spacing: 3px; font-weight: 700; color: #000000; margin-top: 3px;">${code}</div>
    </div>
  `;
}

// The bill's QR (see utils/billQr.ts): opens this bill's page; for the
// printer test (no bill id) it carries the bill as text.
function getBillQrHtml(data: PrintableReceiptData, sizePx: number, kind: 'slip' | 'a4'): string {
  const shop = shopLines(data);
  if (!shop.showQr) return '';
  const svg = data.billId
    ? textQrSvg(billPageUrl(data.billId, kind), sizePx)
    : billQrSvg(
        {
          ...data,
          taxRate: data.storeSettings?.taxRate,
          storeName: data.storeSettings?.storeName,
          gstin: data.storeSettings?.gstin,
        },
        sizePx
      );
  if (!svg) return '';
  return `
    <div style="text-align: center; margin: 6px 0 2px;">
      <div style="display: inline-block;">${svg}</div>
      ${shop.qrLabel ? `<div style="font-family: monospace; font-size: 9px; color: #333333; text-transform: uppercase;">${esc(shop.qrLabel)}</div>` : ''}
    </div>
  `;
}

// Prints one finished HTML document through a hidden frame.
function printHtmlDocument(html: string): Promise<boolean> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      resolve(false);
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    // Trigger print
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        resolve(true);
      } catch (err) {
        console.error('Iframe print error:', err);
        window.print();
        resolve(true);
      } finally {
        setTimeout(() => {
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe);
          }
        }, 3000);
      }
    }, 250);
  });
}

/**
 * 1. 80mm THERMAL RECEIPT PRINTER ENGINE
 * Optimized for standard 80mm POS Roll Thermal Printers (Epson, Star, Munbyn, POS-80)
 * Also renders cleanly when printed or saved as PDF without any dashed boxes or color fringing.
 */
export function printThermalReceipt(data: PrintableReceiptData): Promise<boolean> {
  return printHtmlDocument(thermalReceiptHtml(data));
}

export function thermalReceiptHtml(data: PrintableReceiptData): string {
    const shop = shopLines(data);
    const sums = billSums(data);
    // 58 mm paper: the same slip, narrower, with slightly smaller type.
    const pageWidth = shop.narrow ? 58 : 80;
    const slipWidth = shop.narrow ? 50 : 72;
    const zoom = shop.narrow ? 0.86 : 1;
    const codeWidth = shop.narrow ? 150 : 180;
    const qrSize = shop.narrow ? 140 : 180;

    const itemsHtml = data.items
      .map(
        (item) => `
        <div class="item-row">
          <div class="item-info">
            <div class="item-name">${esc(item.name)}</div>
            <div class="item-meta">${variantLabel(item.size, item.color) ? variantLabel(item.size, item.color) + ' ' : ''}× ${item.quantity} @ ${formatINR(item.unitPrice)}</div>
          </div>
          <div class="item-total">${formatINR(item.total)}</div>
        </div>
      `
      )
      .join('');

    const tenderHtml =
      data.paymentSplits && data.paymentSplits.length > 0
        ? data.paymentSplits
            .map(
              (s) => `
          <div class="flex justify-between meta-line">
            <span class="label">${esc(s.method)}:</span>
            <span class="font-bold">${formatINR(s.amount)}</span>
          </div>
        `
            )
            .join('')
        : `
          <div class="flex justify-between meta-line">
            <span class="label">${esc(data.paymentMethod)}:</span>
            <span class="font-bold">${formatINR(data.grandTotal)}</span>
          </div>
        `;

    const changeHtml =
      data.changeAmount && data.changeAmount > 0
        ? `
        <div class="flex justify-between meta-line" style="font-weight: 700; margin-top: 3px;">
          <span class="label">CHANGE RETURNED:</span>
          <span class="font-bold">${formatINR(data.changeAmount)}</span>
        </div>
      `
        : '';

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Receipt - ${esc(data.orderNumber)}</title>
          <style>
            @page {
              size: ${pageWidth}mm auto;
              margin: 0;
            }
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            html, body {
              width: ${pageWidth}mm;
              max-width: 100%;
              margin: 0 auto;
              padding: 0;
              background: #ffffff !important;
              color: #000000 !important;
              font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, monospace;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            body {
              display: flex;
              justify-content: center;
              align-items: flex-start;
              padding: 4mm 0 8mm;
            }
            .receipt {
              width: ${slipWidth}mm;
              max-width: ${slipWidth + 2}mm;
              zoom: ${zoom};
              margin: 0 auto;
              padding: 0 1mm;
              background: #ffffff;
              border: none !important;
              box-shadow: none !important;
            }
            .text-center { text-align: center; }
            .text-left { text-align: left; }
            .text-right { text-align: right; }
            .font-bold { font-weight: 700; }
            .font-black { font-weight: 900; }
            .uppercase { text-transform: uppercase; }
            
            .brand-title {
              font-size: 20px;
              font-weight: 900;
              letter-spacing: -0.5px;
              line-height: 1.1;
              color: #000000;
            }
            .brand-subtitle {
              font-size: 9px;
              font-weight: 700;
              letter-spacing: 1.2px;
              text-transform: uppercase;
              color: #333333;
              margin-top: 2px;
            }
            .store-address {
              font-size: 8.5px;
              color: #555555;
              margin-top: 2px;
              line-height: 1.3;
            }
            
            .divider {
              border-bottom: 2px solid #000000;
              margin: 8px 0;
            }
            .divider-dashed {
              border-bottom: 1px dashed #777777;
              margin: 8px 0;
            }
            
            .flex {
              display: flex;
            }
            .justify-between {
              justify-content: space-between;
            }
            .items-start {
              align-items: flex-start;
            }
            
            .meta-line {
              font-size: 10.5px;
              margin-bottom: 3px;
              color: #000000;
            }
            .meta-line .label {
              color: #555555;
              font-weight: 600;
            }
            
            .items-container {
              margin: 6px 0;
            }
            .item-row {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              margin-bottom: 6px;
            }
            .item-info {
              flex: 1;
              padding-right: 6px;
            }
            .item-name {
              font-size: 11px;
              font-weight: 700;
              color: #000000;
              line-height: 1.25;
            }
            .item-meta {
              font-size: 9.5px;
              color: #555555;
              margin-top: 1px;
            }
            .item-total {
              font-size: 11px;
              font-weight: 700;
              white-space: nowrap;
              color: #000000;
            }
            
            .totals-container {
              margin: 6px 0;
            }
            .grand-total {
              font-size: 15px;
              font-weight: 900;
              padding-top: 5px;
              border-top: 2px solid #000000;
              margin-top: 5px;
              color: #000000;
            }
            
            .barcode-wrap {
              text-align: center;
              margin: 10px 0 4px;
              padding-top: 6px;
              border-top: 1px solid #000000;
            }
            .policy-footer {
              font-size: 8px;
              color: #666666;
              text-transform: uppercase;
              letter-spacing: 0.6px;
              margin-top: 4px;
              line-height: 1.3;
              text-align: center;
            }
          </style>
        </head>
        <body>
          <div class="receipt">
            <!-- Brand Header -->
            <div class="text-center">
              <div class="brand-title">${esc(shop.storeName)}</div>
              ${shop.tagline ? `<div class="brand-subtitle">${esc(shop.tagline)}</div>` : ''}
              ${shop.address ? `<div class="store-address">${esc(shop.address)}</div>` : ''}
              ${shop.cityState ? `<div class="store-address">${esc(shop.cityState)}</div>` : ''}
              ${shop.phone || shop.email ? `<div class="store-address">${[shop.phone, shop.email].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
              ${shop.gstin ? `<div class="store-address">GSTIN: ${esc(shop.gstin)}</div>` : ''}
            </div>

            <div class="divider"></div>

            <!-- Receipt Metadata -->
            <div class="meta-line flex justify-between">
              <span class="label">INVOICE #:</span>
              <span class="font-bold">${esc(data.orderNumber)}</span>
            </div>
            <div class="meta-line flex justify-between">
              <span class="label">TIMESTAMP:</span>
              <span>${esc(data.createdAt)}</span>
            </div>
            <div class="meta-line flex justify-between">
              <span class="label">PATRON:</span>
              <span class="font-bold">${esc(data.customerName)}</span>
            </div>
            ${
              data.customerPhone
                ? `
            <div class="meta-line flex justify-between">
              <span class="label">PHONE:</span>
              <span>${esc(data.customerPhone)}</span>
            </div>
            `
                : ''
            }
            ${
              data.customerGstin
                ? `
            <div class="meta-line flex justify-between">
              <span class="label">CUST GSTIN:</span>
              <span class="font-bold">${esc(data.customerGstin)}</span>
            </div>
            `
                : ''
            }

            <div class="divider-dashed"></div>

            <!-- Line Items -->
            <div class="items-container">
              ${itemsHtml}
            </div>

            <div class="divider-dashed"></div>

            <!-- Totals -->
            <div class="totals-container">
              <div class="meta-line flex justify-between">
                <span class="label">SUBTOTAL:</span>
                <span>${formatINR(data.subtotal)}</span>
              </div>
              ${
                data.discount > 0
                  ? `
              <div class="meta-line flex justify-between">
                <span class="label">DISCOUNT${data.discountReason ? ` (${esc(data.discountReason)})` : ''}:</span>
                <span class="font-bold">-${formatINR(data.discount)}</span>
              </div>
              `
                  : ''
              }
              ${
                data.taxInclusive
                  ? `
              <div class="meta-line flex justify-between">
                <span class="label">TAXABLE VALUE:</span>
                <span>${formatINR(sums.taxable)}</span>
              </div>`
                  : ''
              }
              <div class="meta-line flex justify-between">
                <span class="label">GST${data.taxInclusive ? ' INCL.' : ''} (${shop.taxRate}%):</span>
                <span>${formatINR(data.taxAmount)}</span>
              </div>
              ${
                sums.cardExtra > 0
                  ? `
              <div class="meta-line flex justify-between" style="border-top: 1px dashed #000; padding-top: 3px; margin-top: 3px;">
                <span class="label">TOTAL:</span>
                <span class="font-bold">${formatINR(sums.billTotal)}</span>
              </div>
              <div class="meta-line flex justify-between">
                <span class="label">CARD EXTRA (${pctText(data.cardChargePct || 0)}%):</span>
                <span>+${formatINR(sums.cardExtra)}</span>
              </div>`
                  : ''
              }
              <div class="grand-total flex justify-between">
                <span>TOTAL PAID:</span>
                <span>${formatINR(data.grandTotal)}</span>
              </div>
            </div>

            <div class="divider-dashed"></div>

            <!-- Tender Breakdown -->
            <div>
              <div class="meta-line font-bold uppercase" style="color: #000; margin-bottom: 4px;">TENDER METHOD:</div>
              ${tenderHtml}
              ${changeHtml}
            </div>

            ${shop.thankYou ? `<div class="policy-footer" style="margin-top: 8px; font-size: 9px; font-weight: 700; color: #000000;">${esc(shop.thankYou)}</div>` : ''}

            <!-- Authentic Vector Barcode -->
            <div class="barcode-wrap">
              ${shop.showBarcode ? getVectorBarcodeSvg(data.orderNumber, codeWidth) : ''}
              ${getBillQrHtml(data, qrSize, 'slip')}
              ${shop.footer ? `<div class="policy-footer">${esc(shop.footer)}</div>` : ''}
            </div>
          </div>
        </body>
      </html>
    `;
}

/**
 * 2. FULL A4 LUXURY GST TAX INVOICE PRINTER ENGINE
 * Optimized for standard A4 desktop printers and "Save as PDF"
 * Gorgeous Studio Deny editorial streetwear aesthetics with full GST compliance,
 * tables, HSN codes, authorized signatory, and clean margins.
 */
export function printTaxInvoice(data: PrintableReceiptData): Promise<boolean> {
  return printHtmlDocument(taxInvoiceHtml(data));
}

export function taxInvoiceHtml(data: PrintableReceiptData): string {
    const shop = shopLines(data);
    const sums = billSums(data);
    const termLines = shop.terms.split('\n').map((l) => l.trim()).filter(Boolean);

    const itemsRows = data.items
      .map(
        (item, index) => `
        <tr style="border-bottom: 1px solid #E5E5E7;">
          <td style="padding: 10px 8px; font-weight: 600; color: #0A0A0A;">
            ${index + 1}. ${esc(item.name)}
          </td>
          <td style="padding: 10px 8px; font-size: 11px; color: #555555;">
            ${variantLabel(item.size, item.color) || '—'}
          </td>
          <td style="padding: 10px 8px; font-size: 11px; color: #777777;">
            ${esc(shop.hsnCode) || '—'}
          </td>
          <td style="padding: 10px 8px; text-align: center; font-weight: 600;">
            ${item.quantity}
          </td>
          <td style="padding: 10px 8px; text-align: right; color: #444444;">
            ${formatINR(item.unitPrice)}
          </td>
          <td style="padding: 10px 8px; text-align: right; font-weight: 700; color: #0A0A0A;">
            ${formatINR(item.total)}
          </td>
        </tr>
      `
      )
      .join('');

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=860">
          <title>Tax Invoice - ${esc(data.orderNumber)}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 14mm 16mm;
            }
            * {
              box-sizing: border-box;
              margin: 0;
              padding: 0;
            }
            body {
              background: #ffffff !important;
              color: #0A0A0A !important;
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, monospace;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              line-height: 1.4;
            }
            .invoice-box {
              max-width: 800px;
              margin: 0 auto;
            }
            .header-flex {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              border-bottom: 2px solid #0A0A0A;
              padding-bottom: 20px;
              margin-bottom: 20px;
            }
            .brand-name {
              font-size: 28px;
              font-weight: 900;
              letter-spacing: -1px;
              color: #0A0A0A;
            }
            .brand-sub {
              font-size: 10px;
              font-weight: 700;
              letter-spacing: 2px;
              color: #555555;
              text-transform: uppercase;
              margin-top: 2px;
            }
            .store-info {
              font-size: 11px;
              color: #555555;
              margin-top: 8px;
              line-height: 1.4;
            }
            .invoice-badge {
              display: inline-block;
              background: #0A0A0A;
              color: #ffffff;
              font-size: 11px;
              font-weight: 800;
              letter-spacing: 1.5px;
              padding: 4px 10px;
              text-transform: uppercase;
            }
            .invoice-number {
              font-size: 20px;
              font-weight: 900;
              margin-top: 6px;
              color: #0A0A0A;
            }
            .invoice-date {
              font-size: 11px;
              color: #666666;
              margin-top: 3px;
            }
            .grid-2 {
              display: flex;
              gap: 16px;
              margin-bottom: 24px;
            }
            .info-card {
              flex: 1;
              background: #F9F9FB;
              border: 1px solid #E5E5E7;
              padding: 14px 16px;
            }
            .card-title {
              font-size: 10px;
              font-weight: 800;
              letter-spacing: 1px;
              text-transform: uppercase;
              color: #777777;
              margin-bottom: 6px;
            }
            .card-name {
              font-size: 14px;
              font-weight: 800;
              color: #0A0A0A;
            }
            .card-detail {
              font-size: 11px;
              color: #555555;
              margin-top: 2px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              margin-bottom: 24px;
              font-size: 12px;
            }
            th {
              background: #F1F1F3;
              border-top: 1px solid #0A0A0A;
              border-bottom: 2px solid #0A0A0A;
              padding: 8px;
              font-size: 10px;
              font-weight: 800;
              letter-spacing: 0.8px;
              text-transform: uppercase;
              color: #444444;
            }
            .ledger-flex {
              display: flex;
              justify-content: flex-end;
              margin-bottom: 24px;
            }
            .ledger-box {
              width: 320px;
            }
            .ledger-row {
              display: flex;
              justify-content: space-between;
              padding: 4px 0;
              font-size: 12px;
              color: #555555;
            }
            .ledger-row.total {
              border-top: 2px solid #0A0A0A;
              margin-top: 8px;
              padding-top: 8px;
              font-size: 18px;
              font-weight: 900;
              color: #0A0A0A;
            }
            .footer-notes {
              border-top: 1px solid #E5E5E7;
              padding-top: 16px;
              display: flex;
              justify-content: space-between;
              align-items: flex-end;
              font-size: 10.5px;
              color: #666666;
            }
            .signature-box {
              text-align: center;
              width: 200px;
              border-top: 1px solid #0A0A0A;
              padding-top: 6px;
              font-weight: 700;
              font-size: 11px;
              color: #0A0A0A;
            }
          </style>
        </head>
        <body>
          <div class="invoice-box">
            <!-- Header -->
            <div class="header-flex">
              <div>
                <div class="brand-name">${esc(shop.storeName)}</div>
                ${shop.tagline ? `<div class="brand-sub">${esc(shop.tagline)}</div>` : ''}
                <div class="store-info">
                  ${shop.address ? `<div>${esc(shop.address)}</div>` : ''}
                  ${shop.cityState ? `<div>${esc(shop.cityState)}</div>` : ''}
                  ${shop.phone || shop.email ? `<div>${[shop.phone, shop.email].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
                  ${
                    shop.gstin || shop.pan
                      ? `<div>${shop.gstin ? `GSTIN: ${esc(shop.gstin)}` : ''}${shop.gstin && shop.pan ? ' · ' : ''}${
                          shop.pan ? `PAN: ${esc(shop.pan)}` : ''
                        }</div>`
                      : ''
                  }
                </div>
              </div>

              <div style="text-align: right;">
                ${shop.invoiceTitle ? `<div class="invoice-badge">${esc(shop.invoiceTitle)}</div>` : ''}
                <div class="invoice-number">${esc(data.orderNumber)}</div>
                <div class="invoice-date">Date: ${esc(data.createdAt)}</div>
                ${shop.registerLabel ? `<div class="invoice-date">${esc(shop.registerLabel)}</div>` : ''}
              </div>
            </div>

            <!-- Patron & Shipping Details -->
            <div class="grid-2">
              <div class="info-card">
                <div class="card-title">BILLED TO (PATRON)</div>
                <div class="card-name">${esc(data.customerName)}</div>
                <div class="card-detail">Phone: ${esc(data.customerPhone || 'N/A')}</div>
                <div class="card-detail">Email: ${esc(data.customerEmail || 'walkin@studiodeny.com')}</div>
                ${data.customerGstin ? `<div class="card-detail"><b>GSTIN: ${esc(data.customerGstin)}</b></div>` : ''}
                ${shop.placeOfSupply ? `<div class="card-detail">Place of Supply: ${esc(shop.placeOfSupply)}</div>` : ''}
              </div>

              <div class="info-card">
                <div class="card-title">PAYMENT & SETTLEMENT</div>
                <div class="card-name" style="color: #0A0A0A;">${esc(data.paymentMethod)}</div>
                <div class="card-detail">Status: PAID IN FULL</div>
                <div class="card-detail">Tender: ${
                  data.paymentSplits && data.paymentSplits.length > 0
                    ? data.paymentSplits.map((s) => `${s.method}: ${formatINR(s.amount)}`).join(', ')
                    : `${data.paymentMethod}: ${formatINR(data.grandTotal)}`
                }</div>
                ${
                  data.changeAmount && data.changeAmount > 0
                    ? `<div class="card-detail" style="font-weight: 700; color: #0A0A0A;">Change Returned: ${formatINR(data.changeAmount)}</div>`
                    : ''
                }
              </div>
            </div>

            <!-- Garment Items Table -->
            <table>
              <thead>
                <tr>
                  <th style="text-align: left;">GARMENT DESCRIPTION</th>
                  <th style="text-align: left;">SIZE / COLOR</th>
                  <th style="text-align: left;">HSN</th>
                  <th style="text-align: center;">QTY</th>
                  <th style="text-align: right;">RATE</th>
                  <th style="text-align: right;">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRows}
              </tbody>
            </table>

            <!-- Ledger Summary -->
            <div class="ledger-flex">
              <div class="ledger-box">
                <div class="ledger-row">
                  <span>Subtotal:</span>
                  <span style="font-weight: 600; color: #0A0A0A;">${formatINR(data.subtotal)}</span>
                </div>
                ${
                  data.discount > 0
                    ? `
                <div class="ledger-row" style="color: #059669;">
                  <span>Discount${data.discountReason ? ` (${esc(data.discountReason)})` : ''}:</span>
                  <span style="font-weight: 700;">-${formatINR(data.discount)}</span>
                </div>
                `
                    : ''
                }
                ${
                  data.taxInclusive
                    ? `
                <div class="ledger-row">
                  <span>Taxable value:</span>
                  <span style="font-weight: 600; color: #0A0A0A;">${formatINR(sums.taxable)}</span>
                </div>`
                    : ''
                }
                <div class="ledger-row">
                  <span>CGST (${shop.taxRate / 2}%)${data.taxInclusive ? ' incl.' : ''}:</span>
                  <span>${formatINR(data.taxAmount / 2)}</span>
                </div>
                <div class="ledger-row">
                  <span>SGST (${shop.taxRate / 2}%)${data.taxInclusive ? ' incl.' : ''}:</span>
                  <span>${formatINR(data.taxAmount / 2)}</span>
                </div>
                ${
                  sums.cardExtra > 0
                    ? `
                <div class="ledger-row" style="border-top: 1px solid #E5E5E7; margin-top: 4px; padding-top: 6px;">
                  <span>Total:</span>
                  <span style="font-weight: 700; color: #0A0A0A;">${formatINR(sums.billTotal)}</span>
                </div>
                <div class="ledger-row">
                  <span>Card extra (${pctText(data.cardChargePct || 0)}%):</span>
                  <span>+${formatINR(sums.cardExtra)}</span>
                </div>`
                    : ''
                }
                <div class="ledger-row total">
                  <span>TOTAL PAID:</span>
                  <span>${formatINR(data.grandTotal)}</span>
                </div>
              </div>
            </div>

            <!-- Footer Notes & Signature -->
            <div class="footer-notes">
              <div style="max-width: 440px;">
                ${termLines.length > 0 ? '<div style="font-weight: 700; text-transform: uppercase; margin-bottom: 2px;">TERMS & CONDITIONS:</div>' : ''}
                ${termLines.map((line) => `<div>${esc(line)}</div>`).join('')}
                ${shop.thankYou ? `<div style="margin-top: 6px; font-weight: 700; color: #0A0A0A;">${esc(shop.thankYou)}</div>` : ''}
                <div style="margin-top: 8px; display: flex; align-items: center; gap: 16px;">
                  ${shop.showBarcode ? getVectorBarcodeSvg(data.orderNumber) : ''}
                  ${getBillQrHtml(data, 110, 'a4')}
                </div>
              </div>

              <div style="text-align: right;">
                <div style="height: 48px;"></div>
                <div class="signature-box">
                  FOR ${esc(shop.storeName.toUpperCase())}<br>
                  ${shop.signatory ? `<span style="font-size: 9px; font-weight: 400; color: #666666;">${esc(shop.signatory)}</span>` : ''}
                </div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;
}
