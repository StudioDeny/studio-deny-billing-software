import { useState, useEffect } from 'react';
import {
  Product,
  Collection,
  Order,
  OrderItem,
  Customer,
  ReturnRequest,
  PaymentTransaction,
  InventoryLog,
  StaffMember,
  CommerceSettings,
  ToastMessage,
  FulfillmentStatus,
  ReturnStatus,
} from '../types';
import * as posApi from '../api/pos';
import { getCurrentStaff } from '../api/auth';
import { billDetailsFromDb } from '../api/shop';
import { customerSegment } from '../utils/customerSegment';
import { supabase } from '../lib/supabaseClient';
import { toIstDateTime } from '../utils/formatters';

interface PaymentSplitLike {
  method: string;
  amount: number;
  tendered?: number;
  change?: number;
  upiAccount?: string;
}

export interface StoreCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
}

export interface CommerceState {
  products: Product[];
  collections: Collection[];
  categories: StoreCategory[];
  orders: Order[];
  // Website orders (ONLINE channel) - read-only, never mixed into `orders`.
  onlineOrders: Order[];
  customers: Customer[];
  returns: ReturnRequest[];
  payments: PaymentTransaction[];
  inventoryLogs: InventoryLog[];
  staff: StaffMember[];
  currentStaff: StaffMember | null;
  settings: CommerceSettings;
  toasts: ToastMessage[];
  ready: boolean;
}

let currentState: CommerceState = {
  products: [],
  collections: [],
  categories: [],
  orders: [],
  onlineOrders: [],
  customers: [],
  returns: [],
  payments: [],
  inventoryLogs: [],
  staff: [],
  currentStaff: null,
  settings: {
    storeName: 'STUDIO DENY',
    brand: 'STUDIO DENY',
    tagline: '',
    address: '',
    cityState: '',
    country: 'India',
    phone: '',
    email: '',
    website: 'studiodeny.com',
    gstin: '',
    pan: '',
    invoicePrefix: 'SDS',
    webInvoicePrefix: 'SDW',
    startingInvoiceNumber: 1,
    currency: 'INR',
    taxRate: 0,
    taxThreshold: 2599,
    taxRateLow: 0,
    taxRateHigh: 0,
    shippingFlatRate: 0,
    freeShippingThreshold: 0,
    vipSpendThreshold: 40000,
    lowStockThreshold: 5,
    defaultDiscountPct: 0,
    cardChargePct: 0,
    paperWidth: '80MM',
    autoPrint: true,
    bill: billDetailsFromDb(null),
    printer: { name: '', status: 'OFFLINE', connection: 'USB' },
  },
  toasts: [],
  ready: false,
};
const listeners = new Set<(state: CommerceState) => void>();

function saveState(state: CommerceState) {
  // VIP / bought before / new follows the VIP amount in Settings, so every
  // screen shows the same segment whenever customers or that amount change.
  const vip = state.settings.vipSpendThreshold;
  if (state.customers !== currentState.customers || vip !== currentState.settings.vipSpendThreshold) {
    state = { ...state, customers: state.customers.map((c) => ({ ...c, segment: customerSegment(c, vip) })) };
  }
  currentState = state;
  listeners.forEach((listener) => listener(currentState));
}

let currentStaffId: string | null = null;

export async function initStore(): Promise<void> {
  const [products, customers, staff, settings, categories] = await Promise.all([
    posApi.fetchProducts(),
    posApi.fetchCustomers(),
    posApi.fetchStaff(),
    posApi.fetchSettings(),
    posApi.fetchCategories(),
  ]);
  const [orders, inventoryLogs, payments, returns, onlineOrders] = await Promise.all([
    posApi.fetchBills(),
    posApi.fetchInventoryLogs(),
    posApi.fetchPaymentTransactions(),
    posApi.fetchReturns(),
    // A website-orders failure must not stop the POS from loading.
    posApi.fetchOnlineOrders().catch((err) => {
      console.warn('fetchOnlineOrders:', err);
      return [] as Order[];
    }),
  ]);
  const collections = posApi.deriveCollections(products, orders);

  const staffRecord = await getCurrentStaff();
  currentStaffId = staffRecord?.id || null;
  const currentStaff = staff.find((s) => s.id === currentStaffId) || null;

  saveState({
    ...currentState,
    products,
    customers,
    staff,
    currentStaff,
    settings,
    orders,
    onlineOrders,
    inventoryLogs,
    payments,
    returns,
    collections,
    categories,
    ready: true,
  });

  subscribeToLiveInventory();
}

