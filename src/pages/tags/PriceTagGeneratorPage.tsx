import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore, store } from '../../services/store';
import { Button } from '../../components/ui/Button';
import { formatINR } from '../../utils/formatters';
import { BarcodeSvg } from '../../components/common/BarcodeSvg';
import { compareSizes } from '../../utils/sizes';
import { Product, TagFormat } from '../../types';
import { Printer, Search, Tag, RefreshCw } from 'lucide-react';

// Price tags: pick a product and every colour x size is filled in - its SKU
// (the barcode), price and MRP, and as many tags as there are pieces in
// stock. Rows without a SKU get a short saved code (SD000001...) the first
// time the product is opened here; scanning that tag at the billing counter
// adds that exact colour and size to the bill.

interface TagRow {
  id: string;
  sku: string;
  color: string;
  size: string;
  mrp: number;
  price: number;
  stock: number;
  tags: number;
}

const FORMATS: { id: TagFormat; title: string; size: string }[] = [
  { id: 'HANG_TAG', title: 'HANG TAG', size: '52 × 105 mm' },
  { id: 'STICKER', title: 'STICKER', size: '50 × 30 mm' },
  { id: 'SHOEBOX', title: 'BOX LABEL', size: '90 × 55 mm' },
];

// MM/YYYY in IST.
function thisMonth(): string {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .split('-');
  return `${m}/${y}`;
}

// MRP is the compare-at price when one is saved; with none, the selling
// price is the MRP. It is never made up.
function rowsFor(p: Product | undefined): TagRow[] {
  if (!p) return [];
  return [...p.variants]
    .sort((a, b) => a.color.localeCompare(b.color) || compareSizes(a.size, b.size))
    .map((v) => ({
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      mrp: Math.max(v.compareAtPrice ?? p.compareAtPrice ?? v.price, v.price),
      price: v.price,
      stock: Math.max(0, v.stock),
      tags: Math.max(0, v.stock),
    }));
}

const fieldCls =
  'w-full p-2 bg-[#E2E2E4] border border-[rgba(0,0,0,0.18)] text-xs font-mono focus:bg-[#D5D5D8] focus:outline-none focus:border-[#111111]';
const labelCls = 'block text-[10px] text-[#4A4844] uppercase mb-1';

