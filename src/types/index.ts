export type PaymentMethod = 'UPI' | 'CARD' | 'CASH' | 'OTHER' | 'SPLIT' | 'COD' | 'BANK' | 'RAZORPAY';

export interface PaymentSplit {
  id: string;
  method: 'CASH' | 'UPI' | 'CARD' | 'OTHER';
  amount: number;
  tendered?: number;
  change?: number;
  // The shop UPI ID a UPI payment went to (Settings -> UPI). App only, never printed.
  upiAccount?: string;
}

export type PaymentStatus = 'PAID' | 'PENDING' | 'REFUNDED' | 'FAILED';

export type FulfillmentStatus =
  | 'UNFULFILLED'
  | 'PROCESSING'
  | 'PACKED'
  | 'SHIPPED'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'RETURNED';

export type CustomerSegment = 'VIP' | 'HIGH_VALUE' | 'ACTIVE' | 'NEW' | 'AT_RISK';

export type ReturnStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'IN_TRANSIT'
  | 'RECEIVED'
  | 'INSPECTED'
  | 'REFUNDED'
  | 'EXCHANGED'
  | 'REJECTED';

export type StaffRole = 'OWNER' | 'MANAGER' | 'BILLING' | 'ADMIN' | 'FULFILLMENT';

export interface ProductVariant {
  id: string;
  sku: string;
  color: string;
  size: string;
  price: number;
  compareAtPrice?: number;
  stock: number;
  barcode?: string;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  collection: string;
  category: string;
  // Every category the product belongs to on the website (main + extra,
  // plus their parent categories) - what the billing category filter matches.
  categories?: string[];
  price: number;
  compareAtPrice?: number;
  sizes: string[];
  colors: string[];
  variants: ProductVariant[];
  totalStock: number;
  // No per-colour/size stock rows yet - can't be billed until the website
  // admin enters size counts.
  needsSizeCounts?: boolean;
  status: 'ACTIVE' | 'ARCHIVED' | 'DRAFT';
  image: string;
  description: string;
  // Fabric / material as typed in the website admin (printed on price tags).
  material?: string;
  tags: string[];
}

export interface Collection {
  id: string;
  name: string;
  code: string;
  description: string;
  productCount: number;
  revenue: number;
  unitsSold: number;
  status: 'ACTIVE' | 'ARCHIVED';
}

export type SalesChannel = 'ONLINE' | 'OFFLINE';

export interface OrderItem {
  id?: string;
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  size: string;
  color: string;
  quantity: number;
  unitPrice: number;
  total: number;
  itemDiscount?: number;
  discountReason?: string;
}

export interface OrderTimelineEvent {
  status: string;
  time: string;
  note?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  // Customer's GSTIN when the bill was raised with "ADD CUSTOMER GST".
  customerGstin?: string;
  shippingAddress: {
    street: string;
    city: string;
    state: string;
    pincode: string;
    country: string;
  };
  items: OrderItem[];
  subtotal: number;
  discount: number;
  discountType?: 'PERCENT' | 'FIXED';
  discountPercent?: number;
  discountReason?: string;
  shippingFee: number;
  taxAmount: number;
  // Rate actually charged on this bill (slab or owner override) - invoices
  // print this, never the current settings rate.
  taxRate?: number;
  taxIsCustom?: boolean;
  // true = GST is inside the bill amount (bills from 2026-12-04 on); old
  // bills added it on top and print exactly as before.
  taxInclusive?: boolean;
  // Card extra (Settings -> Card) on the card part of the bill, already
  // inside grandTotal, with the % it was charged at.
  cardCharge?: number;
  cardChargePct?: number;
  // The OWNER gave this bill its own date and time.
  customDate?: boolean;
  // What the customer paid, card extra included.
  grandTotal: number;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  paymentMethod: PaymentMethod;
  paymentSplits?: PaymentSplit[];
  tenderedAmount?: number;
  changeAmount?: number;
  courierName?: string;
  trackingNumber?: string;
  channel?: SalesChannel;
  // Website order collected at the store instead of delivered.
  storePickup?: boolean;
  createdAt: string;
  timeline: OrderTimelineEvent[];
  notes?: string;
  billStatus?: 'COMPLETED' | 'VOID' | 'RETURNED';
  staffId?: string;
  staffName?: string;
}

