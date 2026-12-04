import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useStore, store } from '../../services/store';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { formatINR } from '../../utils/formatters';
import { printBill } from '../../utils/printBill';
import { UpiPayModal } from '../../components/billing/UpiPayModal';
import { useUpiAccounts } from '../../api/upi';
import { usePaged } from '../../components/ui/Pagination';
import { BarcodeSvg } from '../../components/common/BarcodeSvg';
import { BillQr } from '../../components/common/BillQr';
import { slabTaxRate, taxInside, cardExtraFor, splitCgstSgst, formatRate, billTaxableValue, billAmountBeforeCardExtra } from '../../utils/tax';
import { istToday, toIstDateTime } from '../../utils/formatters';
import { isValidGstin, normalizeGstin } from '../../utils/gstin';
import { singleItemVariant, variantLabel } from '../../utils/singleItem';
import { isLowStock } from '../../utils/stock';
import { compareSizes } from '../../utils/sizes';
import { Product, ProductVariant, PaymentSplit, Order } from '../../types';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  FileText,
  ShoppingBag,
  User,
  UserPlus,
  RefreshCw,
  AlertCircle,
  X,
  Tag,
  ArrowRight,
  Percent,
  Check,
} from 'lucide-react';

interface CartItem {
  product: Product;
  variant: ProductVariant;
  quantity: number;
  itemDiscount?: number;
  itemDiscountPercent?: number;
  itemDiscountReason?: string;
}

const DISCOUNT_REASONS = [
  'NONE',
  'FESTIVE SALE',
  'STAFF PRIVILEGE (30%)',
  'VIP LOYALTY PRIVILEGE',
  'SEASONAL CLEARANCE',
  'DEFECT / FLOOR SAMPLE',
  'MANAGEMENT COURTESY',
  'CUSTOM',
];

// Distinct colours of a product in variant order ('' = no colour).
const productColors = (product: Product): string[] => [...new Set(product.variants.map((v) => v.color))];