export const PriceTagGeneratorPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { products, settings } = useStore();

  // Only products with colour x size rows can have tags.
  const sellable = useMemo(() => products.filter((p) => p.variants.length > 0), [products]);

  const [productId, setProductId] = useState(searchParams.get('productId') || '');
  const product = sellable.find((p) => p.id === productId);
  const [productSearch, setProductSearch] = useState('');

  const [tagFormat, setTagFormat] = useState<TagFormat>('HANG_TAG');
  const [brandName, setBrandName] = useState('');
  const [productName, setProductName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [material, setMaterial] = useState('');
  const [madeIn, setMadeIn] = useState('MADE IN INDIA');
  const [monthMade, setMonthMade] = useState(thisMonth);
  const [rows, setRows] = useState<TagRow[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [makingCodes, setMakingCodes] = useState(false);

  // Brand from Settings -> Business profile once it has loaded.
  useEffect(() => {
    if (!brandName) setBrandName(settings.bill.companyName || 'STUDIO DENY');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.bill.companyName]);

  // Picking a product fills everything in, and makes SKU codes for any
  // colour x size that has none yet (saved, so they never change).
  useEffect(() => {
    if (!product) return;
    setProductName(product.name);
    setCategoryName(product.category);
    setMaterial(product.material || '');
    setRows(rowsFor(product));
    setPreviewIndex(0);
    if (product.variants.some((v) => !v.sku)) {
      setMakingCodes(true);
      store
        .ensureVariantSkus(product.id)
        .catch((err) =>
          store.addToast('Barcodes Not Made', err instanceof Error ? err.message : 'Could not make the SKU codes.', 'error')
        )
        .finally(() => setMakingCodes(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id]);

  // When the new SKU codes arrive, put them on the rows (tag counts stay).
  useEffect(() => {
    if (!product) return;
    const skuById = new Map(product.variants.map((v) => [v.id, v.sku]));
    setRows((prev) => prev.map((r) => (skuById.get(r.id) && !r.sku ? { ...r, sku: skuById.get(r.id) as string } : r)));
  }, [product]);

  const q = productSearch.trim().toLowerCase();
  const matches = useMemo(
    () =>
      sellable
        .filter(
          (p) =>
            !q ||
            p.name.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            p.variants.some((v) => v.sku.toLowerCase().includes(q))
        )
        .slice(0, 40),
    [sellable, q]
  );

  const setTags = (id: string, n: number) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, tags: Math.max(0, Math.min(999, Math.floor(n) || 0)) } : r)));
  const setAllTags = (how: 'STOCK' | 'ONE' | 'NONE') =>
    setRows((prev) => prev.map((r) => ({ ...r, tags: how === 'STOCK' ? r.stock : how === 'ONE' ? 1 : 0 })));

  const totalTags = rows.reduce((s, r) => s + r.tags, 0);
  const printable = rows.filter((r) => r.tags > 0 && r.sku);
  const missingCodes = rows.some((r) => r.tags > 0 && !r.sku);
  const preview = rows[previewIndex] || rows[0];

  // Every tag, repeated by its count, for the print sheet.
  const sheet = useMemo(() => {
    const list: TagRow[] = [];
    printable.forEach((r) => {
      for (let i = 0; i < r.tags; i++) list.push(r);
    });
    return list;
  }, [printable]);

  const handlePrint = () => {
    if (missingCodes) {
      store.addToast('Barcodes Not Ready', 'Some sizes have no SKU code yet. Wait a moment, or open the product again.', 'warning');
      return;
    }
    if (sheet.length === 0) {
      store.addToast('No Tags To Print', 'Set how many tags you want for at least one size.', 'warning');
      return;
    }
    window.print();
  };

  const colorText = (r: TagRow) => r.color || '—';

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="border-b border-[rgba(0,0,0,0.18)] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#4A4844]">BARCODES & PRICES</div>
          <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#111111] mt-1">PRICE TAGS</h1>
          <p className="text-xs font-mono text-[#4A4844] mt-1">
            Pick a product - every size gets its barcode, price and tag count. Scanning a tag at the counter adds that size
            to the bill.
          </p>
        </div>
        {product && (
          <Button variant="primary" size="md" onClick={handlePrint} icon={<Printer size={15} />}>
            PRINT {sheet.length} TAG{sheet.length === 1 ? '' : 'S'}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start no-print">
        {/* LEFT: product, sizes, details */}
        <div className="lg:col-span-7 space-y-5">
          {/* 1. Product */}
          <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-4 sm:p-5 space-y-3 font-mono">
            <div className="text-[10px] uppercase tracking-widest text-[#4A4844] font-bold">1. PRODUCT</div>
            <div className="flex items-center gap-2 bg-[#E2E2E4] px-3 py-2 border border-[rgba(0,0,0,0.18)] focus-within:border-[#111111]">
              <Search size={14} className="text-[#4A4844] shrink-0" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search product name, category or SKU..."
                className="w-full bg-transparent text-xs focus:outline-none placeholder:text-[#4A4844]"
              />
            </div>
            <div className="max-h-[220px] overflow-y-auto border border-[rgba(0,0,0,0.18)] divide-y divide-[rgba(0,0,0,0.1)]">
              {matches.length === 0 ? (
                <div className="p-3 text-xs text-[#4A4844]">No products match "{productSearch}".</div>
              ) : (
                matches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProductId(p.id)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 text-xs transition-colors ${
                      p.id === productId ? 'bg-[#111111] text-[#E2E2E4]' : 'hover:bg-[#E2E2E4] text-[#111111]'
                    }`}
                  >
                    <span className="font-bold truncate">{p.name}</span>
                    <span className={`shrink-0 text-[10px] ${p.id === productId ? 'text-neutral-300' : 'text-[#4A4844]'}`}>
                      {p.category} · {p.totalStock} in stock
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {product && (
            <>
              {/* 2. Sizes */}
              <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] overflow-hidden font-mono">
                <div className="p-4 bg-[#E2E2E4] border-b border-[rgba(0,0,0,0.18)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#111111]">2. SIZES & HOW MANY TAGS</div>
                    <div className="text-[11px] text-[#4A4844] mt-0.5">
                      Starts at the stock of each size. Change any number before printing.
                    </div>
                  </div>
                  <div className="flex border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] text-[10px] font-bold">
                    <button type="button" onClick={() => setAllTags('STOCK')} className="px-2.5 py-1 hover:bg-[#111111] hover:text-[#E2E2E4]">
                      = STOCK
                    </button>
                    <button type="button" onClick={() => setAllTags('ONE')} className="px-2.5 py-1 border-l border-[rgba(0,0,0,0.18)] hover:bg-[#111111] hover:text-[#E2E2E4]">
                      1 EACH
                    </button>
                    <button type="button" onClick={() => setAllTags('NONE')} className="px-2.5 py-1 border-l border-[rgba(0,0,0,0.18)] hover:bg-[#111111] hover:text-[#E2E2E4]">
                      CLEAR
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[rgba(0,0,0,0.18)] text-[10px] uppercase text-[#4A4844]">
                        <th className="py-2.5 px-3">COLOUR</th>
                        <th className="py-2.5 px-3">SIZE</th>
                        <th className="py-2.5 px-3">SKU / BARCODE</th>
                        <th className="py-2.5 px-3 text-right">MRP</th>
                        <th className="py-2.5 px-3 text-right">PRICE</th>
                        <th className="py-2.5 px-3 text-right">IN STOCK</th>
                        <th className="py-2.5 px-3 text-center">TAGS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgba(0,0,0,0.1)]">
                      {rows.map((r, idx) => (
                        <tr
                          key={r.id}
                          onClick={() => setPreviewIndex(idx)}
                          className={`cursor-pointer transition-colors ${previewIndex === idx ? 'bg-[#E2E2E4]' : 'hover:bg-[#E2E2E4]'}`}
                        >
                          <td className="py-2 px-3">{colorText(r)}</td>
                          <td className="py-2 px-3 font-bold text-[#111111]">{r.size || '—'}</td>
                          <td className="py-2 px-3 font-bold tracking-wider">
                            {r.sku || (
                              <span className="text-[#4A4844] font-normal flex items-center gap-1">
                                <RefreshCw size={11} className="animate-spin" /> making code...
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right text-[#4A4844]">{formatINR(r.mrp)}</td>
                          <td className="py-2 px-3 text-right font-bold text-[#111111]">{formatINR(r.price)}</td>
                          <td className="py-2 px-3 text-right">{r.stock}</td>
                          <td className="py-2 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="number"
                              min="0"
                              max="999"
                              value={r.tags}
                              onChange={(e) => setTags(r.id, Number(e.target.value))}
                              aria-label={`Tags for ${colorText(r)} ${r.size}`}
                              className="w-14 p-1 border border-[#111111] bg-[#E2E2E4] text-center font-bold text-xs focus:outline-none"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="p-3 border-t border-[rgba(0,0,0,0.18)] flex items-center justify-between text-xs">
                  <span className="text-[#4A4844]">
                    {rows.length} size{rows.length === 1 ? '' : 's'}
                    {makingCodes && ' · making barcodes...'}
                  </span>
                  <span className="font-bold text-[#111111]">{totalTags} tags to print</span>
                </div>
              </div>

              {/* 3. Tag type */}
              <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-4 sm:p-5 space-y-3 font-mono">
                <div className="text-[10px] uppercase tracking-widest text-[#4A4844] font-bold">3. TAG TYPE</div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {FORMATS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTagFormat(f.id)}
                      className={`p-3 text-left border transition-colors ${
                        tagFormat === f.id
                          ? 'bg-[#111111] text-[#E2E2E4] border-[#111111] font-bold'
                          : 'bg-[#D5D5D8] text-[#111111] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
                      }`}
                    >
                      <div className="uppercase">{f.title}</div>
                      <div className="text-[10px] opacity-75 mt-0.5">{f.size}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. Words on the tag */}
              <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-4 sm:p-5 space-y-3 font-mono">
                <div className="text-[10px] uppercase tracking-widest text-[#4A4844] font-bold">4. WORDS ON THE TAG</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Brand</label>
                    <input value={brandName} onChange={(e) => setBrandName(e.target.value)} className={`${fieldCls} font-bold uppercase`} />
                  </div>
                  <div>
                    <label className={labelCls}>Product name</label>
                    <input value={productName} onChange={(e) => setProductName(e.target.value)} className={`${fieldCls} font-bold uppercase`} />
                  </div>
                  <div>
                    <label className={labelCls}>Category</label>
                    <input value={categoryName} onChange={(e) => setCategoryName(e.target.value)} className={fieldCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Material</label>
                    <input value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="e.g. 100% cotton" className={fieldCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Made in</label>
                    <input value={madeIn} onChange={(e) => setMadeIn(e.target.value)} className={`${fieldCls} uppercase`} />
                  </div>
                  <div>
                    <label className={labelCls}>Month made (MM/YYYY)</label>
                    <input value={monthMade} onChange={(e) => setMonthMade(e.target.value)} className={fieldCls} />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* RIGHT: live preview */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-20">
          <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[rgba(0,0,0,0.1)] pb-2 font-mono">
              <div className="flex items-center gap-2 text-xs font-bold text-[#111111] uppercase tracking-wider">
                <Tag size={14} />
                <span>PREVIEW{preview ? ` · ${colorText(preview)} / ${preview.size}` : ''}</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 bg-[#111111] text-[#E2E2E4] font-bold uppercase">
                {FORMATS.find((f) => f.id === tagFormat)?.title}
              </span>
            </div>

            <div className="bg-neutral-100 p-6 flex items-center justify-center border border-[rgba(0,0,0,0.1)] min-h-[380px]">
              {!preview ? (
                <div className="text-xs font-mono text-[#4A4844] text-center">Pick a product to see its tags.</div>
              ) : (
                <TagFace
                  format={tagFormat}
                  row={preview}
                  brand={brandName}
                  name={productName}
                  category={categoryName}
                  material={material}
                  madeIn={madeIn}
                  monthMade={monthMade}
                />
              )}
            </div>

            {product && (
              <Button variant="primary" size="md" onClick={handlePrint} className="w-full font-bold uppercase tracking-wider">
                <Printer size={15} className="mr-2" />
                PRINT {sheet.length} TAG{sheet.length === 1 ? '' : 'S'}
              </Button>
            )}
            <div className="text-[10px] font-mono text-[#4A4844]">
              Click a size in the list to preview it. Tags print on any printer through the browser print window.
            </div>
          </div>
        </div>
      </div>

      {/* Print sheet: only shows when printing */}
      <div className="hidden print:block">
        <style
          dangerouslySetInnerHTML={{
            __html: `
            @media print {
              body { background: #ffffff !important; color: #000000 !important; margin: 0 !important; padding: 0 !important; }
              .no-print { display: none !important; }
              .print-grid { display: flex !important; flex-wrap: wrap !important; gap: 4mm !important; padding: 4mm !important; }
              .print-tag-card { page-break-inside: avoid !important; break-inside: avoid !important; }
            }
          `,
          }}
        />
        <div className="print-grid">
          {sheet.map((r, idx) => (
            <div key={`${r.id}-${idx}`} className="print-tag-card">
              <TagFace
                format={tagFormat}
                row={r}
                brand={brandName}
                name={productName}
                category={categoryName}
                material={material}
                madeIn={madeIn}
                monthMade={monthMade}
                print
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// One tag. The same drawing is used on screen and on paper (mm sizes when
// printing).
const TagFace: React.FC<{
  format: TagFormat;
  row: TagRow;
  brand: string;
  name: string;
  category: string;
  material: string;
  madeIn: string;
  monthMade: string;
  print?: boolean;
}> = ({ format, row, brand, name, category, material, madeIn, monthMade, print }) => {
  const showMrp = row.mrp > row.price;
  const base: React.CSSProperties = {
    background: '#FFFFFF',
    color: '#111111',
    border: '1.5px solid #111111',
    boxSizing: 'border-box',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
  };
  const madeLine = [monthMade && `MFD: ${monthMade}`, madeIn].filter(Boolean).join(' · ');

  if (format === 'STICKER') {
    return (
      <div style={{ ...base, width: print ? '50mm' : 240, height: print ? '30mm' : 144, padding: print ? '2mm' : 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 4 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 9, fontWeight: 900 }}>{brand}</div>
            <div style={{ fontSize: 7, fontWeight: 700, textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {name}
            </div>
          </div>
          <div style={{ background: '#111111', color: '#FFFFFF', fontSize: 9, fontWeight: 900, padding: '1px 5px' }}>{row.size}</div>
        </div>
        <BarcodeSvg value={row.sku} width={print ? 150 : 200} height={18} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', borderTop: '0.8px solid #111111', paddingTop: 2 }}>
          <span style={{ fontSize: 7 }}>{row.color}</span>
          <span>
            {showMrp && <span style={{ fontSize: 7, color: '#4A4844', textDecoration: 'line-through', marginRight: 4 }}>{formatINR(row.mrp)}</span>}
            <span style={{ fontSize: 11, fontWeight: 900 }}>{formatINR(row.price)}</span>
          </span>
        </div>
      </div>
    );
  }

  if (format === 'SHOEBOX') {
    return (
      <div style={{ ...base, width: print ? '90mm' : 300, height: print ? '55mm' : 184, padding: print ? '3mm' : 12 }}>
        <div style={{ borderBottom: '1px solid #111111', paddingBottom: 3 }}>
          <div style={{ fontSize: 12, fontWeight: 900 }}>{brand}</div>
          <div style={{ fontSize: 8, fontWeight: 700, textTransform: 'uppercase' }}>{name}</div>
        </div>
        <div style={{ display: 'flex', gap: 6, margin: '4px 0' }}>
          <div style={{ background: '#111111', color: '#FFFFFF', padding: '2px 8px', textAlign: 'center' }}>
            <div style={{ fontSize: 6 }}>SIZE</div>
            <div style={{ fontSize: 12, fontWeight: 900 }}>{row.size}</div>
          </div>
          <div style={{ border: '1px solid #111111', padding: '2px 8px', flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 6 }}>COLOUR</div>
            <div style={{ fontSize: 8, fontWeight: 700 }}>{row.color || '—'}</div>
          </div>
          {category && (
            <div style={{ border: '1px solid #111111', padding: '2px 8px', minWidth: 0 }}>
              <div style={{ fontSize: 6 }}>CATEGORY</div>
              <div style={{ fontSize: 8, fontWeight: 700 }}>{category}</div>
            </div>
          )}
        </div>
        {material && <div style={{ fontSize: 7, color: '#4A4844' }}>{material}</div>}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #111111', paddingTop: 3 }}>
          <BarcodeSvg value={row.sku} width={print ? 140 : 160} height={18} />
          <div style={{ textAlign: 'right' }}>
            {showMrp && <div style={{ fontSize: 7, color: '#4A4844', textDecoration: 'line-through' }}>MRP {formatINR(row.mrp)}</div>}
            <div style={{ fontSize: 13, fontWeight: 900 }}>{formatINR(row.price)}</div>
            <div style={{ fontSize: 6 }}>INCL. OF ALL TAXES</div>
          </div>
        </div>
      </div>
    );
  }

  // HANG TAG
  return (
    <div style={{ ...base, width: print ? '52mm' : 230, height: print ? '105mm' : 440, padding: print ? '3mm' : 14, textAlign: 'center' }}>
      <div>
        <div style={{ width: 12, height: 12, borderRadius: '50%', border: '1.5px solid #111111', margin: '0 auto 6px' }} />
        <div style={{ fontSize: 14, fontWeight: 900, letterSpacing: '-0.3px' }}>{brand}</div>
        {category && <div style={{ fontSize: 7, fontWeight: 700, textTransform: 'uppercase' }}>{category}</div>}
        <div style={{ borderBottom: '1px solid #111111', margin: '6px 0' }} />
        <div style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', lineHeight: 1.2 }}>{name}</div>
        {row.color && (
          <div style={{ fontSize: 8, marginTop: 3 }}>
            COLOUR: <strong>{row.color}</strong>
          </div>
        )}
        <div style={{ background: '#111111', color: '#FFFFFF', fontWeight: 900, fontSize: 13, padding: '4px 0', margin: '6px 0', letterSpacing: 1 }}>
          SIZE: {row.size}
        </div>
        {material && <div style={{ fontSize: 7.5, lineHeight: 1.2 }}>{material}</div>}
      </div>
      <div>
        <BarcodeSvg value={row.sku} width={print ? 150 : 180} height={24} />
        <div style={{ borderTop: '1px solid #111111', paddingTop: 4, marginTop: 4 }}>
          {showMrp && <div style={{ fontSize: 8, color: '#4A4844', textDecoration: 'line-through' }}>MRP {formatINR(row.mrp)}</div>}
          <div style={{ fontSize: 15, fontWeight: 900 }}>{formatINR(row.price)}</div>
          <div style={{ fontSize: 6.5, textTransform: 'uppercase' }}>INCL. OF ALL TAXES · NET QTY: 1 N</div>
        </div>
        {madeLine && <div style={{ fontSize: 6.5, color: '#4A4844', marginTop: 4, textTransform: 'uppercase' }}>{madeLine}</div>}
      </div>
    </div>
  );
};

export default PriceTagGeneratorPage;