let realtimeSubscribed = false;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleInventoryRefresh() {
  // Coalesce bursts of row-level change events (e.g. a multi-item checkout on
  // the website) into a single refetch instead of one per row.
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    // Categories too: ones added in the website admin while this POS is open.
    const [products, categories] = await Promise.all([posApi.fetchProducts(), posApi.fetchCategories()]);
    const collections = posApi.deriveCollections(products, currentState.orders);
    saveState({ ...currentState, products, collections, categories });
  }, 400);
}

function subscribeToLiveInventory() {
  if (realtimeSubscribed) return;
  realtimeSubscribed = true;

  // Any stock change - from this POS, another POS terminal, or the website
  // checkout - lands in product_variants/products. Push it to every open
  // screen immediately instead of waiting for the next local action.
  supabase
    .channel('pos-inventory-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'product_variants' }, scheduleInventoryRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, scheduleInventoryRefresh)
    .subscribe();
}

export const store = {
  getState: (): CommerceState => currentState,

  subscribe: (listener: (state: CommerceState) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  // Toast System
  addToast: (title: string, message?: string, type: ToastMessage['type'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const newToast: ToastMessage = { id, title, message, type };
    saveState({
      ...currentState,
      toasts: [...currentState.toasts, newToast],
    });

    setTimeout(() => {
      store.removeToast(id);
    }, 4000);
  },

  removeToast: (id: string) => {
    saveState({
      ...currentState,
      toasts: currentState.toasts.filter((t) => t.id !== id),
    });
  },

  // ORDERS & COMMERCE ENGINE
  // billedAt: OWNER-only custom bill date and time (ISO); null/undefined = now.
  createOrder: async (
    orderData: Omit<Order, 'id' | 'orderNumber' | 'createdAt' | 'timeline'>,
    billedAt?: string | null
  ): Promise<Order> => {
    // Every cart line is a real colour x size row, so stock always moves on
    // that exact row.
    const items = orderData.items.map((item) => ({
      variantId: item.variantId,
      productSlug: item.productId,
      productName: item.name,
      size: item.size || null,
      color: item.color || null,
      qty: item.quantity,
      unitPrice: item.unitPrice,
      itemDiscount: item.itemDiscount || 0,
    }));

    const rawPayments: PaymentSplitLike[] =
      orderData.paymentSplits && orderData.paymentSplits.length > 0
        ? orderData.paymentSplits
        : [
            {
              method: orderData.paymentMethod,
              amount: orderData.grandTotal,
              tendered: orderData.tenderedAmount,
              change: orderData.changeAmount,
            },
          ];

    const payments = rawPayments.map((p) => ({
      method: (p.method === 'COD' || p.method === 'BANK' || p.method === 'SPLIT' ? 'OTHER' : p.method) as
        | 'CASH'
        | 'UPI'
        | 'CARD'
        | 'OTHER',
      amount: p.amount,
      tendered: p.tendered ?? null,
      changeAmount: p.change ?? null,
      upiAccount: p.upiAccount ?? null,
    }));

    // orderData.discount is the total saving (item + bill); the database nets
    // item discounts out of each line itself, so only the bill-level part is
    // sent - sending the total would subtract item discounts twice.
    const itemDiscountTotal = items.reduce((sum, i) => sum + i.itemDiscount, 0);

    const newOrder = await posApi.checkout({
      items,
      customerId:
        orderData.customerId && orderData.customerId !== 'guest' ? orderData.customerId : null,
      staffId: currentStaffId,
      discount: Math.max(0, orderData.discount - itemDiscountTotal),
      discountReason: orderData.discountReason || null,
      customTaxRate: orderData.taxIsCustom && orderData.taxRate !== undefined ? orderData.taxRate : null,
      shippingFee: orderData.shippingFee,
      payments,
      notes: orderData.notes || null,
      customerGstin: orderData.customerGstin || null,
      cardChargePct: orderData.cardChargePct || 0,
      billedAt: billedAt || null,
    });

    const [products, customers, inventoryLogs] = await Promise.all([
      posApi.fetchProducts(),
      posApi.fetchCustomers(),
      posApi.fetchInventoryLogs(),
    ]);

    saveState({
      ...currentState,
      orders: [newOrder, ...currentState.orders],
      products,
      customers,
      inventoryLogs,
    });

    store.addToast('Bill Settled', `Invoice ${newOrder.orderNumber} settled for ₹${newOrder.grandTotal.toLocaleString('en-IN')}.`, 'success');
    return newOrder;
  },

  voidBill: async (billId: string, reason: string): Promise<Order> => {
    const voided = await posApi.voidBill(billId, currentStaffId, reason);

    const [orders, products, customers, inventoryLogs] = await Promise.all([
      posApi.fetchBills(),
      posApi.fetchProducts(),
      posApi.fetchCustomers(),
      posApi.fetchInventoryLogs(),
    ]);
    saveState({ ...currentState, orders, products, customers, inventoryLogs });

    store.addToast('Bill Voided', `${voided.orderNumber} voided and stock restored.`, 'info');
    return voided;
  },

  editBill: async (
    billId: string,
    items: OrderItem[],
    fields: { discount: number; discountReason?: string; customTaxRate: number | null; shippingFee: number; notes?: string }
  ): Promise<Order> => {
    const checkoutItems = items.map((item) => {
      const product = currentState.products.find((p) => p.id === item.productId);
      const hasRealVariant = !!product?.variants.find((v) => v.id === item.variantId && v.id !== product.id);
      return {
        variantId: hasRealVariant ? item.variantId : null,
        productSlug: item.productId,
        productName: item.name,
        size: item.size || null,
        color: item.color || null,
        qty: item.quantity,
        unitPrice: item.unitPrice,
        itemDiscount: item.itemDiscount || 0,
      };
    });

    const edited = await posApi.editBill({
      billId,
      items: checkoutItems,
      discount: fields.discount,
      discountReason: fields.discountReason || null,
      customTaxRate: fields.customTaxRate,
      shippingFee: fields.shippingFee,
      notes: fields.notes || null,
      editorStaffId: currentStaffId,
    });

    const [orders, products, customers, inventoryLogs] = await Promise.all([
      posApi.fetchBills(),
      posApi.fetchProducts(),
      posApi.fetchCustomers(),
      posApi.fetchInventoryLogs(),
    ]);
    saveState({ ...currentState, orders, products, customers, inventoryLogs });

    store.addToast('Bill Updated', `${edited.orderNumber} updated to ₹${edited.grandTotal.toLocaleString('en-IN')}.`, 'success');
    return edited;
  },

  updateFulfillmentStatus: (
    orderId: string,
    status: FulfillmentStatus,
    courierName?: string,
    trackingNumber?: string
  ) => {
    const order = currentState.orders.find((o) => o.id === orderId);
    if (!order) return;

    const now = toIstDateTime(new Date());
    const timelineEvent = {
      status,
      time: now,
      note: trackingNumber ? `Tracking: ${trackingNumber} (${courierName})` : `Updated to [${status}]`,
    };

    const updatedOrders = currentState.orders.map((o) => {
      if (o.id === orderId) {
        return {
          ...o,
          fulfillmentStatus: status,
          courierName: courierName || o.courierName,
          trackingNumber: trackingNumber || o.trackingNumber,
          timeline: [...o.timeline, timelineEvent],
        };
      }
      return o;
    });

    saveState({
      ...currentState,
      orders: updatedOrders,
    });

    store.addToast('Fulfillment Updated', `${order.orderNumber} is now [${status}].`, 'info');
  },

  // INVENTORY
  adjustStock: async (
    productId: string,
    variantId: string,
    changeQty: number,
    reason: InventoryLog['reason'] = 'ADJUSTMENT'
  ) => {
    const product = currentState.products.find((p) => p.id === productId);
    if (!product) return;

    const variant = product.variants.find((v) => v.id === variantId);
    const isRealVariant = !!variant && variant.id !== product.id;

    await posApi.adjustStock(isRealVariant ? variantId : null, productId, changeQty, reason, currentStaffId);

    const [products, inventoryLogs] = await Promise.all([posApi.fetchProducts(), posApi.fetchInventoryLogs()]);
    saveState({ ...currentState, products, inventoryLogs });
    store.addToast('Stock Adjusted', `${variant?.sku || productId}: updated.`, 'info');
  },

  // PRICE TAGS: every colour x size of the product gets a saved SKU for its
  // barcode (rows that already have one keep it).
  ensureVariantSkus: async (productId: string): Promise<void> => {
    const product = currentState.products.find((p) => p.id === productId);
    if (!product || product.variants.every((v) => v.sku)) return;
    const skus = await posApi.ensureVariantSkus(productId);
    saveState({
      ...currentState,
      products: currentState.products.map((p) =>
        p.id !== productId
          ? p
          : {
              ...p,
              variants: p.variants.map((v) =>
                skus.get(v.id) ? { ...v, sku: skus.get(v.id) as string, barcode: skus.get(v.id) } : v
              ),
            }
      ),
    });
  },

  // PRODUCTS
  updateProduct: async (id: string, updates: Partial<Product>) => {
    await posApi.updateProduct(id, {
      name: updates.name,
      price: updates.price,
      description: updates.description,
    });
    const products = await posApi.fetchProducts();
    saveState({ ...currentState, products });
    store.addToast('Product Saved', 'Catalog changes updated.', 'info');
  },

  // CUSTOMERS
  addCustomer: async (
    cust: Omit<Customer, 'id' | 'ordersCount' | 'totalSpend' | 'averageOrderValue' | 'createdAt'>
  ): Promise<Customer> => {
    const newCustomer = await posApi.createCustomer({
      name: cust.name,
      phone: cust.phone,
      email: cust.email,
      address: cust.address,
      city: cust.city,
    });

    const customers = await posApi.fetchCustomers();
    saveState({ ...currentState, customers });
    store.addToast('Customer Created', `${newCustomer.name} added to CRM.`, 'success');
    return newCustomer;
  },

  updateCustomer: async (
    id: string,
    updates: { name?: string; phone?: string; email?: string; address?: string; city?: string; gstin?: string }
  ): Promise<void> => {
    await posApi.updateCustomer(id, updates);
    const customers = await posApi.fetchCustomers();
    saveState({ ...currentState, customers });
    store.addToast('Customer Updated', 'Details saved.', 'success');
  },

  // STAFF
  createStaffMember: async (input: {
    displayName: string;
    email: string;
    password: string;
    role: 'OWNER' | 'MANAGER' | 'BILLING' | 'FULFILLMENT';
    permissions: string[];
  }): Promise<StaffMember> => {
    const newStaff = await posApi.createStaffAccount(input);

    const staff = await posApi.fetchStaff();
    saveState({ ...currentState, staff });
    store.addToast('Staff Account Created', `${newStaff.name} can now sign in as ${newStaff.role}.`, 'success');
    return newStaff;
  },

  updateStaffPermissions: async (
    staffId: string,
    updates: { role?: 'OWNER' | 'MANAGER' | 'BILLING' | 'FULFILLMENT'; permissions?: string[]; isActive?: boolean }
  ) => {
    await posApi.updateStaffPermissions(staffId, updates);
    const staff = await posApi.fetchStaff();
    saveState({ ...currentState, staff });
    store.addToast('Staff Updated', 'Access permissions saved.', 'info');
  },

  // RETURNS
  updateReturnStatus: async (returnId: string, status: ReturnStatus) => {
    const ret = currentState.returns.find((r) => r.id === returnId);
    if (!ret) return;

    await posApi.updateReturnStatusDb(returnId, status);

    // Approving a refund puts the returned units back into sellable stock -
    // without this, inventory would drift every time a return is processed.
    if (status === 'REFUNDED' && ret.productSlug && ret.qty) {
      await posApi.adjustStock(ret.variantId || null, ret.productSlug, ret.qty, 'RETURN_RESTOCK', currentStaffId);
    }

    const [returns, payments, products, inventoryLogs] = await Promise.all([
      posApi.fetchReturns(),
      posApi.fetchPaymentTransactions(),
      posApi.fetchProducts(),
      posApi.fetchInventoryLogs(),
    ]);
    saveState({ ...currentState, returns, payments, products, inventoryLogs });

    store.addToast('Return Updated', `${ret.returnNumber} marked as [${status}].`, 'info');
  },

  createReturnRequest: async (
    data: Omit<ReturnRequest, 'id' | 'returnNumber' | 'createdAt' | 'status'> & { billItemId: string; qty: number }
  ): Promise<ReturnRequest> => {
    const newReturn = await posApi.createReturn({
      billId: data.orderId,
      billItemId: data.billItemId,
      qty: data.qty,
      reason: data.reason,
      condition: data.condition,
      refundAmount: data.refundAmount,
      staffId: currentStaffId,
    });

    const returns = await posApi.fetchReturns();
    saveState({ ...currentState, returns });

    store.addToast('Return Request Initiated', `${newReturn.returnNumber} created for ${data.customerName}.`, 'info');
    return newReturn;
  },

  // SETTINGS
  // Saves whatever was changed in Settings (only the fields given).
  updateSettings: async (updates: Partial<CommerceSettings>) => {
    await posApi.saveSettings({
      taxRate: updates.taxRate,
      taxThreshold: updates.taxThreshold,
      taxRateLow: updates.taxRateLow,
      taxRateHigh: updates.taxRateHigh,
      shippingFlatRate: updates.shippingFlatRate,
      freeShippingThreshold: updates.freeShippingThreshold,
      currency: updates.currency,
      invoicePrefix: updates.invoicePrefix,
      webInvoicePrefix: updates.webInvoicePrefix,
      printerName: updates.printer?.name,
      printerConnection: updates.printer?.connection,
      vipSpendThreshold: updates.vipSpendThreshold,
      lowStockThreshold: updates.lowStockThreshold,
      defaultDiscountPct: updates.defaultDiscountPct,
      cardChargePct: updates.cardChargePct,
      paperWidth: updates.paperWidth,
      autoPrint: updates.autoPrint,
      bill: updates.bill,
    });
    const settings = await posApi.fetchSettings();
    saveState({
      ...currentState,
      settings,
    });
    store.addToast('Settings Saved', 'Saved to the database for every till.', 'success');
  },

  reloadFromDatabase: async () => {
    await initStore();
    store.addToast('Data Reloaded', 'Catalog, orders, customers, and inventory refreshed from the live database.', 'info');
  },

  testPrint: async () => {
    await posApi.recordTestPrint();
    const settings = await posApi.fetchSettings();
    saveState({ ...currentState, settings });
    store.addToast('Print Dialog Opened', 'The test slip was sent to the browser print dialog.', 'success');
  },
};

export function useStore(): CommerceState {
  const [state, setState] = useState<CommerceState>(store.getState());

  useEffect(() => {
    const unsubscribe = store.subscribe((newState) => {
      setState(newState);
    });
    return unsubscribe;
  }, []);

  return state;
}
