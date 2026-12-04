export interface DbProduct {
  slug: string;
  name: string;
  category: string;
  brand: string | null;
  price: number;
  compare_at: number | null;
  image: string;
  hover_image: string;
  badge: string | null;
  sizes: string[];
  colors: { name: string; hex: string }[];
  description: string;
  material: string;
  stock: number;
  is_active: boolean;
  is_featured: boolean;
  is_best_seller: boolean;
  category_id: string | null;
  gallery: string[];
  created_at: string;
  updated_at: string;
}

export interface DbCategory {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  is_active: boolean;
}

export interface DbProductCategory {
  product_slug: string;
  category_id: string;
}

export interface DbProductVariant {
  id: string;
  product_id: string;
  size: string | null;
  color: string | null;
  color_hex: string | null;
  stock: number;
  price: number;
  compare_price: number | null;
  sku: string | null;
  created_at: string;
}

export interface DbPosStaff {
  id: string;
  user_id: string;
  display_name: string;
  role: 'OWNER' | 'MANAGER' | 'BILLING' | 'FULFILLMENT';
  is_active: boolean;
  permissions: string[];
  created_at: string;
}

export interface DbPosCustomer {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  city: string | null;
  linked_profile_id: string | null;
  gstin: string | null;
  orders_count: number;
  total_spend: number;
  created_at: string;
}

export interface DbPosSettings {
  id: string;
  tax_rate: number;
  tax_threshold: number;
  tax_rate_low: number;
  tax_rate_high: number;
  shipping_flat_rate: number;
  free_shipping_threshold: number;
  currency: string;
  invoice_prefix: string;
  printer_name: string | null;
  printer_connection: 'WIFI' | 'USB' | 'ETHERNET' | null;
  last_test_print: string | null;
  vip_spend_threshold: number | null;
  low_stock_threshold: number | null;
  default_discount_pct: number | null;
  paper_width: '80MM' | '58MM' | null;
  auto_print: boolean | null;
  bill_details: DbBillDetails | null;
  web_invoice_prefix: string | null;
  // Card extra % (db/migrations/0015).
  card_charge_pct?: number | null;
  updated_at: string;
}

// pos_settings.bill_details (db/migrations/0011). A key never saved prints
// its default; a key saved as '' is left off the bill.
export interface DbBillDetails {
  company_name?: string;
  tagline?: string;
  address?: string;
  city_state?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  pan?: string;
  place_of_supply?: string;
  register_label?: string;
  hsn_code?: string;
  thank_you_note?: string;
  footer_note?: string;
  qr_label?: string;
  invoice_title?: string;
  terms?: string;
  signatory_label?: string;
  show_qr?: boolean;
  show_barcode?: boolean;
}

export interface DbUpiAccount {
  id: string;
  upi_id: string;
  name: string;
  description: string | null;
  sort_order: number;
  created_at: string;
}

export interface DbInvoiceSettings {
  brand_name: string;
  tagline: string;
  gstin: string;
  email: string;
  phone: string;
  address: string;
  terms: string;
  footer: string;
  signatory: string;
  tax_label: string;
}

export interface DbBrandSettings {
  site_name: string;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
}

export interface DbPosBill {
  id: string;
  bill_number: string;
  pos_customer_id: string | null;
  staff_id: string | null;
  channel: 'OFFLINE';
  subtotal: number;
  discount: number;
  discount_reason: string | null;
  tax_amount: number;
  tax_rate: number;
  tax_is_custom: boolean;
  shipping_fee: number;
  grand_total: number;
  payment_status: 'PAID' | 'PENDING' | 'REFUNDED' | 'FAILED';
  status: 'COMPLETED' | 'VOID' | 'RETURNED';
  notes: string | null;
  customer_gstin: string | null;
  // db/migrations/0015. Absent/false on bills made before it.
  // true = GST is inside the final amount (taxable = amount - GST).
  tax_inclusive?: boolean | null;
  // Card extra (Settings -> Card) charged on the card part; inside grand_total.
  card_charge?: number | null;
  card_charge_pct?: number | null;
  // The OWNER gave this bill its own date and time.
  custom_date?: boolean | null;
  created_at: string;
}

// pos_expenses (db/migrations/0015).
export interface DbPosExpense {
  id: string;
  cause: string;
  amount: number;
  payment_mode: 'CASH' | 'UPI' | 'CARD' | 'BANK' | 'OTHER';
  spent_at: string;
  staff_id: string | null;
  created_at: string;
}

export interface DbPosBillItem {
  id: string;
  bill_id: string;
  variant_id: string | null;
  product_slug: string;
  product_name: string;
  size: string | null;
  color: string | null;
  qty: number;
  unit_price: number;
  item_discount: number;
  line_total: number;
  created_at: string;
}

export interface DbPosPaymentTransaction {
  id: string;
  bill_id: string;
  method: 'CASH' | 'UPI' | 'CARD' | 'OTHER';
  amount: number;
  tendered: number | null;
  change_amount: number | null;
  status: 'SUCCESS' | 'REFUNDED' | 'PENDING';
  upi_account?: string | null;
  created_at: string;
}

export interface DbPosInventoryLog {
  id: string;
  variant_id: string | null;
  product_slug: string;
  change_qty: number;
  new_stock: number;
  reason: 'SALE' | 'RESTOCK' | 'ADJUSTMENT' | 'RETURN_RESTOCK' | 'DAMAGED';
  bill_id: string | null;
  staff_id: string | null;
  note: string | null;
  created_at: string;
}

export interface DbPosReturn {
  id: string;
  return_number: string;
  bill_id: string;
  bill_item_id: string;
  qty: number;
  reason: string;
  condition: string | null;
  refund_amount: number;
  status: 'REQUESTED' | 'APPROVED' | 'REFUNDED' | 'REJECTED';
  staff_id: string | null;
  created_at: string;
}
