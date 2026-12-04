import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore, store } from '../../services/store';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import {
  Printer,
  ShieldCheck,
  Building2,
  Receipt,
  RotateCcw,
  Save,
  Plus,
  Eye,
  EyeOff,
  FileText,
  Users,
  QrCode,
  CreditCard,
} from 'lucide-react';
import { ALL_PERMISSIONS, DEFAULT_PERMISSIONS_BY_ROLE, PERMISSION_LABELS, PermissionKey, DbStaffRole } from '../../constants/permissions';
import { printThermalReceipt } from '../../utils/receiptPrinter';
import { shopPrintSettings } from '../../utils/printBill';
import { EditInvoicePanel } from './EditInvoicePanel';
import { UpiSettings } from './UpiSettings';
import { BillPreview } from './BillPreview';
import { toIstDateTime, formatINR } from '../../utils/formatters';
import { isValidGstin, normalizeGstin } from '../../utils/gstin';
import { loginEmail } from '../../api/auth';
import { BillDetails, CommerceSettings, PaperWidth } from '../../types';

type Tab = 'BUSINESS' | 'BILL' | 'BILLING' | 'CUSTOMERS' | 'UPI' | 'CARD' | 'PRINTER' | 'STAFF';
const TAB_IDS: Tab[] = ['BUSINESS', 'BILL', 'BILLING', 'CUSTOMERS', 'UPI', 'CARD', 'PRINTER', 'STAFF'];

// Bill number series: 2 to 8 capital letters or numbers (SDS, SDW).
const SERIES_RE = /^[A-Z0-9]{2,8}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
// Staff usernames become <username>@pos.studiodeny.com (see api/auth.ts).
const USERNAME_RE = /^[A-Za-z0-9._-]{3,40}$/;

const labelCls = 'block text-[11px] uppercase tracking-widest text-[#4A4844] mb-1';
const panelCls = 'bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-6 space-y-5 shadow-subtle';
const noteCls = 'p-4 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] space-y-1';