// Clothing Price Tag Types
export type ClothingCategory =
  | 'T-SHIRTS'
  | 'SHIRTS'
  | 'JEANS'
  | 'FOOTWEAR'
  | 'HOODIES'
  | 'JACKETS'
  | 'PANTS'
  | 'ACCESSORIES';

export type TagFormat = 'HANG_TAG' | 'STICKER' | 'SHOEBOX';

export interface PriceTagItem {
  id: string;
  productName: string;
  sku: string;
  category: ClothingCategory;
  color: string;
  size: string;
  mrp: number;
  offerPrice: number;
  barcode: string;
  fabricSpecs: string;
  fit: string;
  washCare: string[];
  mfdMonthYear: string;
  countryOfOrigin: string;
  quantity: number;
}

export interface InventoryLog {
  id: string;
  date: string;
  productId: string;
  productName: string;
  variantSku: string;
  changeQty: number;
  newStock: number;
  reason: 'SALE' | 'RESTOCK' | 'ADJUSTMENT' | 'RETURN_RESTOCK' | 'DAMAGED';
  user: string;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  gstin?: string;
  ordersCount: number;
  totalSpend: number;
  averageOrderValue: number;
  lastOrderNumber?: string;
  lastOrderDate?: string;
  segment: CustomerSegment;
  createdAt: string;
}

export interface ReturnRequest {
  id: string;
  returnNumber: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  productTitle: string;
  variantName: string;
  reason: string;
  condition: string;
  refundAmount: number;
  status: ReturnStatus;
  createdAt: string;
  billItemId?: string;
  variantId?: string;
  productSlug?: string;
  qty?: number;
}

export interface PaymentTransaction {
  id: string;
  transactionRef: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  amount: number;
  method: PaymentMethod;
  status: 'SUCCESS' | 'REFUNDED' | 'PENDING';
  date: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  status: 'ACTIVE' | 'OFFLINE';
  permissions: string[];
}

// Everything printed on a bill (Settings -> Business profile and Bill
// details). Billing's own copy - the website's Invoice settings are separate.
// A line left empty is not printed.
export interface BillDetails {
  companyName: string;
  tagline: string;
  address: string;
  cityState: string;
  phone: string;
  email: string;
  gstin: string;
  pan: string;
  placeOfSupply: string;
  registerLabel: string;
  hsnCode: string;
  thankYou: string;
  footer: string;
  qrLabel: string;
  invoiceTitle: string;
  terms: string;
  signatory: string;
  showQr: boolean;
  showBarcode: boolean;
}

export type PaperWidth = '80MM' | '58MM';

export interface CommerceSettings {
  storeName: string;
  brand: string;
  tagline: string;
  address: string;
  cityState: string;
  country: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  pan: string;
  // Bill number series: shop bills (SDS-YYMM-0001) and website invoices (SDW-).
  invoicePrefix: string;
  webInvoicePrefix: string;
  startingInvoiceNumber: number;
  currency: string;
  taxRate: number;
  // GST slab: taxable value <= taxThreshold -> taxRateLow, above -> taxRateHigh.
  taxThreshold: number;
  taxRateLow: number;
  taxRateHigh: number;
  shippingFlatRate: number;
  freeShippingThreshold: number;
  // A customer who has spent more than this in total is a VIP.
  vipSpendThreshold: number;
  // A colour x size with this many pieces or fewer counts as low stock.
  lowStockThreshold: number;
  // Bill discount % a new bill starts with.
  defaultDiscountPct: number;
  // Extra % charged on the card part of a bill (0 = none).
  cardChargePct: number;
  // Thermal slip paper and whether PAY & PRINT opens the print dialog.
  paperWidth: PaperWidth;
  autoPrint: boolean;
  bill: BillDetails;
  printer: {
    name: string;
    status: 'ONLINE' | 'OFFLINE';
    connection: 'WIFI' | 'USB' | 'ETHERNET';
    lastTestPrint?: string;
  };
}

export interface ToastMessage {
  id: string;
  title: string;
  message?: string;
  type?: 'success' | 'info' | 'warning' | 'error';
}