export const PosBillingPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCustId = searchParams.get('customerId') || '';

  const { products, customers, settings, currentStaff, categories: dbCategories } = useStore();
  const isOwner = currentStaff?.role === 'OWNER';

  // Search & Filter
  const [search, setSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [activeCategory, setActiveCategory] = useState('ALL');
  // Size filter: 'ALL', or one size - shows products with that size in stock.
  const [activeSize, setActiveSize] = useState('ALL');

  // Customer Management
  const [selectedCustomerId, setSelectedCustomerId] = useState(
    initialCustId || customers[0]?.id || ''
  );
  const [isGuest, setIsGuest] = useState(false);
  const [guestName, setGuestName] = useState('Walk-in Patron');
  const [guestPhone, setGuestPhone] = useState('+91 99999 00000');
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  // Cart State
  const [cart, setCart] = useState<CartItem[]>([]);

  // Bill-level Discount State. A new bill starts with the default discount
  // % from Settings -> Billing & tax (0 unless the owner sets one).
  const defaultDiscount = Math.min(100, Math.max(0, settings.defaultDiscountPct || 0));
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [discountValue, setDiscountValue] = useState<number>(defaultDiscount);
  const [discountReason, setDiscountReason] = useState<string>('NONE');
  const [customDiscountReason, setCustomDiscountReason] = useState<string>('');

  // OWNER-only per-bill tax override. null = automatic GST slab.
  const [customTaxRate, setCustomTaxRate] = useState<number | null>(null);
  const [isEditingTax, setIsEditingTax] = useState(false);
  const [customTaxInput, setCustomTaxInput] = useState('');

  // OWNER-only custom bill date: the bill works as usual, but is saved with
  // this date and time (IST, "YYYY-MM-DDTHH:mm"). Turns off after each bill.
  const [customDateOn, setCustomDateOn] = useState(false);
  const [customDateValue, setCustomDateValue] = useState('');

  // Item-level Discount Modal State
  const [itemDiscountTarget, setItemDiscountTarget] = useState<CartItem | null>(null);
  const [itemDiscType, setItemDiscType] = useState<'PERCENT' | 'FIXED'>('PERCENT');
  const [itemDiscVal, setItemDiscVal] = useState<number>(0);
  const [itemDiscReason, setItemDiscReason] = useState<string>('Item Special');

  // Variant selector drawer / popover state
  const [activeVariantProduct, setActiveVariantProduct] = useState<Product | null>(null);
  // Colour chosen in the picker; null = not chosen yet (multi-colour products).
  const [pickerColor, setPickerColor] = useState<string | null>(null);

  // Multi-Tender / Split Payment State
  const [paymentSplits, setPaymentSplits] = useState<PaymentSplit[]>([
    { id: 'split-1', method: 'UPI', amount: 0 },
  ]);
  const [cashTendered, setCashTendered] = useState<string>('');
  // UPI: the QR pop-up; print = what PAID does after saving.
  const [upiPrompt, setUpiPrompt] = useState<{ print: boolean } | null>(null);
  const upiAccounts = useUpiAccounts();
  // Settings -> Printer: PAY & PRINT opens the print dialog, or only saves.
  const printOnPay = settings.autoPrint;

  // Payment Execution & Print Flow State
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);

  // Mobile/iPad portrait cart drawer toggle
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Real category taxonomy from the database (what the website admin
  // manages), unioned with whatever's actually on a product so nothing
  // assigned to an inactive/legacy category silently disappears.
  const categories = useMemo(() => {
    const cats = new Set<string>();
    dbCategories.forEach((c) => cats.add(c.name.toUpperCase()));
    products.forEach((p) => (p.categories || [p.category]).forEach((name) => cats.add(name.toUpperCase())));
    return ['ALL', ...Array.from(cats).sort()];
  }, [products, dbCategories]);

  // Every size in the catalogue, in shop order (XS S M L XL..., numbers).
  const sizes = useMemo(() => {
    const all = new Set<string>();
    products.forEach((p) => p.variants.forEach((v) => v.size && all.add(v.size)));
    return Array.from(all).sort(compareSizes);
  }, [products]);

  const selectedCustomer = customers.find((c) => c.id === selectedCustomerId);

  // Settings load after this screen opens: an untouched empty bill picks up
  // the default discount once it arrives.
  useEffect(() => {
    if (cart.length === 0) {
      setDiscountType('PERCENT');
      setDiscountValue(defaultDiscount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultDiscount]);

  // Customer GST: off by default. Pre-fills (and turns on) when the selected
  // registered customer already has a saved GSTIN.
  const [gstEnabled, setGstEnabled] = useState(false);
  const [customerGstin, setCustomerGstin] = useState('');
  useEffect(() => {
    const saved = !isGuest ? selectedCustomer?.gstin || '' : '';
    setCustomerGstin(saved);
    setGstEnabled(!!saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCustomerId, isGuest]);
  const gstinInvalid = gstEnabled && !isValidGstin(customerGstin);

  // Filtered Products Catalog
  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.variants.some((v) => v.sku.toLowerCase().includes(q));

      // A product shows under every category it's in (a hoodie in men,
      // Hoodies and women appears under all three), not just its main one.
      const matchesCat =
        activeCategory === 'ALL' ||
        (p.categories || [p.category]).some((name) => name.toUpperCase() === activeCategory);

      // Size: the product has that size with stock left.
      const matchesSize =
        activeSize === 'ALL' || p.variants.some((v) => v.size === activeSize && v.stock > 0);

      return matchesSearch && matchesCat && matchesSize;
    });
  }, [products, search, activeCategory, activeSize]);

  // One page of products at a time on the counter.
  const productPage = usePaged(filteredProducts, 24);

  // Cart Calculations with Bill-Level and Item-Level Discounts
  const grossSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.variant.price * item.quantity, 0);
  }, [cart]);

  const itemDiscountsTotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + (item.itemDiscount || 0), 0);
  }, [cart]);

  const subtotalAfterItemDisc = Math.max(0, grossSubtotal - itemDiscountsTotal);

  const billDiscountAmount = useMemo(() => {
    if (discountType === 'PERCENT') {
      return Math.round((subtotalAfterItemDisc * Math.min(100, Math.max(0, discountValue))) / 100);
    }
    return Math.min(subtotalAfterItemDisc, Math.max(0, discountValue));
  }, [subtotalAfterItemDisc, discountType, discountValue]);

  const totalDiscountAmount = itemDiscountsTotal + billDiscountAmount;
  // GST is INSIDE the final amount: 1300 - 200 discount = 1100 to pay, and the
  // GST is taken out of the 1100 (taxable 1048 + GST 52). The slab is picked
  // from that final amount. The database works it out the same way.
  const grandTotal = Math.max(0, grossSubtotal - totalDiscountAmount);
  const slabRate = slabTaxRate(grandTotal, settings);
  const taxRate = customTaxRate ?? slabRate;
  const taxAmount = taxInside(grandTotal, taxRate);
  const taxableAmount = grandTotal - taxAmount;
  const totalItemCount = cart.reduce((sum, i) => sum + i.quantity, 0);

  // Split payment totals. Every amount here is a part of the bill; the card
  // extra (Settings -> Card) goes on top of the card part only.
  const amountPaid = useMemo(() => {
    return paymentSplits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
  }, [paymentSplits]);

  const cardChargePct = Math.min(100, Math.max(0, settings.cardChargePct || 0));
  const cardPart = paymentSplits.filter((s) => s.method === 'CARD').reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
  const cardCharge = paymentSplits
    .filter((s) => s.method === 'CARD')
    .reduce((sum, s) => sum + cardExtraFor(Number(s.amount) || 0, cardChargePct), 0);
  // What the customer actually pays: the bill, plus any card extra.
  const amountToPay = grandTotal + cardCharge;

  const remainingDue = Math.max(0, grandTotal - amountPaid);

  // For cash tender change
  const cashSplit = paymentSplits.find((s) => s.method === 'CASH');
  const cashAmountExpected = cashSplit ? Number(cashSplit.amount) || 0 : 0;
  const numCashTendered = Number(cashTendered) || 0;
  const changeToReturn = Math.max(0, numCashTendered - cashAmountExpected);

  // A single tender always covers the whole bill - keep it in step with the
  // total (discounts, and the tax slab flipping at the threshold, move it).
  // A two-way split keeps adding up to the bill: the second part is the rest.
  React.useEffect(() => {
    if (paymentSplits.length === 1 && paymentSplits[0].amount !== grandTotal) {
      setPaymentSplits([{ ...paymentSplits[0], amount: grandTotal }]);
    } else if (paymentSplits.length === 2) {
      const rest = Math.max(0, grandTotal - (Number(paymentSplits[0].amount) || 0));
      if (paymentSplits[1].amount !== rest) {
        setPaymentSplits([paymentSplits[0], { ...paymentSplits[1], amount: rest }]);
      }
    }
  }, [grandTotal, paymentSplits]);

  const handleApplyCustomTax = () => {
    const rate = Number(customTaxInput);
    if (customTaxInput.trim() === '' || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      store.addToast('Invalid Tax Rate', 'Enter a tax % between 0 and 100.', 'error');
      return;
    }
    setCustomTaxRate(rate);
    setIsEditingTax(false);
  };

  const handleClearCustomTax = () => {
    setCustomTaxRate(null);
    setCustomTaxInput('');
    setIsEditingTax(false);
  };

  // Add Product / Variant to Cart
  const handleAddVariantToCart = (product: Product, variant: ProductVariant) => {
    if (variant.stock <= 0) {
      store.addToast('Variant Sold Out', `${variant.sku} is out of stock.`, 'warning');
      return;
    }

    setCart((prev) => {
      const existing = prev.find((i) => i.variant.id === variant.id);
      if (existing) {
        if (existing.quantity >= variant.stock) {
          store.addToast('Stock Limit', `Only ${variant.stock} available.`, 'warning');
          return prev;
        }
        return prev.map((i) =>
          i.variant.id === variant.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      return [...prev, { product, variant, quantity: 1 }];
    });

    setActiveVariantProduct(null);
    setPickerColor(null);
  };

  // A price-tag barcode scanned into the search box (the scanner types the
  // SKU and presses Enter): that exact colour and size goes into the bill.
  // Returns true when the code was a tag's SKU.
  const addScannedCode = (raw: string): boolean => {
    const code = raw.trim().toUpperCase();
    if (!code) return false;
    for (const product of products) {
      const variant = product.variants.find((v) => v.sku && v.sku.toUpperCase() === code);
      if (variant) {
        handleAddVariantToCart(product, variant);
        return true;
      }
    }
    return false;
  };
  const handleScan = () => {
    if (addScannedCode(search)) setSearch('');
  };
  // A scanner used while nothing is being typed in: its fast keystrokes are
  // collected here and an Enter adds the tag's size to the bill.
  const scanBuffer = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  // Product tap always asks for colour and size so stock moves on the exact
  // row - except a product sold as a single ONE SIZE piece.
  const handleProductTap = (product: Product) => {
    if (product.needsSizeCounts || product.variants.length === 0) {
      store.addToast(
        'Size Counts Missing',
        `${product.name} has no stock per colour/size yet. Enter it in the website admin (Products → click the product) before billing.`,
        'warning'
      );
      return;
    }
    // Single item (no colours or sizes), or a lone ONE SIZE piece: nothing
    // to choose, add it straight away.
    const single = singleItemVariant(product.variants);
    if (single) {
      handleAddVariantToCart(product, single);
      return;
    }
    if (product.variants.length === 1 && product.variants[0].size === 'ONE SIZE') {
      handleAddVariantToCart(product, product.variants[0]);
      return;
    }
    const colors = productColors(product);
    setPickerColor(colors.length === 1 ? colors[0] : null);
    setActiveVariantProduct(product);
  };

  // Stepper adjustments
  const handleUpdateQuantity = (variantId: string, change: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.variant.id === variantId) {
            const nextQty = item.quantity + change;
            if (nextQty > item.variant.stock) {
              store.addToast('Stock Limit', `Stock limit: ${item.variant.stock} pcs.`, 'warning');
              return item;
            }
            return { ...item, quantity: nextQty };
          }
          return item;
        })
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (variantId: string) => {
    setCart((prev) => prev.filter((i) => i.variant.id !== variantId));
  };

  const handleClearCart = () => {
    if (cart.length === 0) return;
    if (window.confirm('Clear all items from this bill?')) {
      setCart([]);
      setDiscountType('PERCENT');
      setDiscountValue(defaultDiscount);
      setDiscountReason('NONE');
      setCustomDiscountReason('');
      setPaymentSplits([{ id: 'split-1', method: 'UPI', amount: 0 }]);
      setCashTendered('');
      setCustomDateOn(false);
    }
  };

  // Item-level Custom Discount Handlers
  const handleOpenItemDiscount = (item: CartItem) => {
    setItemDiscountTarget(item);
    setItemDiscType(item.itemDiscountPercent ? 'PERCENT' : 'FIXED');
    setItemDiscVal(item.itemDiscountPercent || item.itemDiscount || 10);
    setItemDiscReason(item.itemDiscountReason || 'Item Special');
  };

  const handleApplyItemDiscount = () => {
    if (!itemDiscountTarget) return;
    const lineGross = itemDiscountTarget.variant.price * itemDiscountTarget.quantity;
    let discAmt = 0;
    if (itemDiscType === 'PERCENT') {
      discAmt = Math.round((lineGross * Math.min(100, Math.max(0, itemDiscVal))) / 100);
    } else {
      discAmt = Math.min(lineGross, Math.max(0, itemDiscVal));
    }

    setCart((prev) =>
      prev.map((i) => {
        if (i.variant.id === itemDiscountTarget.variant.id) {
          return {
            ...i,
            itemDiscount: discAmt,
            itemDiscountPercent:
              itemDiscType === 'PERCENT' ? itemDiscVal : Math.round((discAmt / lineGross) * 100),
            itemDiscountReason: itemDiscReason.trim() || 'Item Discount',
          };
        }
        return i;
      })
    );
    setItemDiscountTarget(null);
    store.addToast('Item Discount Set', `Applied -${formatINR(discAmt)} to ${itemDiscountTarget.product.name}.`, 'info');
  };

  const handleRemoveItemDiscount = (variantId: string) => {
    setCart((prev) =>
      prev.map((i) => {
        if (i.variant.id === variantId) {
          const { itemDiscount, itemDiscountPercent, itemDiscountReason, ...rest } = i;
          return rest;
        }
        return i;
      })
    );
    store.addToast('Item Discount Cleared', 'Restored item to catalog price.', 'info');
  };

  // Quick Customer Creation
  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim() || !newCustPhone.trim()) {
      store.addToast('Validation', 'Customer Name and Phone are required.', 'error');
      return;
    }

    const created = await store.addCustomer({
      name: newCustName.trim(),
      email: `${newCustName.toLowerCase().replace(/\s+/g, '')}@patron.studiodeny.com`,
      phone: newCustPhone.trim(),
      address: 'Studio Deny In-Store Counter',
      city: 'Visakhapatnam',
      segment: 'NEW',
    });

    setSelectedCustomerId(created.id);
    setIsGuest(false);
    setIsAddingCustomer(false);
    setNewCustName('');
    setNewCustPhone('');
  };

  // Split Payment Handlers
  const handleAddPaymentSplit = () => {
    const nextAmount = remainingDue > 0 ? remainingDue : 0;
    const newId = `split-${Date.now()}-${Math.random().toString(36).substring(2, 4)}`;
    setPaymentSplits((prev) => [...prev, { id: newId, method: 'CASH', amount: nextAmount }]);
  };

  const handleRemovePaymentSplit = (id: string) => {
    if (paymentSplits.length <= 1) return;
    setPaymentSplits((prev) => prev.filter((s) => s.id !== id));
  };

  // In a two-way split, typing one amount fills the other with the rest.
  const handleUpdateSplit = (
    id: string,
    updates: Partial<PaymentSplit>
  ) => {
    setPaymentSplits((prev) => {
      const next = prev.map((s) => (s.id === id ? { ...s, ...updates } : s));
      if (next.length === 2 && updates.amount !== undefined) {
        const typed = next.findIndex((s) => s.id === id);
        const other = typed === 0 ? 1 : 0;
        // One part can't be more than the whole bill.
        const part = Math.min(grandTotal, Math.max(0, Number(next[typed].amount) || 0));
        next[typed] = { ...next[typed], amount: part };
        next[other] = { ...next[other], amount: grandTotal - part };
      }
      return next;
    });
  };

  // SPLIT box: cash + UPI. The cashier types one amount; the other is the rest.
  const handleStartSplit = () => {
    const stamp = Date.now();
    setPaymentSplits([
      { id: `split-${stamp}-a`, method: 'CASH', amount: 0 },
      { id: `split-${stamp}-b`, method: 'UPI', amount: grandTotal },
    ]);
    setCashTendered('');
  };

  const handleSetSinglePaymentMethod = (method: 'CASH' | 'UPI' | 'CARD' | 'OTHER') => {
    setPaymentSplits([{ id: 'split-1', method, amount: grandTotal }]);
    if (method !== 'CASH') setCashTendered('');
    // UPI: show the shop's UPI QR straight away.
    if (method === 'UPI' && cart.length > 0 && (isGuest || !!selectedCustomerId) && !gstinInvalid) {
      setUpiPrompt({ print: printOnPay });
    }
  };

  const resetBill = () => {
    setCart([]);
    setDiscountType('PERCENT');
    setDiscountValue(defaultDiscount);
    setDiscountReason('NONE');
    setCustomDiscountReason('');
    setCustomTaxRate(null);
    setCustomTaxInput('');
    setIsEditingTax(false);
    setPaymentSplits([{ id: 'split-1', method: 'UPI', amount: 0 }]);
    setCashTendered('');
    setCustomDateOn(false);
    setGstEnabled(!isGuest && !!selectedCustomer?.gstin);
    setCustomerGstin(!isGuest ? selectedCustomer?.gstin || '' : '');
  };

  const handleClearBill = () => {
    if (cart.length === 0) return;
    const units = cart.reduce((sum, i) => sum + i.quantity, 0);
    if (window.confirm(`Clear this bill? ${units} item${units === 1 ? '' : 's'} will be removed. Nothing has been charged yet.`)) {
      resetBill();
    }
  };

  const canSettle = cart.length > 0 && remainingDue <= 0 && !isProcessingPayment;

  // Custom date bill (OWNER): the picked IST date and time as an ISO instant.
  const billedAtIso = useMemo(() => {
    if (!isOwner || !customDateOn || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(customDateValue)) return null;
    const d = new Date(`${customDateValue}:00+05:30`);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }, [isOwner, customDateOn, customDateValue]);
  const upiAmount = paymentSplits.filter((s) => s.method === 'UPI').reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

  // Checks before a bill can be saved; false (with a message) when it can't.
  const readyToSave = (): boolean => {
    if (cart.length === 0) {
      store.addToast('Empty Bill', 'Add at least one product before checking out.', 'warning');
      return false;
    }

    if (remainingDue > 0) {
      store.addToast('Payment Incomplete', `Remaining balance of ${formatINR(remainingDue)} must be tendered.`, 'error');
      return false;
    }

    if (!isGuest && !selectedCustomerId) {
      store.addToast(
        'Select a Patron',
        'Choose a registered customer, or tap "WALK-IN GUEST" to bill without one.',
        'warning'
      );
      return false;
    }

    if (gstinInvalid) {
      store.addToast(
        'Invalid Customer GSTIN',
        'Enter the full 15-character GSTIN (e.g. 37AABCU9603R1ZM), or turn off ADD CUSTOMER GST.',
        'error'
      );
      return false;
    }

    if (customDateOn && !billedAtIso) {
      store.addToast('Pick the bill date', 'Choose the date and time for this bill, or turn off CUSTOM DATE BILL.', 'warning');
      return false;
    }
    return true;
  };

  // A bill with any UPI part is saved from the UPI QR pop-up (PAID), never
  // directly - so the cashier always shows the customer the right QR.
  const requestSave = (shouldPrint: boolean) => {
    if (!readyToSave()) return;
    if (upiAmount > 0) {
      setUpiPrompt({ print: shouldPrint });
      return;
    }
    void handleCompletePayment(shouldPrint);
  };

  // EXECUTE SETTLEMENT: SAVE FIRST, THEN PRINT
  const handleCompletePayment = async (shouldPrint: boolean, upiAccount?: string | null): Promise<boolean> => {
    if (!readyToSave()) return false;

    setIsProcessingPayment(true);
    setPrintError(null);

    const customerName = isGuest ? guestName : selectedCustomer?.name || 'Walk-in Patron';
    const customerPhone = isGuest ? guestPhone : selectedCustomer?.phone || '+91 99999 00000';
    const customerEmail = isGuest ? 'walkin@studiodeny.com' : selectedCustomer?.email || 'walkin@studiodeny.com';
    const customerCity = isGuest ? 'Visakhapatnam' : selectedCustomer?.city || 'Visakhapatnam';

    const effectiveDiscountReason =
      customDiscountReason.trim() ||
      (discountReason !== 'NONE'
        ? discountReason
        : totalDiscountAmount > 0
        ? `${discountValue}${discountType === 'PERCENT' ? '%' : '₹'} Discount`
        : undefined);

    const orderItems = cart.map((item) => ({
      productId: item.product.id,
      variantId: item.variant.id,
      name: item.product.name,
      variantName: variantLabel(item.variant.size, item.variant.color),
      size: item.variant.size,
      color: item.variant.color,
      quantity: item.quantity,
      unitPrice: item.variant.price,
      total: item.variant.price * item.quantity - (item.itemDiscount || 0),
      itemDiscount: item.itemDiscount || 0,
      discountReason: item.itemDiscountReason,
    }));

    // A split part left at ₹0 is not a payment (the database refuses ₹0 rows).
    const paidSplits = paymentSplits.filter((sp) => (Number(sp.amount) || 0) > 0);
    const usedSplits = paidSplits.length > 0 ? paidSplits : paymentSplits.slice(0, 1);

    // Primary payment method label
    const primaryMethod =
      usedSplits.length > 1
        ? 'SPLIT'
        : (usedSplits[0]?.method as any) || 'UPI';

    // Cash received / change go on the cash row; the UPI ID picked in the
    // pop-up goes on the UPI rows (shown in the app, never printed).
    const tenders = usedSplits.map((sp) =>
      sp.method === 'CASH' && numCashTendered > 0
        ? { ...sp, tendered: numCashTendered, change: changeToReturn }
        : sp.method === 'UPI' && upiAccount
        ? { ...sp, upiAccount }
        : sp
    );

    {
      try {
        // 1. TRANSACTION SAVED BEFORE ATTEMPTING PRINT (Critical Requirement)
        const savedBill = await store.createOrder({
          customerId: isGuest ? 'guest' : selectedCustomerId,
          customerName,
          customerEmail,
          customerPhone,
          customerGstin: gstEnabled ? normalizeGstin(customerGstin) : undefined,
          channel: 'OFFLINE',
          shippingAddress: {
            street: 'Studio Deny Flagship Store POS Register #01',
            city: customerCity,
            state: 'Andhra Pradesh',
            pincode: '530017',
            country: 'India',
          },
          items: orderItems,
          subtotal: grossSubtotal,
          discount: totalDiscountAmount,
          discountType,
          discountPercent:
            discountType === 'PERCENT'
              ? discountValue
              : grossSubtotal > 0
              ? Math.round((totalDiscountAmount / grossSubtotal) * 100)
              : 0,
          discountReason: effectiveDiscountReason,
          shippingFee: 0,
          taxAmount,
          taxRate,
          taxIsCustom: customTaxRate !== null,
          taxInclusive: true,
          cardCharge,
          cardChargePct,
          grandTotal: amountToPay,
          paymentStatus: 'PAID',
          fulfillmentStatus: 'DELIVERED', // Handed over in-store
          paymentMethod: primaryMethod,
          paymentSplits: tenders,
          tenderedAmount: numCashTendered > 0 ? numCashTendered : amountToPay,
          changeAmount: changeToReturn,
          notes: `In-store POS bill. Channel: OFFLINE. ${
            effectiveDiscountReason ? `Discount: [${effectiveDiscountReason}]. ` : ''
          }Tender: ${usedSplits
            .map((s) => `${s.method}: ₹${s.method === 'CARD' ? s.amount + cardExtraFor(s.amount, cardChargePct) : s.amount}`)
            .join(', ')}${cardCharge > 0 ? ` (card extra ${formatRate(cardChargePct)}%: ₹${cardCharge})` : ''}`,
        }, billedAtIso);

        setIsProcessingPayment(false);
        setReceiptOrder(savedBill);

        // Clear register state for next transaction
        resetBill();
        setMobileCartOpen(false);

        // 2. TRIGGER PRINT IF REQUESTED
        if (shouldPrint) {
          triggerThermalPrint(savedBill);
        }
        return true;
      } catch (err) {
        setIsProcessingPayment(false);
        store.addToast(
          'Checkout Failed',
          err instanceof Error ? err.message : 'Could not save this bill. Stock or connection issue — nothing was charged.',
          'error'
        );
        return false;
      }
    }
  };

  // Keyboard shortcuts: '/' search, F2 pay & print, F4 pay without print,
  // Esc clears search. Re-bound each render so the handlers see current state.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      // Barcode scanner with no box focused: keys arrive within a few ms.
      if (!isTyping && !activeVariantProduct && !receiptOrder && !upiPrompt) {
        const now = Date.now();
        const buf = scanBuffer.current;
        if (now - buf.at > 80) buf.text = '';
        buf.at = now;
        if (e.key.length === 1 && /[A-Za-z0-9-]/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          buf.text += e.key;
        } else if (e.key === 'Enter' && buf.text.length >= 4) {
          const code = buf.text;
          buf.text = '';
          if (addScannedCode(code)) {
            e.preventDefault();
            return;
          }
        }
      }

      if (e.key === '/' && !isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current && search) {
        setSearch('');
      } else if (e.key === 'F2' || e.key === 'F4') {
        e.preventDefault(); // F-keys otherwise trigger browser actions
        if (canSettle && !receiptOrder && !upiPrompt) requestSave(e.key === 'F2' && printOnPay);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Printing: the same bill and shop lines as every other print (utils/printBill).
  const triggerThermalPrint = (customOrder?: Order) => {
    const orderToPrint = customOrder || receiptOrder;
    if (!orderToPrint) return;

    setIsPrinting(true);
    setPrintError(null);

    printBill(orderToPrint, settings, 'SLIP')
      .then(() => {
        setIsPrinting(false);
        store.addToast('Receipt Printed', 'Sent to the slip printer.', 'success');
      })
      .catch(() => {
        setIsPrinting(false);
        setPrintError('Printing failed. Thermal printer timeout or unavailable.');
        store.addToast('Printing Failed', 'Unable to reach printer. You can retry print.', 'error');
      });
  };

  const triggerTaxInvoicePrint = (customOrder?: Order) => {
    const orderToPrint = customOrder || receiptOrder;
    if (!orderToPrint) return;

    setIsPrinting(true);
    setPrintError(null);

    printBill(orderToPrint, settings, 'TAX_INVOICE')
      .then(() => {
        setIsPrinting(false);
        store.addToast('Tax Invoice Generated', 'Sent to A4 Invoice Printer.', 'success');
      })
      .catch(() => {
        setIsPrinting(false);
        setPrintError('Invoice generation failed.');
      });
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200">
      {/* POS Screen Header Bar */}
      <div className="bg-[#111111] text-[#E2E2E4] p-3.5 sm:p-4 border border-[#111111] flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-[#D5D5D8] text-[#111111] flex items-center justify-center font-black text-xs font-display">
            SD
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display font-extrabold text-base sm:text-lg tracking-tight">
                POS BILLING TERMINAL
              </span>
              <span className="text-[9px] font-mono px-1.5 py-0.5 bg-neutral-800 text-neutral-300">
                VISAKHAPATNAM
              </span>
            </div>
            <div className="text-[10px] font-mono text-neutral-400">
              PRINTER: {settings.printer?.name || 'POS-80 THERMAL'} (ONLINE)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {cart.length > 0 && (
            <button
              onClick={handleClearCart}
              className="text-[11px] font-mono px-3 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 transition-colors"
            >
              CLEAR REGISTER
            </button>
          )}

          {/* iPad Portrait Cart Opener */}
          <button
            onClick={() => setMobileCartOpen(true)}
            className="lg:hidden bg-[#D5D5D8] text-[#111111] px-3.5 py-1.5 text-xs font-mono font-bold flex items-center gap-2 shadow-sm"
          >
            <ShoppingBag size={14} />
            <span>BILL ({totalItemCount}) · {formatINR(amountToPay)}</span>
          </button>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate('/bills')}
            className="text-xs bg-neutral-800 text-[#E2E2E4] border-neutral-700 hover:bg-neutral-700"
          >
            BILLS HISTORY
          </Button>
        </div>
      </div>

      {/* Main Split: Left Catalog Grid vs Right Sticky Cart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* =========================================================================
            LEFT AREA (COL 7): PRODUCT CATALOG & TOUCH SELECTION
        ========================================================================= */}
        <div className="lg:col-span-7 space-y-4">
          {/* Search + Category on one row: type to narrow, dropdown to scope.
              Category is a dropdown since the live catalog has too many
              categories for a row of tabs to scale. */}
          <div className="flex flex-col sm:flex-row gap-2 font-mono text-xs">
            <div className="flex-1 flex items-center gap-3 bg-[#D5D5D8] px-3 py-2 border border-[rgba(0,0,0,0.18)] focus-within:border-[#111111]">
              <Search size={16} className="text-[#4A4844] shrink-0" />
              <input
                type="text"
                ref={searchInputRef}
                placeholder="Search product or scan a tag barcode...  ( / )"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleScan();
                  }
                }}
                className="w-full bg-transparent font-mono text-xs focus:outline-none placeholder:text-[#4A4844]"
              />
              {search && (
                <button onClick={() => setSearch('')} className="text-[#4A4844] hover:text-[#111111]" title="Clear search">
                  <X size={15} />
                </button>
              )}
            </div>
            <select
              value={activeCategory}
              onChange={(e) => setActiveCategory(e.target.value)}
              aria-label="Category"
              className="sm:w-[200px] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] px-3 py-2 text-xs font-mono font-bold uppercase tracking-wider focus:outline-none focus:border-[#111111]"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'ALL' ? 'ALL CATEGORIES' : cat}
                </option>
              ))}
            </select>
            <select
              value={activeSize}
              onChange={(e) => setActiveSize(e.target.value)}
              aria-label="Size"
              className="sm:w-[130px] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] px-3 py-2 text-xs font-mono font-bold uppercase tracking-wider focus:outline-none focus:border-[#111111]"
            >
              <option value="ALL">ALL SIZES</option>
              {sizes.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-[#4A4844] -mt-2">
            <span>
              {filteredProducts.length} product{filteredProducts.length === 1 ? '' : 's'}
              {activeCategory !== 'ALL' && ` in ${activeCategory}`}
              {activeSize !== 'ALL' && ` · size ${activeSize} in stock`}
            </span>
            {(search || activeCategory !== 'ALL' || activeSize !== 'ALL') && (
              <button
                onClick={() => {
                  setSearch('');
                  setActiveCategory('ALL');
                  setActiveSize('ALL');
                }}
                className="underline hover:text-[#111111]"
              >
                Clear filters
              </button>
            )}
          </div>

          {filteredProducts.length === 0 && (
            <div className="py-12 text-center font-mono text-xs text-[#4A4844] border border-dashed border-[rgba(0,0,0,0.18)]">
              No products match{search ? ` "${search}"` : ''}{activeCategory !== 'ALL' ? ` in ${activeCategory}` : ''}
              {activeSize !== 'ALL' ? ` with size ${activeSize} in stock` : ''}.
            </div>
          )}

          {/* Touch-First Product Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 max-h-[calc(100vh-230px)] overflow-y-auto pr-1">
            {productPage.rows.map((prod) => (
              <div
                key={prod.id}
                onClick={() => handleProductTap(prod)}
                className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] hover:border-[#111111] p-2.5 flex flex-col justify-between cursor-pointer group transition-all shadow-xs select-none active:scale-[0.99]"
              >
                <div className="aspect-square bg-[#D5D5D8] overflow-hidden border border-[rgba(0,0,0,0.1)] relative">
                  <img
                    src={prod.image}
                    alt={prod.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute bottom-1.5 right-1.5 bg-[#111111]/90 text-[#E2E2E4] text-[9px] font-mono px-1.5 py-0.5">
                    {prod.needsSizeCounts ? 'NEEDS SIZE COUNTS' : `${prod.totalStock} in stock`}
                  </div>
                </div>

                <div className="mt-2.5 space-y-1">
                  <div className="text-[9px] font-mono text-[#4A4844] uppercase tracking-wider truncate">
                    {prod.sku}
                  </div>
                  <h4 className="font-bold text-xs text-[#111111] group-hover:underline line-clamp-1">
                    {prod.name}
                  </h4>
                  <div className="flex items-center justify-between font-mono text-xs pt-0.5">
                    <span className="font-black text-[#111111]">{formatINR(prod.price)}</span>
                    <span className="text-[10px] text-[#4A4844] bg-[#D5D5D8] px-1.5 py-0.5 border border-[rgba(0,0,0,0.1)]">
                      {singleItemVariant(prod.variants)
                        ? 'single item'
                        : productColors(prod).length > 1
                        ? `${productColors(prod).length} colours`
                        : `${prod.variants.length} ${prod.variants.length === 1 ? 'size' : 'sizes'}`}
                    </span>
                  </div>

                  {/* Inline quick-tap size chips for rapid 1-tap addition */}
                  {prod.variants.length > 1 && productColors(prod).length === 1 && !singleItemVariant(prod.variants) && (
                    <div className="pt-1.5 flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                      {prod.variants.map((v) => (
                        <button
                          key={v.id}
                          disabled={v.stock <= 0}
                          onClick={() => handleAddVariantToCart(prod, v)}
                          className="px-2 py-1 bg-[#D5D5D8] hover:bg-[#111111] hover:text-[#E2E2E4] border border-[rgba(0,0,0,0.18)] text-[10px] font-bold disabled:opacity-30 transition-colors"
                          title={`${v.color} - ${v.stock} in stock`}
                        >
                          {v.size}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          {productPage.pager}
        </div>

        {/* =========================================================================
            RIGHT AREA (COL 5): STICKY CART & MULTI-TENDER PAYMENT REGISTER
        ========================================================================= */}
        <div
          className={`lg:col-span-5 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] flex flex-col shadow-subtle lg:sticky lg:top-20 max-h-[calc(100vh-100px)] overflow-y-auto ${
            mobileCartOpen
              ? 'fixed inset-0 z-50 p-4 bg-[#D5D5D8] overflow-y-auto'
              : 'hidden lg:flex'
          }`}
        >
          {/* Mobile Close Cart Header */}
          <div className="lg:hidden flex items-center justify-between pb-3 mb-2 border-b border-[rgba(0,0,0,0.18)]">
            <span className="font-display font-extrabold text-sm uppercase">CURRENT BILL REGISTER</span>
            <button
              onClick={() => setMobileCartOpen(false)}
              className="p-2 border border-[rgba(0,0,0,0.18)]"
            >
              <X size={18} />
            </button>
          </div>

          {/* 1. COMPACT CUSTOMER SELECTOR */}
          <div className="sticky top-0 z-20 p-3.5 border-b border-[rgba(0,0,0,0.18)] bg-[#E2E2E4] space-y-2 select-none">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-widest text-[#4A4844] flex items-center gap-1.5">
                <User size={12} /> MEMBER PROFILE
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsGuest(!isGuest)}
                  className="text-[10px] font-mono uppercase underline text-[#4A4844] hover:text-[#111111]"
                >
                  {isGuest ? 'SELECT REGISTERED' : 'WALK-IN GUEST'}
                </button>
                <button
                  onClick={() => setIsAddingCustomer(!isAddingCustomer)}
                  className="text-[10px] font-mono uppercase bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] px-2 py-0.5 hover:border-[#111111] flex items-center gap-1"
                >
                  <UserPlus size={10} /> + ADD
                </button>
              </div>
            </div>

            {/* Quick Add Customer Inline Drawer */}
            {isAddingCustomer && (
              <form onSubmit={handleQuickAddCustomer} className="p-2.5 bg-[#D5D5D8] border border-[#111111] space-y-2">
                <div className="text-[10px] font-mono font-bold uppercase">QUICK REGISTER PATRON</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Full Name *"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="p-1.5 border border-[rgba(0,0,0,0.18)] font-mono text-xs focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Phone (e.g. 98200...)"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="p-1.5 border border-[rgba(0,0,0,0.18)] font-mono text-xs focus:outline-none"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingCustomer(false)}
                    className="px-2 py-1 text-[10px] font-mono border border-[rgba(0,0,0,0.18)]"
                  >
                    CANCEL
                  </button>
                  <button
                    type="submit"
                    className="px-3 py-1 text-[10px] font-mono bg-[#111111] text-[#E2E2E4] font-bold"
                  >
                    SAVE & SELECT
                  </button>
                </div>
              </form>
            )}

            {isGuest ? (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Guest Name"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="p-2 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] text-xs font-mono focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Guest Phone"
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  className="p-2 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] text-xs font-mono focus:outline-none"
                />
              </div>
            ) : (
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-2 text-xs font-mono focus:outline-none"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.phone} ({c.segment})
                  </option>
                ))}
              </select>
            )}

            {/* Customer GST (B2B) - off by default; OWNER: custom date bill */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer select-none w-fit">
                <button
                  type="button"
                  role="switch"
                  aria-checked={gstEnabled}
                  onClick={() => setGstEnabled(!gstEnabled)}
                  className={`relative w-8 h-4 border border-[#111111] transition-colors ${gstEnabled ? 'bg-[#111111]' : 'bg-[#D5D5D8]'}`}
                >
                  <span
                    className={`absolute top-[1px] w-3 h-3 transition-all ${gstEnabled ? 'left-[17px] bg-[#E2E2E4]' : 'left-[1px] bg-[#111111]'}`}
                  />
                </button>
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#4A4844]">ADD CUSTOMER GST</span>
              </label>
              {isOwner && (
                <label className="flex items-center gap-2 cursor-pointer select-none w-fit">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={customDateOn}
                    onClick={() => {
                      if (!customDateOn && !customDateValue) {
                        setCustomDateValue(toIstDateTime(new Date()).slice(0, 16).replace(' ', 'T'));
                      }
                      setCustomDateOn(!customDateOn);
                    }}
                    className={`relative w-8 h-4 border border-[#111111] transition-colors ${customDateOn ? 'bg-[#111111]' : 'bg-[#D5D5D8]'}`}
                  >
                    <span
                      className={`absolute top-[1px] w-3 h-3 transition-all ${customDateOn ? 'left-[17px] bg-[#E2E2E4]' : 'left-[1px] bg-[#111111]'}`}
                    />
                  </button>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-[#4A4844]">CUSTOM DATE BILL</span>
                </label>
              )}
              </div>
              {isOwner && customDateOn && (
                <div>
                  <input
                    type="datetime-local"
                    value={customDateValue}
                    onChange={(e) => setCustomDateValue(e.target.value)}
                    aria-label="Bill date and time"
                    className={`w-full p-2 bg-[#D5D5D8] border text-xs font-mono focus:outline-none ${
                      billedAtIso ? 'border-[#111111]' : 'border-red-600'
                    }`}
                  />
                  <div className={`text-[9px] font-mono mt-0.5 ${billedAtIso ? 'text-[#4A4844]' : 'text-red-700'}`}>
                    {billedAtIso
                      ? `This bill is saved with this date and time (IST) and numbered in the ${customDateValue.slice(0, 7)} series. Turns off after the bill.`
                      : 'Pick the date and time for this bill.'}
                    {billedAtIso && customDateValue.slice(0, 10) > istToday() ? ' Note: this date is in the future.' : ''}
                  </div>
                </div>
              )}
              {gstEnabled && (
                <div>
                  <input
                    type="text"
                    maxLength={15}
                    autoFocus={!customerGstin}
                    placeholder="Customer GSTIN (15 characters)"
                    value={customerGstin}
                    onChange={(e) => setCustomerGstin(normalizeGstin(e.target.value))}
                    className={`w-full p-2 bg-[#D5D5D8] border text-xs font-mono uppercase tracking-wider focus:outline-none ${
                      customerGstin && gstinInvalid ? 'border-red-600' : 'border-[rgba(0,0,0,0.18)] focus:border-[#111111]'
                    }`}
                  />
                  <div className={`text-[9px] font-mono mt-0.5 ${gstinInvalid ? 'text-red-700' : 'text-[#4A4844]'}`}>
                    {!customerGstin
                      ? 'Enter the customer\'s GSTIN to show it on the invoice.'
                      : gstinInvalid
                      ? `${customerGstin.length}/15 — not a valid GSTIN yet`
                      : isGuest
                      ? 'Valid. Printed on this bill only (walk-in guest).'
                      : 'Valid. Printed on the bill and saved to this customer.'}
                  </div>
                </div>
              )}
            </div>
          </div>

          {cart.length > 0 && (
            <div className="px-3.5 pt-2.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-[#4A4844]">
              <span>
                {totalItemCount} item{totalItemCount === 1 ? '' : 's'} in bill
              </span>
              <button
                type="button"
                onClick={handleClearBill}
                className="flex items-center gap-1 font-bold text-[#111111] hover:text-red-700"
              >
                <Trash2 size={11} /> CLEAR BILL
              </button>
            </div>
          )}

          {/* 2. CART ITEMS LIST */}
          <div className="p-3.5 shrink-0 overflow-y-auto max-h-[min(220px,30vh)] divide-y divide-[rgba(0,0,0,0.1)]">
            {cart.length === 0 ? (
              <div className="py-10 text-center font-mono text-[#4A4844] space-y-1.5">
                <ShoppingBag size={24} className="mx-auto text-[rgba(0,0,0,0.18)]" />
                <div className="text-xs font-bold text-[#111111]">BILL REGISTER IS EMPTY</div>
                <div className="text-[11px]">Tap garments from the left catalog to add to bill</div>
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.variant.id} className="py-2.5 space-y-1.5 font-mono text-xs">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-[#111111] truncate">{item.product.name}</div>
                      <div className="text-[10px] text-[#4A4844] flex items-center gap-1.5 mt-0.5">
                        {variantLabel(item.variant.size, item.variant.color) && (
                          <>
                            <span className="font-bold bg-[#111111] text-[#E2E2E4] px-1">
                              {variantLabel(item.variant.size, item.variant.color)}
                            </span>
                            <span>·</span>
                          </>
                        )}
                        <span>{formatINR(item.variant.price)}</span>
                      </div>
                    </div>

                    {/* Touch-Friendly Stepper */}
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleUpdateQuantity(item.variant.id, -1)}
                        className="w-7 h-7 border border-[rgba(0,0,0,0.18)] hover:bg-[#D5D5D8] active:bg-[#111111] active:text-[#E2E2E4] flex items-center justify-center text-[#111111] font-bold text-sm"
                        aria-label="Decrease quantity"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="w-6 text-center font-bold text-xs">{item.quantity}</span>
                      <button
                        onClick={() => handleUpdateQuantity(item.variant.id, 1)}
                        className="w-7 h-7 border border-[rgba(0,0,0,0.18)] hover:bg-[#D5D5D8] active:bg-[#111111] active:text-[#E2E2E4] flex items-center justify-center text-[#111111] font-bold text-sm"
                        aria-label="Increase quantity"
                      >
                        <Plus size={12} />
                      </button>
                    </div>

                    {/* Line Total & Remove */}
                    <div className="text-right shrink-0 flex items-center gap-2">
                      <div>
                        {item.itemDiscount && item.itemDiscount > 0 ? (
                          <div>
                            <div className="text-[10px] text-[#4A4844] line-through">
                              {formatINR(item.variant.price * item.quantity)}
                            </div>
                            <div className="font-bold text-emerald-700">
                              {formatINR(item.variant.price * item.quantity - item.itemDiscount)}
                            </div>
                          </div>
                        ) : (
                          <span className="font-bold text-[#111111]">
                            {formatINR(item.variant.price * item.quantity)}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleRemoveItem(item.variant.id)}
                        className="text-[#4A4844] hover:text-red-600 p-1"
                        aria-label="Remove item"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* Item-level discount trigger & active badge */}
                  <div className="flex items-center justify-between text-[10px] pt-0.5">
                    {item.itemDiscount && item.itemDiscount > 0 ? (
                      <div className="flex items-center gap-1.5 bg-emerald-50 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded-xs">
                        <span className="font-bold">
                          -{formatINR(item.itemDiscount)} ({item.itemDiscountReason || 'Special Disc'})
                        </span>
                        <button
                          onClick={() => handleRemoveItemDiscount(item.variant.id)}
                          className="text-emerald-900 hover:text-red-600 underline font-bold ml-1"
                          title="Clear item discount"
                        >
                          ×
                        </button>
                      </div>
                    ) : (
                      <span className="text-[9px] text-[#4A4844]">NO ITEM DISCOUNT</span>
                    )}

                    <button
                      onClick={() => handleOpenItemDiscount(item)}
                      className={`px-1.5 py-0.5 border text-[9px] font-bold uppercase transition-colors ${
                        item.itemDiscount
                          ? 'bg-emerald-600 text-[#E2E2E4] border-emerald-600'
                          : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)] hover:border-[#111111] hover:text-[#111111]'
                      }`}
                    >
                      <Percent size={9} className="inline mr-0.5" />
                      {item.itemDiscount ? 'EDIT DISC' : '+ ITEM DISC'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* 3. ADVANCED CUSTOM DISCOUNT & LEDGER SUMMARY */}
          <div className="p-3.5 border-t border-[rgba(0,0,0,0.18)] bg-[#E2E2E4] space-y-3 font-mono text-xs">
            {/* Discount Engine Header & Mode Switch */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[#111111] font-bold text-[11px] uppercase tracking-wide">
                  <Tag size={12} />
                  <span>CUSTOM BILL DISCOUNT</span>
                </div>
                <div className="flex items-center border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountType('PERCENT');
                      if (discountType === 'FIXED') setDiscountValue(0);
                    }}
                    className={`px-2 py-0.5 transition-colors ${
                      discountType === 'PERCENT'
                        ? 'bg-[#111111] text-[#E2E2E4]'
                        : 'text-[#4A4844] hover:text-[#111111]'
                    }`}
                  >
                    % PERCENT
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscountType('FIXED');
                      if (discountType === 'PERCENT') setDiscountValue(0);
                    }}
                    className={`px-2 py-0.5 transition-colors ${
                      discountType === 'FIXED'
                        ? 'bg-[#111111] text-[#E2E2E4]'
                        : 'text-[#4A4844] hover:text-[#111111]'
                    }`}
                  >
                    ₹ FLAT CASH
                  </button>
                </div>
              </div>

              {/* Presets & Custom Value Row */}
              <div className="flex flex-wrap items-center gap-1">
                {discountType === 'PERCENT' ? (
                  <>
                    {[0, 5, 10, 15, 20, 25, 30, 50].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setDiscountValue(pct)}
                        className={`px-1.5 py-0.5 border text-[10px] transition-colors ${
                          discountValue === pct
                            ? 'bg-[#111111] text-[#E2E2E4] border-[#111111] font-bold'
                            : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                        }`}
                      >
                        {pct === 0 ? '0%' : `${pct}%`}
                      </button>
                    ))}
                    <div className="flex items-center ml-auto border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] px-1.5 py-0.5">
                      <span className="text-[10px] text-[#4A4844] mr-1">CUSTOM:</span>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        placeholder="%"
                        value={discountValue || ''}
                        onChange={(e) => setDiscountValue(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                        className="w-10 text-[10px] font-mono font-bold text-right focus:outline-none"
                      />
                      <span className="text-[10px] font-bold text-[#111111] ml-0.5">%</span>
                    </div>
                  </>
                ) : (
                  <>
                    {[0, 100, 250, 500, 1000].map((flat) => (
                      <button
                        key={flat}
                        type="button"
                        onClick={() => setDiscountValue(flat)}
                        className={`px-1.5 py-0.5 border text-[10px] transition-colors ${
                          discountValue === flat
                            ? 'bg-[#111111] text-[#E2E2E4] border-[#111111] font-bold'
                            : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                        }`}
                      >
                        {flat === 0 ? '₹0' : `₹${flat}`}
                      </button>
                    ))}
                    <div className="flex items-center ml-auto border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] px-1.5 py-0.5">
                      <span className="text-[10px] text-[#4A4844] mr-1">CUSTOM:</span>
                      <span className="text-[10px] font-bold text-[#111111] mr-0.5">₹</span>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max={subtotalAfterItemDisc}
                        placeholder="0"
                        value={discountValue || ''}
                        onChange={(e) => setDiscountValue(Math.min(subtotalAfterItemDisc, Math.max(0, Number(e.target.value) || 0)))}
                        className="w-14 text-[10px] font-mono font-bold text-right focus:outline-none"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Discount Reason & Authorization Code */}
              {(discountValue > 0 || totalDiscountAmount > 0) && (
                <div className="pt-1 space-y-1.5 border-t border-[rgba(0,0,0,0.1)]">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-[#4A4844] font-bold uppercase shrink-0">REASON:</span>
                    <select
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      className="w-full bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-1 text-[10px] font-mono focus:outline-none"
                    >
                      {DISCOUNT_REASONS.map((reason) => (
                        <option key={reason} value={reason}>
                          {reason}
                        </option>
                      ))}
                    </select>
                  </div>

                  {discountReason === 'CUSTOM' && (
                    <input
                      type="text"
                      placeholder="Write authorization remark / promo code (e.g. VIP-FLAGSHIP-20)..."
                      value={customDiscountReason}
                      onChange={(e) => setCustomDiscountReason(e.target.value)}
                      className="w-full p-1 bg-[#D5D5D8] border border-[#111111] text-[10px] font-mono focus:outline-none"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Calculations Ledger */}
            <div className="space-y-1 pt-2 border-t border-[rgba(0,0,0,0.1)] text-[11px]">
              <div className="flex justify-between text-[#4A4844]">
                <span>GROSS SUBTOTAL ({totalItemCount} ITEMS):</span>
                <span className="font-semibold text-[#111111]">{formatINR(grossSubtotal)}</span>
              </div>

              {itemDiscountsTotal > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>ITEM-LEVEL SAVINGS:</span>
                  <span>-{formatINR(itemDiscountsTotal)}</span>
                </div>
              )}

              {billDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>
                    BILL DISCOUNT ({discountType === 'PERCENT' ? `${discountValue}%` : formatINR(discountValue)})
                    {discountReason !== 'NONE' && (
                      <span className="ml-1 text-[9px] bg-emerald-100 text-emerald-900 px-1 py-0.2 border border-emerald-300">
                        {discountReason === 'CUSTOM' && customDiscountReason ? customDiscountReason : discountReason}
                      </span>
                    )}:
                  </span>
                  <span className="font-semibold">-{formatINR(billDiscountAmount)}</span>
                </div>
              )}

              {totalDiscountAmount > 0 && (
                <div className="flex justify-between font-bold text-emerald-800 bg-emerald-50 px-2 py-1 border border-emerald-200">
                  <span>TOTAL SAVINGS APPLIED:</span>
                  <span>-{formatINR(totalDiscountAmount)}</span>
                </div>
              )}

              <div className="flex justify-between text-[#4A4844]">
                <span>TAXABLE VALUE:</span>
                <span>{formatINR(taxableAmount)}</span>
              </div>

              <div className="flex justify-between items-center text-[#4A4844]">
                <span className="flex items-center gap-1.5">
                  GST INCLUDED ({formatRate(taxRate)}%{customTaxRate !== null ? ' CUSTOM' : ' SLAB'}):
                  {isOwner && !isEditingTax && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomTaxInput(customTaxRate !== null ? String(customTaxRate) : '');
                        setIsEditingTax(true);
                      }}
                      className="text-[9px] font-bold uppercase border border-[#111111] px-1 py-0.5 text-[#111111] hover:bg-[#111111] hover:text-[#E2E2E4]"
                    >
                      CUSTOM TAX
                    </button>
                  )}
                  {isOwner && customTaxRate !== null && !isEditingTax && (
                    <button
                      type="button"
                      onClick={handleClearCustomTax}
                      className="text-[9px] font-bold uppercase underline text-[#4A4844] hover:text-[#111111]"
                    >
                      USE SLAB
                    </button>
                  )}
                </span>
                <span>{formatINR(taxAmount)}</span>
              </div>

              {isEditingTax && (
                <div className="flex items-center gap-1.5 border border-[#111111] bg-[#D5D5D8] px-1.5 py-1">
                  <span className="text-[10px] text-[#4A4844] shrink-0">TAX % FOR THIS BILL:</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    autoFocus
                    value={customTaxInput}
                    onChange={(e) => setCustomTaxInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleApplyCustomTax()}
                    className="w-16 bg-transparent text-[10px] font-mono font-bold text-right focus:outline-none"
                  />
                  <button type="button" onClick={handleApplyCustomTax} className="text-[#111111]" title="Apply">
                    <Check size={12} />
                  </button>
                  <button type="button" onClick={() => setIsEditingTax(false)} className="text-[#4A4844]" title="Cancel">
                    <X size={12} />
                  </button>
                </div>
              )}

              <div className="flex justify-between text-[10px] text-[#4A4844]">
                <span>
                  CGST {formatRate(taxRate / 2)}% + SGST {formatRate(taxRate / 2)}%
                  {customTaxRate === null &&
                    (grandTotal <= settings.taxThreshold
                      ? ` · BILL UP TO ${formatINR(settings.taxThreshold)}`
                      : ` · BILL ABOVE ${formatINR(settings.taxThreshold)}`)}
                </span>
                <span>
                  {formatINR(splitCgstSgst(taxAmount).cgst)} + {formatINR(splitCgstSgst(taxAmount).sgst)}
                </span>
              </div>

              {/* DOMINANT GRAND TOTAL - GST is already inside it */}
              <div className="flex justify-between items-baseline pt-2 border-t-2 border-[#111111]">
                <span className="font-bold text-sm text-[#111111] uppercase tracking-wider">
                  {cardCharge > 0 ? 'BILL TOTAL:' : 'TOTAL DUE:'}
                </span>
                <span className={`font-black tracking-tight text-[#111111] ${cardCharge > 0 ? 'text-lg' : 'text-2xl sm:text-3xl'}`}>
                  {formatINR(grandTotal)}
                </span>
              </div>

              {/* Card extra (Settings -> Card): only on the card part, no GST */}
              {cardCharge > 0 && (
                <>
                  <div className="flex justify-between text-[#4A4844]">
                    <span>
                      CARD EXTRA {formatRate(cardChargePct)}%{cardPart < grandTotal ? ` ON ${formatINR(cardPart)} CARD` : ''}:
                    </span>
                    <span className="font-semibold text-[#111111]">+{formatINR(cardCharge)}</span>
                  </div>
                  <div className="flex justify-between items-baseline pt-2 border-t-2 border-[#111111]">
                    <span className="font-bold text-sm text-[#111111] uppercase tracking-wider">TOTAL TO PAY:</span>
                    <span className="font-black text-2xl sm:text-3xl text-[#111111] tracking-tight">
                      {formatINR(amountToPay)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* 4. MULTI-TENDER PAYMENT SECTION */}
            <div className="pt-2 border-t border-[rgba(0,0,0,0.18)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-widest text-[#4A4844] font-bold">
                  PAYMENT TENDER
                </span>
                <button
                  type="button"
                  onClick={handleAddPaymentSplit}
                  className="text-[10px] uppercase font-bold text-[#111111] underline hover:text-neutral-700 flex items-center gap-1"
                >
                  <Plus size={11} /> ADD PAYMENT METHOD
                </button>
              </div>

              {/* 1-tap tender boxes; SPLIT = cash + UPI, type one, the other is the rest */}
              <div className="grid grid-cols-5 gap-1.5">
                {(['UPI', 'CARD', 'CASH', 'OTHER'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleSetSinglePaymentMethod(m)}
                    className={`py-1.5 px-1 border text-center font-bold text-[10px] transition-colors ${
                      paymentSplits.length === 1 && paymentSplits[0].method === m
                        ? 'bg-[#111111] text-[#E2E2E4] border-[#111111]'
                        : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleStartSplit}
                  className={`py-1.5 px-1 border text-center font-bold text-[10px] transition-colors ${
                    paymentSplits.length > 1
                      ? 'bg-[#111111] text-[#E2E2E4] border-[#111111]'
                      : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                  }`}
                >
                  SPLIT
                </button>
              </div>
              {paymentSplits.length === 2 && (
                <div className="text-[9px] text-[#4A4844]">Type one amount - the other part fills in with the rest.</div>
              )}

              {/* Payment Splits Rows */}
              <div className="space-y-1.5 max-h-[140px] overflow-y-auto">
                {paymentSplits.map((split) => (
                  <div key={split.id} className="flex items-center gap-2 bg-[#D5D5D8] p-1.5 border border-[rgba(0,0,0,0.18)]">
                    <select
                      value={split.method}
                      onChange={(e) =>
                        handleUpdateSplit(split.id, {
                          method: e.target.value as any,
                        })
                      }
                      className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] text-[10px] font-bold p-1 focus:outline-none"
                    >
                      <option value="UPI">UPI / QR</option>
                      <option value="CASH">CASH</option>
                      <option value="CARD">CARD POS</option>
                      <option value="OTHER">OTHER</option>
                    </select>

                    <div className="flex-1 flex items-center gap-1 font-mono text-xs">
                      <span className="text-[#4A4844]">₹</span>
                      <input
                        type="number"
                        min="0"
                        placeholder="Amount"
                        value={split.amount || ''}
                        onChange={(e) =>
                          handleUpdateSplit(split.id, {
                            amount: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full bg-transparent font-bold focus:outline-none"
                      />
                      {split.method === 'CARD' && cardChargePct > 0 && (Number(split.amount) || 0) > 0 && (
                        <span className="shrink-0 text-[9px] text-[#4A4844]" title="Card extra from Settings -> Card">
                          +{formatINR(cardExtraFor(Number(split.amount) || 0, cardChargePct))} = {formatINR((Number(split.amount) || 0) + cardExtraFor(Number(split.amount) || 0, cardChargePct))} ON MACHINE
                        </span>
                      )}
                    </div>

                    {paymentSplits.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemovePaymentSplit(split.id)}
                        className="text-[#4A4844] hover:text-red-600 p-1"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Cash Change Tender Calculation (When Cash is selected) */}
              {cashSplit && (
                <div className="p-2 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#4A4844]">CASH RECEIVED:</span>
                    <div className="flex items-center gap-1">
                      <span>₹</span>
                      <input
                        type="number"
                        placeholder={String(cashAmountExpected)}
                        value={cashTendered}
                        onChange={(e) => setCashTendered(e.target.value)}
                        className="w-24 p-1 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] text-right font-bold focus:outline-none"
                      />
                    </div>
                  </div>
                  {numCashTendered > 0 && (
                    <div className="flex items-center justify-between font-bold text-emerald-800 pt-1 border-t border-[rgba(0,0,0,0.1)]">
                      <span>CHANGE TO RETURN:</span>
                      <span className="text-sm font-black">{formatINR(changeToReturn)}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Dynamic Status: Paid vs Remaining Due */}
              <div className="pt-1 flex items-center justify-between text-[11px] font-bold">
                <span className="text-[#4A4844]">TOTAL TENDERED{cardCharge > 0 ? ' (WITH CARD EXTRA)' : ''}:</span>
                <span>{formatINR(amountPaid + cardCharge)}</span>
              </div>

              {remainingDue > 0 && (
                <div className="flex items-center justify-between text-[11px] font-bold text-rose-700 bg-rose-50 p-1.5 border border-rose-200">
                  <span className="flex items-center gap-1">
                    <AlertCircle size={13} />
                    <span>REMAINING DUE:</span>
                  </span>
                  <span>{formatINR(remainingDue)}</span>
                </div>
              )}
            </div>

            {/* 5. PAY & PRINT BUTTONS (SAVED FIRST) - pinned to the bottom of
                the panel so they stay clickable however tall the bill gets. */}
            <div className="sticky bottom-0 z-10 -mx-3.5 px-3.5 pt-2 pb-1 bg-[#E2E2E4] border-t border-[rgba(0,0,0,0.18)] space-y-2">
              {/* Dominant PAY & PRINT Button */}
              <button
                type="button"
                disabled={!canSettle}
                onClick={() => requestSave(printOnPay)}
                className="w-full py-3.5 bg-[#111111] text-[#E2E2E4] font-mono font-bold text-sm tracking-widest uppercase hover:bg-neutral-800 disabled:opacity-30 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2.5 shadow-md active:scale-[0.99] cursor-pointer"
              >
                {isProcessingPayment ? (
                  <>
                    <RefreshCw size={16} className="animate-spin" />
                    <span>{printOnPay ? 'SAVING & PRINTING...' : 'SAVING...'}</span>
                  </>
                ) : (
                  <>
                    <Printer size={16} />
                    <span>{printOnPay ? 'PAY & PRINT' : 'PAY & SAVE'} [{formatINR(amountToPay)}]</span>
                    <kbd className="ml-1 px-1 border border-[#E2E2E4]/40 text-[10px] font-mono opacity-70">F2</kbd>
                  </>
                )}
              </button>

              {/* PAY WITHOUT PRINT Button (auto-print on; with it off, the
                  main button already saves without printing) */}
              {printOnPay && (
                <button
                  type="button"
                  disabled={!canSettle}
                  onClick={() => requestSave(false)}
                  className="w-full py-2 bg-[#D5D5D8] text-[#111111] border border-[rgba(0,0,0,0.18)] hover:border-[#111111] font-mono font-bold text-xs uppercase disabled:opacity-30 transition-colors"
                >
                  PAY WITHOUT PRINT
                  <kbd className="ml-2 px-1 border border-[rgba(0,0,0,0.18)] text-[10px] font-mono opacity-70">F4</kbd>
                </button>
              )}

              {remainingDue > 0 && cart.length > 0 && (
                <div className="text-[10px] text-center text-rose-600 font-mono">
                  * Full amount must be tendered to settle bill.
                </div>
              )}
              {billedAtIso && cart.length > 0 && (
                <div className="text-[10px] text-center font-mono font-bold text-[#111111]">
                  CUSTOM DATE: {customDateValue.replace('T', ' ')} IST
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* UPI: pick the shop UPI ID, the customer scans the QR, then PAID */}
      {upiPrompt && (
        <UpiPayModal
          amount={upiAmount}
          payeeName={settings.bill.companyName || settings.storeName}
          accounts={upiAccounts}
          print={upiPrompt.print}
          busy={isProcessingPayment}
          canManage={!!currentStaff?.permissions.includes('SETTINGS')}
          onPaid={async (upiId) => {
            const saved = await handleCompletePayment(upiPrompt.print, upiId);
            if (saved) setUpiPrompt(null);
          }}
          onNotPaid={() => setUpiPrompt(null)}
          onManage={() => navigate('/settings?tab=UPI')}
        />
      )}

      {/* =========================================================================
          VARIANT SELECTION MODAL / DRAWER (Zero-friction 1-tap size selection)
      ========================================================================= */}
      {activeVariantProduct && (
        <Modal
          isOpen={!!activeVariantProduct}
          onClose={() => { setActiveVariantProduct(null); setPickerColor(null); }}
          title={`CHOOSE ${productColors(activeVariantProduct).length > 1 ? 'COLOUR & SIZE' : 'SIZE'} — ${activeVariantProduct.name}`}
        >
          <div className="space-y-4 font-mono text-xs">
            <div className="flex items-center gap-3 p-3 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)]">
              <img
                src={activeVariantProduct.image}
                alt={activeVariantProduct.name}
                className="w-14 h-14 object-cover border border-[rgba(0,0,0,0.18)]"
              />
              <div>
                <div className="font-bold text-sm text-[#111111]">{activeVariantProduct.name}</div>
                <div className="text-[11px] text-[#4A4844]">
                  SKU: {activeVariantProduct.sku} · {formatINR(activeVariantProduct.price)}
                </div>
                <div className="text-[10px] text-[#4A4844] mt-0.5">
                  Collection: {activeVariantProduct.collection}
                </div>
              </div>
            </div>

            {productColors(activeVariantProduct).length > 1 && (
              <div>
                <span className="text-[10px] uppercase tracking-widest text-[#4A4844] block mb-2 font-bold">
                  1. SELECT COLOUR:
                </span>
                <div className="flex flex-wrap gap-2">
                  {productColors(activeVariantProduct).map((c) => {
                    const colourStock = activeVariantProduct.variants
                      .filter((v) => v.color === c)
                      .reduce((sum, v) => sum + v.stock, 0);
                    return (
                      <button
                        key={c || 'none'}
                        onClick={() => setPickerColor(c)}
                        className={`px-3 py-2 border text-xs font-bold flex flex-col items-start ${
                          pickerColor === c
                            ? 'bg-[#111111] text-[#E2E2E4] border-[#111111]'
                            : 'border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                        } ${colourStock <= 0 ? 'opacity-50' : ''}`}
                      >
                        <span>{c || 'NO COLOUR'}</span>
                        <span className="text-[9px] font-normal">{colourStock <= 0 ? 'SOLD OUT' : `${colourStock} in stock`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <span className="text-[10px] uppercase tracking-widest text-[#4A4844] block mb-2 font-bold">
                {productColors(activeVariantProduct).length > 1 ? '2. SELECT SIZE:' : 'SELECT SIZE TO ADD TO CURRENT BILL:'}
              </span>
              {productColors(activeVariantProduct).length > 1 && pickerColor === null ? (
                <div className="p-3 border border-dashed border-[rgba(0,0,0,0.18)] text-[#4A4844]">Pick a colour first.</div>
              ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {activeVariantProduct.variants
                  .filter((v) => productColors(activeVariantProduct).length <= 1 || v.color === pickerColor)
                  .map((v) => (
                  <button
                    key={v.id}
                    disabled={v.stock <= 0}
                    onClick={() => handleAddVariantToCart(activeVariantProduct, v)}
                    className="p-3 border border-[rgba(0,0,0,0.18)] hover:border-[#111111] hover:bg-[#E2E2E4] active:bg-[#111111] active:text-[#E2E2E4] disabled:opacity-30 disabled:bg-neutral-100 flex flex-col items-center justify-center gap-1 transition-all cursor-pointer"
                  >
                    <span className="font-display font-black text-xl">
                      {v.size}
                    </span>
                    <span className="text-[10px] opacity-80">{v.color}</span>
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.2 mt-1 ${
                        v.stock <= 0
                          ? 'bg-red-100 text-red-700'
                          : isLowStock(v, settings.lowStockThreshold)
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-[#D5D5D8] text-[#111111]'
                      }`}
                    >
                      {v.stock <= 0 ? 'SOLD OUT' : `${v.stock} in stock`}
                    </span>
                  </button>
                ))}
              </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* =========================================================================
          COMPLETED TRANSACTION & 80mm THERMAL RECEIPT MODAL
      ========================================================================= */}
      {receiptOrder && (
        <Modal
          isOpen={!!receiptOrder}
          onClose={() => setReceiptOrder(null)}
          title="TRANSACTION SETTLED · THERMAL INVOICE ISSUED"
        >
          <div className="space-y-4 font-mono text-xs">
            {/* Print Error / Warning Banner if printing failed */}
            {printError && (
              <div className="p-3 bg-amber-50 border border-amber-300 text-amber-900 flex items-center justify-between no-print">
                <div className="flex items-center gap-2">
                  <AlertCircle size={15} />
                  <span>{printError} (Transaction remains saved)</span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => triggerThermalPrint()}
                  className="bg-[#D5D5D8] text-xs"
                >
                  <RefreshCw size={12} className="mr-1" /> Retry Print
                </Button>
              </div>
            )}

            {/* 80mm Stylized Thermal Paper Slip Preview */}
            <div className="thermal-receipt-print p-6 bg-[#D5D5D8] border border-dashed border-[#111111] shadow-md max-w-sm mx-auto text-center space-y-3 animate-in slide-in-from-top-4 duration-300">
              <div className="border-b border-[rgba(0,0,0,0.18)] pb-3">
                <div className="font-display font-black text-2xl tracking-tighter">
                  {settings.bill.companyName}
                </div>
                {settings.bill.tagline && (
                  <div className="text-[10px] tracking-widest text-[#4A4844] uppercase mt-0.5">
                    {settings.bill.tagline}
                  </div>
                )}
                {settings.bill.address && (
                  <div className="text-[9px] text-[#4A4844] mt-0.5">
                    {settings.bill.address}
                  </div>
                )}
                {settings.bill.gstin && (
                  <div className="text-[9px] text-[#4A4844]">
                    GSTIN: {settings.bill.gstin}
                  </div>
                )}
              </div>

              <div className="text-left text-[11px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-[#4A4844]">INVOICE #:</span>
                  <span className="font-bold">{receiptOrder.orderNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4A4844]">TIMESTAMP:</span>
                  <span>{receiptOrder.createdAt}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4A4844]">PATRON:</span>
                  <span className="font-semibold">{receiptOrder.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#4A4844]">PHONE:</span>
                  <span>{receiptOrder.customerPhone}</span>
                </div>
                {receiptOrder.customerGstin && (
                  <div className="flex justify-between">
                    <span className="text-[#4A4844]">CUSTOMER GSTIN:</span>
                    <span className="font-semibold">{receiptOrder.customerGstin}</span>
                  </div>
                )}
              </div>

              {/* Items List */}
              <div className="border-t border-b border-[rgba(0,0,0,0.18)] py-2 text-left space-y-2 text-[11px]">
                {receiptOrder.items.map((i, idx) => (
                  <div key={idx} className="flex justify-between items-start">
                    <div>
                      <div className="font-bold">{i.name}</div>
                      <div className="text-[10px] text-[#4A4844]">
                        {i.variantName ? `${i.variantName} ` : ''}× {i.quantity} @ {formatINR(i.unitPrice)}
                      </div>
                    </div>
                    <span className="font-bold">{formatINR(i.total)}</span>
                  </div>
                ))}
              </div>

              {/* Totals */}
              <div className="text-right text-[11px] space-y-1">
                <div className="flex justify-between text-[#4A4844]">
                  <span>SUBTOTAL:</span>
                  <span>{formatINR(receiptOrder.subtotal)}</span>
                </div>
                {receiptOrder.discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>DISCOUNT:</span>
                    <span>-{formatINR(receiptOrder.discount)}</span>
                  </div>
                )}
                {receiptOrder.taxInclusive && (
                  <div className="flex justify-between text-[#4A4844]">
                    <span>TAXABLE VALUE:</span>
                    <span>{formatINR(billTaxableValue(receiptOrder))}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#4A4844]">
                  <span>
                    GST{receiptOrder.taxInclusive ? ' INCLUDED' : ''} ({formatRate(receiptOrder.taxRate ?? 0)}%
                    {receiptOrder.taxIsCustom ? ' CUSTOM' : ''}):
                  </span>
                  <span>{formatINR(receiptOrder.taxAmount)}</span>
                </div>
                {(receiptOrder.cardCharge || 0) > 0 && (
                  <>
                    <div className="flex justify-between text-[#4A4844] border-t border-[rgba(0,0,0,0.18)] pt-1">
                      <span>BILL TOTAL:</span>
                      <span>{formatINR(billAmountBeforeCardExtra(receiptOrder))}</span>
                    </div>
                    <div className="flex justify-between text-[#4A4844]">
                      <span>CARD EXTRA ({formatRate(receiptOrder.cardChargePct || 0)}%):</span>
                      <span>+{formatINR(receiptOrder.cardCharge || 0)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between font-black text-base border-t border-[#111111] pt-1 text-[#111111]">
                  <span>TOTAL PAID:</span>
                  <span>{formatINR(receiptOrder.grandTotal)}</span>
                </div>
              </div>

              {/* Split Tender Breakdown */}
              <div className="border-t border-[rgba(0,0,0,0.1)] pt-2 text-left text-[10px] space-y-0.5">
                <div className="font-bold uppercase text-[#111111]">SETTLEMENT TENDER:</div>
                {receiptOrder.paymentSplits && receiptOrder.paymentSplits.length > 0 ? (
                  receiptOrder.paymentSplits.map((s, idx) => (
                    <div key={idx} className="flex justify-between text-[#4A4844]">
                      <span>{s.method}{s.upiAccount ? ` · ${s.upiAccount}` : ''}:</span>
                      <span className="font-semibold">{formatINR(s.amount)}</span>
                    </div>
                  ))
                ) : (
                  <div className="flex justify-between text-[#4A4844]">
                    <span>{receiptOrder.paymentMethod}:</span>
                    <span className="font-semibold">{formatINR(receiptOrder.grandTotal)}</span>
                  </div>
                )}
                {!!receiptOrder.changeAmount && receiptOrder.changeAmount > 0 && (
                  <div className="flex justify-between text-emerald-800 font-bold pt-0.5">
                    <span>CASH CHANGE RETURNED:</span>
                    <span>{formatINR(receiptOrder.changeAmount)}</span>
                  </div>
                )}
              </div>

              {/* Vector Barcode & Policy */}
              <div className="pt-2 border-t border-[rgba(0,0,0,0.1)] space-y-1 text-center">
                {settings.bill.showBarcode && <BarcodeSvg value={receiptOrder.orderNumber} width={180} height={28} />}
                <div className="pt-2">
                  <BillQr billId={receiptOrder.id} />
                </div>
                {settings.bill.footer && (
                  <div className="text-[9px] text-[#4A4844] uppercase mt-1">
                    {settings.bill.footer}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-col sm:flex-row justify-end gap-2.5 pt-2 no-print">
              <Button
                variant="secondary"
                onClick={() => triggerThermalPrint()}
                disabled={isPrinting}
                className="text-xs"
              >
                <Printer size={13} className="mr-1.5" />
                {isPrinting ? 'Printing...' : '80mm Slip'}
              </Button>

              <Button
                variant="secondary"
                onClick={() => triggerTaxInvoicePrint()}
                disabled={isPrinting}
                className="text-xs"
              >
                <FileText size={13} className="mr-1.5" />
                A4 Tax Invoice
              </Button>

              <Button
                variant="primary"
                onClick={() => setReceiptOrder(null)}
                className="text-xs font-bold"
              >
                Start Next Bill <ArrowRight size={13} className="ml-1.5" />
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Item-Level Custom Discount Modal */}
      {itemDiscountTarget && (
        <Modal
          isOpen={!!itemDiscountTarget}
          onClose={() => setItemDiscountTarget(null)}
          title="ITEM-LEVEL CUSTOM DISCOUNT"
        >
          <div className="space-y-4 font-mono text-xs">
            <div className="p-3 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] space-y-1">
              <div className="font-display font-bold text-sm text-[#111111]">
                {itemDiscountTarget.product.name}
              </div>
              <div className="text-[11px] text-[#4A4844]">
                Size: <span className="font-bold text-[#111111]">{itemDiscountTarget.variant.size}</span> · Color:{' '}
                <span className="font-bold text-[#111111]">{itemDiscountTarget.variant.color}</span>
              </div>
              <div className="text-[11px] text-[#4A4844]">
                Qty: {itemDiscountTarget.quantity} × {formatINR(itemDiscountTarget.variant.price)} ={' '}
                <span className="font-bold text-[#111111]">
                  {formatINR(itemDiscountTarget.variant.price * itemDiscountTarget.quantity)}
                </span>
              </div>
            </div>

            {/* Mode Switch */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#4A4844]">
                DISCOUNT TYPE:
              </label>
              <div className="flex border border-[#111111]">
                <button
                  type="button"
                  onClick={() => setItemDiscType('PERCENT')}
                  className={`flex-1 py-1.5 text-center font-bold transition-colors ${
                    itemDiscType === 'PERCENT' ? 'bg-[#111111] text-[#E2E2E4]' : 'bg-[#D5D5D8] text-[#4A4844]'
                  }`}
                >
                  % PERCENTAGE
                </button>
                <button
                  type="button"
                  onClick={() => setItemDiscType('FIXED')}
                  className={`flex-1 py-1.5 text-center font-bold transition-colors ${
                    itemDiscType === 'FIXED' ? 'bg-[#111111] text-[#E2E2E4]' : 'bg-[#D5D5D8] text-[#4A4844]'
                  }`}
                >
                  ₹ FLAT AMOUNT
                </button>
              </div>
            </div>

            {/* Discount Value */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#4A4844]">
                DISCOUNT VALUE ({itemDiscType === 'PERCENT' ? '%' : '₹'}):
              </label>
              <input
                type="number"
                min="0"
                max={
                  itemDiscType === 'PERCENT'
                    ? 100
                    : itemDiscountTarget.variant.price * itemDiscountTarget.quantity
                }
                value={itemDiscVal || ''}
                onChange={(e) => setItemDiscVal(Number(e.target.value) || 0)}
                placeholder={itemDiscType === 'PERCENT' ? 'e.g. 15%' : 'e.g. ₹300'}
                className="w-full p-2 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] text-sm font-mono focus:outline-none focus:border-[#111111]"
              />
            </div>

            {/* Discount Reason */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold uppercase tracking-wider text-[#4A4844]">
                REASON / REMARK:
              </label>
              <input
                type="text"
                value={itemDiscReason}
                onChange={(e) => setItemDiscReason(e.target.value)}
                placeholder="e.g. Floor display unit, Manager special, Sample piece..."
                className="w-full p-2 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] text-xs font-mono focus:outline-none focus:border-[#111111]"
              />
            </div>

            {/* Live Calculation Preview */}
            <div className="p-3 bg-emerald-50 border border-emerald-300 space-y-1 text-emerald-900">
              <div className="flex justify-between">
                <span>Calculated Item Savings:</span>
                <span className="font-bold">
                  -
                  {formatINR(
                    itemDiscType === 'PERCENT'
                      ? Math.round(
                          (itemDiscountTarget.variant.price *
                            itemDiscountTarget.quantity *
                            Math.min(100, itemDiscVal)) /
                            100
                        )
                      : Math.min(
                          itemDiscountTarget.variant.price * itemDiscountTarget.quantity,
                          itemDiscVal
                        )
                  )}
                </span>
              </div>
              <div className="flex justify-between font-bold text-xs pt-1 border-t border-emerald-200">
                <span>Revised Item Line Total:</span>
                <span>
                  {formatINR(
                    Math.max(
                      0,
                      itemDiscountTarget.variant.price * itemDiscountTarget.quantity -
                        (itemDiscType === 'PERCENT'
                          ? Math.round(
                              (itemDiscountTarget.variant.price *
                                itemDiscountTarget.quantity *
                                Math.min(100, itemDiscVal)) /
                                100
                            )
                          : Math.min(
                              itemDiscountTarget.variant.price * itemDiscountTarget.quantity,
                              itemDiscVal
                            ))
                    )
                  )}
                </span>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-2">
              {itemDiscountTarget.itemDiscount && itemDiscountTarget.itemDiscount > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    handleRemoveItemDiscount(itemDiscountTarget.variant.id);
                    setItemDiscountTarget(null);
                  }}
                  className="text-red-600 hover:underline text-xs"
                >
                  REMOVE DISCOUNT
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setItemDiscountTarget(null)}>
                  Cancel
                </Button>
                <Button variant="primary" size="sm" onClick={handleApplyItemDiscount}>
                  Apply Discount
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