export const SettingsPage: React.FC = () => {
  const { settings, staff, currentStaff } = useStore();
  const canManageStaff = currentStaff?.role === 'OWNER';
  const [searchParams] = useSearchParams();
  const requestedTab = (searchParams.get('tab') || '').toUpperCase() as Tab;
  const [activeTab, setActiveTab] = useState<Tab>(TAB_IDS.includes(requestedTab) ? requestedTab : 'BUSINESS');
  const [isInvoiceEditorOpen, setIsInvoiceEditorOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Everything printed on a bill (Business profile + Bill details tabs).
  const [bill, setBill] = useState<BillDetails>(settings.bill);

  // Billing & tax
  const [invoicePrefix, setInvoicePrefix] = useState(settings.invoicePrefix);
  const [webInvoicePrefix, setWebInvoicePrefix] = useState(settings.webInvoicePrefix);
  const [taxThreshold, setTaxThreshold] = useState(String(settings.taxThreshold));
  const [taxRateLow, setTaxRateLow] = useState(String(settings.taxRateLow));
  const [taxRateHigh, setTaxRateHigh] = useState(String(settings.taxRateHigh));
  const [defaultDiscount, setDefaultDiscount] = useState(String(settings.defaultDiscountPct));

  // Card: extra % the customer pays on the card part of a bill.
  const [cardChargePct, setCardChargePct] = useState(String(settings.cardChargePct));

  // Customers & stock
  const [vipSpend, setVipSpend] = useState(String(settings.vipSpendThreshold));
  const [lowStock, setLowStock] = useState(String(settings.lowStockThreshold));

  // Printer
  const [printerName, setPrinterName] = useState(settings.printer?.name || '');
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(settings.paperWidth);
  const [autoPrint, setAutoPrint] = useState(settings.autoPrint);

  const [previewKind, setPreviewKind] = useState<'slip' | 'a4'>('slip');

  // These forms mount before the live Supabase settings finish loading (settings
  // starts as an empty placeholder), so re-sync every field once the real row arrives.
  useEffect(() => {
    setBill(settings.bill);
    setInvoicePrefix(settings.invoicePrefix);
    setWebInvoicePrefix(settings.webInvoicePrefix);
    setTaxThreshold(String(settings.taxThreshold));
    setTaxRateLow(String(settings.taxRateLow));
    setTaxRateHigh(String(settings.taxRateHigh));
    setDefaultDiscount(String(settings.defaultDiscountPct));
    setCardChargePct(String(settings.cardChargePct));
    setVipSpend(String(settings.vipSpendThreshold));
    setLowStock(String(settings.lowStockThreshold));
    setPrinterName(settings.printer?.name || '');
    setPaperWidth(settings.paperWidth);
    setAutoPrint(settings.autoPrint);
  }, [settings]);

  const setB =
    (k: keyof BillDetails) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setBill((prev) => ({ ...prev, [k]: e.target.value }));
  const toggleB = (k: 'showQr' | 'showBarcode') => setBill((prev) => ({ ...prev, [k]: !prev[k] }));

  // The bill as it would print with what is typed right now.
  const draft: CommerceSettings = useMemo(() => {
    const low = Number(taxRateLow);
    const high = Number(taxRateHigh);
    return {
      ...settings,
      bill,
      storeName: bill.companyName,
      brand: bill.companyName,
      invoicePrefix: SERIES_RE.test(invoicePrefix) ? invoicePrefix : settings.invoicePrefix,
      taxRateLow: Number.isFinite(low) ? low : settings.taxRateLow,
      taxRateHigh: Number.isFinite(high) ? high : settings.taxRateHigh,
      paperWidth,
    };
  }, [settings, bill, invoicePrefix, taxRateLow, taxRateHigh, paperWidth]);

  const gstinBad = bill.gstin.trim() !== '' && !isValidGstin(bill.gstin);
  const panBad = bill.pan.trim() !== '' && !PAN_RE.test(bill.pan.trim().toUpperCase());
  const seriesBad = !SERIES_RE.test(invoicePrefix);
  const webSeriesBad = !SERIES_RE.test(webInvoicePrefix) || webInvoicePrefix === invoicePrefix;
  const period = toIstDateTime(new Date()).slice(2, 7).replace('-', '');

  // Staff Modal
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffUsername, setNewStaffUsername] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newDbStaffRole, setNewDbStaffRole] = useState<DbStaffRole>('BILLING');
  const [newStaffPermissions, setNewStaffPermissions] = useState<PermissionKey[]>(
    DEFAULT_PERMISSIONS_BY_ROLE.BILLING
  );
  const [isCreatingStaff, setIsCreatingStaff] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [showNewStaffPassword, setShowNewStaffPassword] = useState(false);

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    const threshold = Number(taxThreshold);
    const low = Number(taxRateLow);
    const high = Number(taxRateHigh);
    const discount = Number(defaultDiscount);
    const cardPct = Number(cardChargePct);
    const vip = Number(vipSpend);
    const lowStockQty = Number(lowStock);

    const fail = (tab: Tab, title: string, message: string) => {
      setActiveTab(tab);
      store.addToast(title, message, 'error');
    };
    if (!bill.companyName.trim()) return fail('BUSINESS', 'Brand Title Needed', 'The shop name printed at the top of every bill is needed.');
    if (gstinBad) return fail('BUSINESS', 'Invalid GSTIN', 'A GSTIN has 15 letters and numbers, e.g. 37AFSFS5382N1ZV. Leave it empty to print none.');
    if (panBad) return fail('BUSINESS', 'Invalid PAN', 'A PAN looks like ABCDE1234F. Leave it empty to print none.');
    if (seriesBad || webSeriesBad) {
      return fail('BILLING', 'Check The Bill Series', 'Each series is 2 to 8 capital letters or numbers (e.g. SDS, SDW), and the two must differ.');
    }
    if (
      !Number.isFinite(threshold) || threshold < 0 ||
      !Number.isFinite(low) || low < 0 || low > 100 ||
      !Number.isFinite(high) || high < 0 || high > 100
    ) {
      return fail('BILLING', 'Invalid Tax Slab', 'Threshold must be 0 or more and both rates between 0 and 100.');
    }
    if (defaultDiscount.trim() === '' || !Number.isFinite(discount) || discount < 0 || discount > 100) {
      return fail('BILLING', 'Invalid Default Discount', 'The default discount is a % between 0 and 100.');
    }
    if (cardChargePct.trim() === '' || !Number.isFinite(cardPct) || cardPct < 0 || cardPct > 100) {
      return fail('CARD', 'Invalid Card Extra', 'The card extra is a % between 0 and 100 (0 = no extra).');
    }
    if (vipSpend.trim() === '' || !Number.isFinite(vip) || vip < 0) {
      return fail('CUSTOMERS', 'Invalid VIP Amount', 'The VIP amount is ₹0 or more.');
    }
    if (lowStock.trim() === '' || !Number.isInteger(lowStockQty) || lowStockQty < 0) {
      return fail('CUSTOMERS', 'Invalid Low Stock', 'Low stock is a whole number of pieces, 0 or more.');
    }

    setIsSaving(true);
    try {
      await store.updateSettings({
        bill: {
          ...bill,
          gstin: bill.gstin.trim() ? normalizeGstin(bill.gstin) : '',
          pan: bill.pan.trim().toUpperCase(),
        },
        invoicePrefix,
        webInvoicePrefix,
        taxThreshold: threshold,
        taxRateLow: low,
        taxRateHigh: high,
        defaultDiscountPct: discount,
        cardChargePct: cardPct,
        vipSpendThreshold: vip,
        lowStockThreshold: lowStockQty,
        paperWidth,
        autoPrint,
        printer: {
          ...settings.printer,
          name: printerName,
        },
      });
    } catch (err) {
      store.addToast('Settings Not Saved', err instanceof Error ? err.message : 'Could not save the settings.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const [isTestPrinting, setIsTestPrinting] = useState(false);

  const handleTestPrint = async () => {
    setIsTestPrinting(true);
    try {
      // Actually hand a real print job to the browser's print dialog - the
      // only thing a web app can verify. Whether a physical printer is
      // plugged in and picks it up is then between the browser and the OS.
      const sentToPrintDialog = await printThermalReceipt({
        orderNumber: 'TEST-PRINT',
        createdAt: toIstDateTime(new Date()),
        customerName: 'Test Customer',
        items: [{ name: 'Sample Item', size: 'M', color: 'Black', quantity: 1, unitPrice: 999, total: 999 }],
        subtotal: 999,
        discount: 0,
        taxAmount: 0,
        grandTotal: 999,
        paymentMethod: 'CASH',
        // The shop lines and paper width as typed on this screen.
        storeSettings: shopPrintSettings(draft, 0),
      });

      if (sentToPrintDialog) {
        await store.testPrint();
      } else {
        store.addToast('Test Print Failed', 'The browser could not open the print dialog.', 'error');
      }
    } finally {
      setIsTestPrinting(false);
    }
  };

  const handleResetData = () => {
    if (window.confirm('Reload catalog, orders, customers, and inventory from the live database? Any unsaved local changes will be discarded.')) {
      store.reloadFromDatabase();
    }
  };

  const handleDbStaffRoleChange = (role: DbStaffRole) => {
    setNewDbStaffRole(role);
    setNewStaffPermissions(DEFAULT_PERMISSIONS_BY_ROLE[role]);
  };

  const toggleNewStaffPermission = (key: PermissionKey) => {
    setNewStaffPermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]
    );
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const login = newStaffUsername.trim();
    const loginOk = login.includes('@') ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login) : USERNAME_RE.test(login);
    if (!newStaffName.trim() || !loginOk || newStaffPassword.length < 6) {
      store.addToast(
        'Validation',
        'Name, a username (3+ letters, numbers, . _ -) and a password of at least 6 characters are required.',
        'error'
      );
      return;
    }

    setIsCreatingStaff(true);
    try {
      await store.createStaffMember({
        displayName: newStaffName.trim(),
        email: loginEmail(login),
        password: newStaffPassword,
        role: newDbStaffRole,
        permissions: newStaffPermissions,
      });

      setIsStaffModalOpen(false);
      setNewStaffName('');
      setNewStaffUsername('');
      setNewStaffPassword('');
      setNewDbStaffRole('BILLING');
      setNewStaffPermissions(DEFAULT_PERMISSIONS_BY_ROLE.BILLING);
    } catch (err) {
      store.addToast(
        'Could Not Create Account',
        err instanceof Error ? err.message : 'Something went wrong creating this login.',
        'error'
      );
    } finally {
      setIsCreatingStaff(false);
    }
  };

  const tabs = [
    { id: 'BUSINESS' as const, label: 'BUSINESS PROFILE', icon: <Building2 size={14} /> },
    { id: 'BILL' as const, label: 'BILL DETAILS', icon: <FileText size={14} /> },
    { id: 'BILLING' as const, label: 'BILLING & TAX', icon: <Receipt size={14} /> },
    { id: 'CUSTOMERS' as const, label: 'CUSTOMERS & STOCK', icon: <Users size={14} /> },
    { id: 'UPI' as const, label: 'UPI', icon: <QrCode size={14} /> },
    { id: 'CARD' as const, label: 'CARD', icon: <CreditCard size={14} /> },
    { id: 'PRINTER' as const, label: 'PRINTER CONFIG', icon: <Printer size={14} /> },
    { id: 'STAFF' as const, label: 'STAFF & ROLES', icon: <ShieldCheck size={14} /> },
  ];

  const switchRow = (k: 'showQr' | 'showBarcode', title: string, text: string) => (
    <div className="flex items-center justify-between gap-4 p-4 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)]">
      <div>
        <div className="font-bold text-xs text-[#111111]">{title}</div>
        <div className="text-[11px] text-[#4A4844]">{text}</div>
      </div>
      <input
        type="checkbox"
        checked={bill[k]}
        onChange={() => toggleB(k)}
        className="w-4 h-4 accent-[#111111] cursor-pointer shrink-0"
      />
    </div>
  );

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="border-b border-[rgba(0,0,0,0.18)] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#4A4844]">
            TERMINAL CONFIGURATION
          </div>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#111111] mt-1">
            SETTINGS
          </h1>
          <div className="text-xs font-mono text-[#4A4844] mt-1">
            Store profile, everything printed on bills, GST & tax, UPI, printer & staff roles
          </div>
        </div>

        <Button variant="secondary" onClick={handleResetData}>
          <RotateCcw size={14} className="mr-2" /> RELOAD FROM DATABASE
        </Button>
      </div>

      {/* Tabs Bar */}
      <div className="flex border-b border-[rgba(0,0,0,0.18)] overflow-x-auto gap-1 font-mono text-xs">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 font-bold flex items-center gap-2 uppercase tracking-wider shrink-0 transition-colors ${
              activeTab === tab.id
                ? 'bg-[#111111] text-[#E2E2E4]'
                : 'bg-[#D5D5D8] text-[#4A4844] hover:text-[#111111]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* UPI IDs save straight away, outside the settings form. */}
      {activeTab === 'UPI' && <UpiSettings />}

      <form onSubmit={handleSaveAll} className="space-y-6 font-mono text-xs">
        {/* 1. BUSINESS PROFILE TAB */}
        {activeTab === 'BUSINESS' && (
          <div className={panelCls}>
            <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center gap-2">
              <Building2 size={16} className="text-[#111111]" />
              <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
                STUDIO BRAND & FLAGSHIP STORE PROFILE
              </h3>
            </div>

            <div className="text-[11px] text-[#4A4844] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-3">
              Printed at the top of every shop bill and A4 tax invoice (billing only - the website's invoices are
              not changed). A field left empty is not printed. Bills already made keep their numbers and amounts.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Brand Title *</label>
                <Input value={bill.companyName} onChange={setB('companyName')} maxLength={80} required />
              </div>
              <div>
                <label className={labelCls}>Tagline (line under the name)</label>
                <Input value={bill.tagline} onChange={setB('tagline')} maxLength={80} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Store Street Address</label>
                <Input value={bill.address} onChange={setB('address')} maxLength={240} />
              </div>
              <div>
                <label className={labelCls}>City & State</label>
                <Input value={bill.cityState} onChange={setB('cityState')} maxLength={120} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Contact Phone</label>
                <Input value={bill.phone} onChange={setB('phone')} maxLength={30} placeholder="Printed on bills when filled" />
              </div>
              <div>
                <label className={labelCls}>Support Email</label>
                <Input type="email" value={bill.email} onChange={setB('email')} maxLength={120} placeholder="Printed on bills when filled" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[rgba(0,0,0,0.1)]">
              <div>
                <label className={labelCls}>GSTIN (Apparel & Retail)</label>
                <Input
                  value={bill.gstin}
                  onChange={(e) => setBill((prev) => ({ ...prev, gstin: normalizeGstin(e.target.value) }))}
                  maxLength={15}
                  error={gstinBad ? 'A GSTIN has 15 letters and numbers.' : undefined}
                />
              </div>
              <div>
                <label className={labelCls}>Income Tax PAN</label>
                <Input
                  value={bill.pan}
                  onChange={(e) => setBill((prev) => ({ ...prev, pan: e.target.value.toUpperCase().replace(/\s/g, '') }))}
                  maxLength={10}
                  placeholder="Printed on the A4 invoice when filled"
                  error={panBad ? 'A PAN looks like ABCDE1234F.' : undefined}
                />
              </div>
            </div>
          </div>
        )}

        {/* 2. BILL DETAILS TAB */}
        {activeTab === 'BILL' && (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
            <div className={panelCls}>
              <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center gap-2">
                <FileText size={16} className="text-[#111111]" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
                  LINES PRINTED ON THE BILL
                </h3>
              </div>

              <div className="text-[11px] text-[#4A4844] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-3">
                Every line here prints on the slip and / or the A4 tax invoice, and on the bill page the QR opens.
                Leave a line empty to leave it off. The preview changes as you type; press SAVE SETTINGS to use it.
              </div>

              <div>
                <label className={labelCls}>Thank-You Line (slip & A4)</label>
                <Input value={bill.thankYou} onChange={setB('thankYou')} maxLength={120} placeholder="e.g. THANK YOU FOR REPPING STUDIO DENY" />
              </div>
              <div>
                <label className={labelCls}>Bottom Line On The Slip</label>
                <Input value={bill.footer} onChange={setB('footer')} maxLength={160} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Words Under The QR Code</label>
                  <Input value={bill.qrLabel} onChange={setB('qrLabel')} maxLength={60} />
                </div>
                <div>
                  <label className={labelCls}>A4 Invoice Title</label>
                  <Input value={bill.invoiceTitle} onChange={setB('invoiceTitle')} maxLength={40} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>A4 Line Under The Date</label>
                  <Input value={bill.registerLabel} onChange={setB('registerLabel')} maxLength={60} />
                </div>
                <div>
                  <label className={labelCls}>Under The Signature Line</label>
                  <Input value={bill.signatory} onChange={setB('signatory')} maxLength={60} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Place Of Supply (A4)</label>
                  <Input value={bill.placeOfSupply} onChange={setB('placeOfSupply')} maxLength={60} />
                </div>
                <div>
                  <label className={labelCls}>HSN Code For Items (A4)</label>
                  <Input value={bill.hsnCode} onChange={setB('hsnCode')} maxLength={20} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Terms On The A4 Invoice (one per line)</label>
                <textarea
                  value={bill.terms}
                  onChange={setB('terms')}
                  maxLength={1200}
                  rows={4}
                  className="w-full bg-[#D5D5D8] text-[#111111] text-sm px-3.5 py-2.5 border border-[rgba(0,0,0,0.18)] focus:border-[#111111] focus:outline-none focus:ring-1 focus:ring-[#111111] font-mono"
                />
              </div>

              <div className="pt-2 border-t border-[rgba(0,0,0,0.1)] space-y-2">
                {switchRow('showBarcode', 'BARCODE OF THE BILL NUMBER', 'For finding the bill with a barcode scanner.')}
                {switchRow('showQr', 'QR CODE', 'Customers scan it to open this exact bill on their phone (needs internet).')}
              </div>
            </div>

            <section className="xl:sticky xl:top-20 space-y-3" aria-label="Bill preview">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[10px] uppercase tracking-widest text-[#4A4844] font-bold">LIVE PREVIEW</span>
                <div className="flex border border-[rgba(0,0,0,0.18)] text-[10px] font-bold">
                  {(['slip', 'a4'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPreviewKind(k)}
                      className={`px-2.5 py-1 ${previewKind === k ? 'bg-[#111111] text-[#E2E2E4]' : 'bg-[#D5D5D8] text-[#4A4844] hover:text-[#111111]'}`}
                    >
                      {k === 'slip' ? `${paperWidth} SLIP` : 'A4 INVOICE'}
                    </button>
                  ))}
                </div>
              </div>
              <BillPreview settings={draft} kind={previewKind} />
              <p className="text-[10px] text-[#4A4844]">Sample bill. Real bills use their own items, totals and GST rate.</p>
            </section>
          </div>
        )}

        {/* 3. BILLING & TAX TAB */}
        {activeTab === 'BILLING' && (
          <div className={panelCls}>
            <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center gap-2">
              <Receipt size={16} className="text-[#111111]" />
              <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
                INVOICE NUMBERING & TAX ENGINE
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={labelCls}>Shop Bill Series</label>
                <Input
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  maxLength={8}
                  placeholder="SDS"
                  error={seriesBad ? '2 to 8 capital letters or numbers.' : undefined}
                  helperText={`Next shop bill: ${invoicePrefix || 'SDS'}-${period}-NNNN`}
                />
              </div>
              <div>
                <label className={labelCls}>Website Invoice Series</label>
                <Input
                  value={webInvoicePrefix}
                  onChange={(e) => setWebInvoicePrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  maxLength={8}
                  placeholder="SDW"
                  error={webSeriesBad ? '2 to 8 capital letters or numbers, not the same as the shop series.' : undefined}
                  helperText="Given when a website order is delivered."
                />
              </div>
              <div>
                <label className={labelCls}>Default Discount (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={defaultDiscount}
                  onChange={(e) => setDefaultDiscount(e.target.value)}
                  placeholder="0"
                  helperText="Every new bill starts with this bill discount."
                />
              </div>
            </div>

            <div className="text-[11px] text-[#4A4844] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-3">
              Each series counts on its own and restarts at 0001 every month. Bills and invoices already made keep
              their numbers.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[rgba(0,0,0,0.1)]">
              <div>
                <label className={labelCls}>GST Slab Threshold (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={taxThreshold}
                  onChange={(e) => setTaxThreshold(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>GST At / Below Threshold (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={taxRateLow}
                  onChange={(e) => setTaxRateLow(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>GST Above Threshold (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={taxRateHigh}
                  onChange={(e) => setTaxRateHigh(e.target.value)}
                />
              </div>
            </div>

            <div className={noteCls}>
              <div className="font-bold text-xs text-[#111111]">TAX CONFIGURATION NOTE</div>
              <p className="text-[11px] text-[#4A4844]">
                GST is inside the final amount the customer pays, after all discounts - it is never added on top.
                A final amount up to ₹{taxThreshold} has {taxRateLow}% GST inside it, above ₹{taxThreshold}{' '}
                {taxRateHigh}% (split equally as CGST + SGST). Example: ₹1,300 with ₹200 off = ₹1,100 to pay; at 5%
                that is ₹1,048 taxable + ₹52 GST. Set both rates to 0 for bills without GST. The OWNER can change the
                rate for a single bill with CUSTOM TAX on the billing screen. Saved bills always keep the GST they were
                charged.
              </p>
            </div>
          </div>
        )}

        {/* 4. CUSTOMERS & STOCK TAB */}
        {activeTab === 'CUSTOMERS' && (
          <div className={panelCls}>
            <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center gap-2">
              <Users size={16} className="text-[#111111]" />
              <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
                VIP CUSTOMERS & LOW STOCK
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>VIP After Spending (₹)</label>
                <Input
                  type="number"
                  min={0}
                  step="1"
                  value={vipSpend}
                  onChange={(e) => setVipSpend(e.target.value)}
                  helperText={`A customer who has spent more than ${formatINR(Number(vipSpend) || 0)} in total is a VIP.`}
                />
              </div>
              <div>
                <label className={labelCls}>Low Stock At (pieces)</label>
                <Input
                  type="number"
                  min={0}
                  step="1"
                  value={lowStock}
                  onChange={(e) => setLowStock(e.target.value)}
                  helperText="A colour / size with this many pieces or fewer shows as low stock."
                />
              </div>
            </div>
          </div>
        )}

        {/* 5b. CARD TAB */}
        {activeTab === 'CARD' && (
          <div className={panelCls}>
            <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center gap-2">
              <CreditCard size={16} className="text-[#111111]" />
              <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">CARD PAYMENTS</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Card Extra (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={cardChargePct}
                  onChange={(e) => setCardChargePct(e.target.value)}
                  placeholder="0"
                  helperText="Extra the customer pays when paying by card. 0 = no extra."
                />
              </div>
            </div>

            <div className={noteCls}>
              <div className="font-bold text-xs text-[#111111]">HOW IT WORKS</div>
              <p className="text-[11px] text-[#4A4844]">
                {Number(cardChargePct) > 0 ? (
                  <>
                    A ₹1,100 bill paid by card: the bill shows TOTAL ₹1,100, then CARD EXTRA {cardChargePct}%{' '}
                    {formatINR(Math.round((1100 * Number(cardChargePct)) / 100))}, and the customer pays{' '}
                    {formatINR(1100 + Math.round((1100 * Number(cardChargePct)) / 100))} on the machine. In a split
                    (e.g. ₹600 cash + ₹500 card) the extra is only on the card part. There is no GST on the extra.
                  </>
                ) : (
                  <>No extra is added to card payments. Set a % above to add one.</>
                )}{' '}
                Bills already made keep what they were charged.
              </p>
            </div>
          </div>
        )}

        {/* 6. PRINTER CONFIGURATION TAB */}
        {activeTab === 'PRINTER' && (
          <div className={panelCls}>
            <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Printer size={16} className="text-[#111111]" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
                  THERMAL RECEIPT HARDWARE
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${settings.printer?.lastTestPrint ? 'bg-emerald-500' : 'bg-[rgba(0,0,0,0.18)]'}`} />
                <span className={`text-[10px] font-bold uppercase ${settings.printer?.lastTestPrint ? 'text-emerald-700' : 'text-[#4A4844]'}`}>
                  {settings.printer?.lastTestPrint ? `TESTED ${settings.printer.lastTestPrint}` : 'NOT TESTED YET'}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-[#4A4844] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-3">
              A browser can't detect a physical printer on its own. Printing works through your OS: connect the
              thermal printer to this till's computer (USB, or Bluetooth/WiFi if the printer supports it) and
              install its printer driver so Windows/macOS lists it as a normal printer - then "Test Thermal
              Print" and every real sale's "Pay &amp; Print" will open the print dialog where you pick it.
              "Tested" above only confirms the browser could open that dialog, not that paper actually came out.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Printer Hardware Model</label>
                <Input
                  value={printerName}
                  onChange={(e) => setPrinterName(e.target.value)}
                  placeholder="e.g. Thermal POS-80"
                />
              </div>

              <div>
                <label className={labelCls}>Thermal Paper Width</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPaperWidth('80MM')}
                    className={`flex-1 py-2 px-3 border font-bold text-xs ${
                      paperWidth === '80MM'
                        ? 'bg-[#111111] text-[#E2E2E4] border-[#111111]'
                        : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)]'
                    }`}
                  >
                    80MM (STANDARD POS)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaperWidth('58MM')}
                    className={`flex-1 py-2 px-3 border font-bold text-xs ${
                      paperWidth === '58MM'
                        ? 'bg-[#111111] text-[#E2E2E4] border-[#111111]'
                        : 'bg-[#D5D5D8] text-[#4A4844] border-[rgba(0,0,0,0.18)]'
                    }`}
                  >
                    58MM (COMPACT)
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 p-4 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)]">
              <div>
                <div className="font-bold text-xs text-[#111111]">AUTO-PRINT ON SETTLEMENT</div>
                <div className="text-[11px] text-[#4A4844]">
                  On: [PAY & PRINT] opens the slip print dialog straight after saving. Off: the bill is only saved
                  ([PAY & SAVE]) and you print the slip or A4 invoice from the bill when needed.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => setAutoPrint(e.target.checked)}
                className="w-4 h-4 accent-[#111111] cursor-pointer shrink-0"
              />
            </div>

            <div className="pt-2 flex justify-start">
              <Button type="button" variant="secondary" onClick={handleTestPrint} disabled={isTestPrinting}>
                <Printer size={13} className="mr-1.5" /> {isTestPrinting ? 'OPENING PRINT DIALOG...' : 'TEST THERMAL PRINT'}
              </Button>
            </div>
          </div>
        )}

        {/* 7. STAFF & ROLES TAB */}
        {activeTab === 'STAFF' && (
          <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-6 space-y-5 shadow-subtle">
            <div className="border-b border-[rgba(0,0,0,0.1)] pb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-[#111111]" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
                  TERMINAL STAFF & ACCESS ROLES
                </h3>
              </div>
              {canManageStaff && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsStaffModalOpen(true)}
                >
                  <Plus size={13} className="mr-1" /> ADD STAFF
                </Button>
              )}
            </div>

            {!canManageStaff && (
              <div className="text-[11px] text-[#4A4844] bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-3">
                Only the OWNER account can create or edit staff logins and permissions.
              </div>
            )}

            {/* Roles Description Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
              <div className="p-3 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] space-y-1">
                <div className="font-bold text-[#111111]">OWNER</div>
                <div className="text-[#4A4844]">Full access to billing, settings, reports, overrides</div>
              </div>
              <div className="p-3 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] space-y-1">
                <div className="font-bold text-[#111111]">MANAGER</div>
                <div className="text-[#4A4844]">Billing, Bills history, Products catalog, Customers</div>
              </div>
              <div className="p-3 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] space-y-1">
                <div className="font-bold text-[#111111]">BILLING STAFF</div>
                <div className="text-[#4A4844]">Dashboard overview, New Bill (POS), Customers</div>
              </div>
            </div>

            {/* Staff Table */}
            <table className="w-full text-left border-collapse font-mono text-xs">
              <thead>
                <tr className="border-b border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] text-[10px] uppercase text-[#4A4844]">
                  <th className="py-2.5 px-3">STAFF MEMBER</th>
                  <th className="py-2.5 px-3">ROLE</th>
                  <th className="py-2.5 px-3">CAN SEE</th>
                  <th className="py-2.5 px-3">STATUS</th>
                  {canManageStaff && <th className="py-2.5 px-3 text-right">ACCESS</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(0,0,0,0.1)]">
                {staff.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 px-3 font-bold text-[#111111]">{s.name}</td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 bg-[#111111] text-[#E2E2E4] text-[10px] font-bold">
                        {s.role}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-[#4A4844] text-[10px]">
                      {s.permissions.length === ALL_PERMISSIONS.length
                        ? 'Everything'
                        : s.permissions.length === 0
                        ? 'Nothing yet'
                        : `${s.permissions.length} of ${ALL_PERMISSIONS.length} sections`}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                          s.status === 'ACTIVE' ? 'text-emerald-700' : 'text-[#4A4844]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            s.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-[rgba(0,0,0,0.18)]'
                          }`}
                        />
                        {s.status}
                      </span>
                    </td>
                    {canManageStaff && (
                      <td className="py-3 px-3 text-right">
                        {s.id === currentStaff?.id ? (
                          <span className="text-[10px] text-[#4A4844]" title="You can't edit your own access - ask another OWNER, or use the database directly.">
                            (you)
                          </span>
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setEditingStaffId(s.id === editingStaffId ? null : s.id)}
                          >
                            {editingStaffId === s.id ? 'CLOSE' : 'EDIT ACCESS'}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

            {canManageStaff && editingStaffId && (
              <StaffAccessEditor
                key={editingStaffId}
                staffMember={staff.find((s) => s.id === editingStaffId)!}
                onClose={() => setEditingStaffId(null)}
              />
            )}
          </div>
        )}

        {/* Save Button (UPI IDs and staff save on their own) */}
        {activeTab !== 'UPI' && activeTab !== 'STAFF' && (
          <div className="flex justify-end pt-2">
            <Button type="submit" variant="primary" size="md" disabled={isSaving}>
              <Save size={14} className="mr-2" /> {isSaving ? 'SAVING...' : 'SAVE SETTINGS'}
            </Button>
          </div>
        )}
      </form>

      {/* Not a button, not a tab, not labeled - the OWNER knows this dot
          opens the settled-invoice editor. Renders as nothing at all for
          anyone else. */}
      {canManageStaff && (
        <button
          type="button"
          onClick={() => setIsInvoiceEditorOpen(true)}
          title="."
          aria-label="Edit invoices"
          className="fixed bottom-3 right-3 w-2 h-2 rounded-full bg-[rgba(0,0,0,0.1)] hover:bg-[#111111] transition-colors z-10"
        />
      )}

      {isInvoiceEditorOpen && (
        <div className="fixed inset-0 z-50 bg-[#111111]/50 flex items-center justify-center p-4">
          <div className="bg-[#D5D5D8] max-w-3xl w-full max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="p-4 border-b border-[rgba(0,0,0,0.18)] flex items-center justify-between sticky top-0 bg-[#D5D5D8]">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#4A4844]">
                Owner-only
              </span>
              <button
                type="button"
                onClick={() => setIsInvoiceEditorOpen(false)}
                className="text-[#4A4844] hover:text-[#111111] font-mono text-xs"
              >
                CLOSE ✕
              </button>
            </div>
            <div className="p-4">
              <EditInvoicePanel />
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Staff Modal */}
      {isStaffModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#111111]/50 flex items-center justify-center p-4">
          <div className="bg-[#D5D5D8] border border-[#111111] p-6 max-w-md w-full font-mono text-xs space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-base text-[#111111]">
              REGISTER TERMINAL OPERATOR
            </h3>
            <form onSubmit={handleCreateStaff} className="space-y-3">
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">
                  Full Name *
                </label>
                <Input
                  required
                  placeholder="e.g. Suhasini R."
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">
                  Username *
                </label>
                <Input
                  required
                  placeholder="e.g. suhasini"
                  value={newStaffUsername}
                  onChange={(e) => setNewStaffUsername(e.target.value.replace(/\s/g, ''))}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  helperText={
                    newStaffUsername.trim()
                      ? `Signs in with: ${newStaffUsername.trim()} (no email is sent)`
                      : 'What they type on the sign-in screen. No email is sent.'
                  }
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">
                  Temporary Password * (min 6 characters)
                </label>
                <div className="relative flex items-center">
                  <Input
                    required
                    type={showNewStaffPassword ? 'text' : 'password'}
                    placeholder="e.g. Deny@2026"
                    value={newStaffPassword}
                    onChange={(e) => setNewStaffPassword(e.target.value)}
                    className="pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewStaffPassword((v) => !v)}
                    className="absolute right-3 text-[#4A4844] hover:text-[#111111]"
                    title={showNewStaffPassword ? 'Hide password' : 'Show password to relay it to the new hire'}
                  >
                    {showNewStaffPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">
                  Role Permission
                </label>
                <select
                  value={newDbStaffRole}
                  onChange={(e) => handleDbStaffRoleChange(e.target.value as DbStaffRole)}
                  className="w-full bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-2 text-xs font-mono focus:outline-none"
                >
                  <option value="BILLING">BILLING STAFF (Dashboard, POS, Bills)</option>
                  <option value="FULFILLMENT">FULFILLMENT (Dashboard, Bills only)</option>
                  <option value="MANAGER">MANAGER (Billing, Products, Customers)</option>
                  <option value="OWNER">OWNER (Full Access)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">
                  Can See (toggle per section)
                </label>
                <div className="grid grid-cols-2 gap-1.5 border border-[rgba(0,0,0,0.18)] p-2.5 bg-[#E2E2E4]">
                  {ALL_PERMISSIONS.map((key) => (
                    <label key={key} className="flex items-center gap-1.5 text-[10px] text-[#111111] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newStaffPermissions.includes(key)}
                        onChange={() => toggleNewStaffPermission(key)}
                        className="accent-[#111111]"
                      />
                      {PERMISSION_LABELS[key]}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsStaffModalOpen(false)}
                >
                  CANCEL
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={isCreatingStaff}>
                  {isCreatingStaff ? 'CREATING...' : 'SAVE OPERATOR'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const StaffAccessEditor: React.FC<{
  staffMember: { id: string; name: string; role: DbStaffRole | 'ADMIN'; permissions: string[]; status: 'ACTIVE' | 'OFFLINE' };
  onClose: () => void;
}> = ({ staffMember, onClose }) => {
  const [role, setRole] = useState<DbStaffRole>(staffMember.role === 'ADMIN' ? 'OWNER' : staffMember.role);
  const [permissions, setPermissions] = useState<PermissionKey[]>(staffMember.permissions as PermissionKey[]);
  const [isActive, setIsActive] = useState(staffMember.status === 'ACTIVE');
  const [saving, setSaving] = useState(false);

  const togglePermission = (key: PermissionKey) => {
    setPermissions((prev) => (prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await store.updateStaffPermissions(staffMember.id, { role, permissions, isActive });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-[#111111] p-4 space-y-3 bg-[#E2E2E4] font-mono text-xs">
      <div className="font-bold text-[#111111]">EDIT ACCESS — {staffMember.name}</div>

      <div>
        <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">Role</label>
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as DbStaffRole)}
          className="w-full bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-2 text-xs font-mono focus:outline-none"
        >
          <option value="BILLING">BILLING STAFF</option>
          <option value="FULFILLMENT">FULFILLMENT</option>
          <option value="MANAGER">MANAGER</option>
          <option value="OWNER">OWNER</option>
        </select>
      </div>

      <div>
        <label className="flex items-center gap-1.5 text-[10px] text-[#111111] cursor-pointer w-fit">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-[#111111]" />
          Account Active (unchecking blocks login)
        </label>
      </div>

      <div>
        <label className="block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1">Can See</label>
        <div className="grid grid-cols-2 gap-1.5 border border-[rgba(0,0,0,0.18)] p-2.5 bg-[#D5D5D8]">
          {ALL_PERMISSIONS.map((key) => (
            <label key={key} className="flex items-center gap-1.5 text-[10px] text-[#111111] cursor-pointer">
              <input
                type="checkbox"
                checked={permissions.includes(key)}
                onChange={() => togglePermission(key)}
                className="accent-[#111111]"
              />
              {PERMISSION_LABELS[key]}
            </label>
          ))}
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          CANCEL
        </Button>
        <Button type="button" variant="primary" size="sm" onClick={handleSave} disabled={saving}>
          {saving ? 'SAVING...' : 'SAVE ACCESS'}
        </Button>
      </div>
    </div>
  );
};
