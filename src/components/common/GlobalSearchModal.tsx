import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../../services/store';
import { Search, X, ArrowRight, Shirt, Users, Receipt } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { useScrollLock } from '../../utils/useScrollLock';

interface SearchResult {
  id: string;
  type: 'BILL' | 'PRODUCT' | 'CUSTOMER';
  title: string;
  subtitle: string;
  badge?: string;
  url: string;
}

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ isOpen, onClose }) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const navigate = useNavigate();
  const { products, orders, customers } = useStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);

  // The page behind stays still while the search is open.
  useScrollLock(isOpen);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [isOpen]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [
        ...orders.slice(0, 3).map((o) => ({
          id: o.id,
          type: 'BILL' as const,
          title: `Bill ${o.orderNumber}`,
          subtitle: `${o.customerName} • ${formatINR(o.grandTotal)}`,
          badge: o.paymentMethod,
          url: `/bills/${o.id}`,
        })),
        ...products.slice(0, 3).map((p) => ({
          id: p.id,
          type: 'PRODUCT' as const,
          title: p.name,
          subtitle: `SKU: ${p.sku} • ${p.totalStock} in stock`,
          badge: p.collection,
          url: `/products/${p.id}`,
        })),
        ...customers.slice(0, 2).map((c) => ({
          id: c.id,
          type: 'CUSTOMER' as const,
          title: c.name,
          subtitle: `${c.phone} • ${c.ordersCount} bills`,
          badge: c.segment,
          url: `/customers/${c.id}`,
        })),
      ];
    }

    const matched: SearchResult[] = [];

    // Search Bills
    orders.forEach((o) => {
      if (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.includes(q)
      ) {
        matched.push({
          id: o.id,
          type: 'BILL',
          title: `Bill ${o.orderNumber}`,
          subtitle: `${o.customerName} • ${o.items.length} items • ${formatINR(o.grandTotal)}`,
          badge: o.paymentMethod,
          url: `/bills/${o.id}`,
        });
      }
    });

    // Search Products & SKUs
    products.forEach((p) => {
      const variantMatch = p.variants.some((v) => v.sku.toLowerCase().includes(q));
      if (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        variantMatch
      ) {
        matched.push({
          id: p.id,
          type: 'PRODUCT',
          title: p.name,
          subtitle: `SKU: ${p.sku} • ${formatINR(p.price)} • ${p.totalStock} in stock`,
          badge: p.collection,
          url: `/products/${p.id}`,
        });
      }
    });

    // Search Customers
    customers.forEach((c) => {
      if (
        c.name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.email.toLowerCase().includes(q)
      ) {
        matched.push({
          id: c.id,
          type: 'CUSTOMER',
          title: c.name,
          subtitle: `${c.phone} • Total Bills: ${c.ordersCount}`,
          badge: c.segment,
          url: `/customers/${c.id}`,
        });
      }
    });

    // Every match up to 50; the list scrolls inside the box.
    return matched.slice(0, 50);
  }, [query, products, orders, customers]);

  useEffect(() => {
    setSelectedIndex(0);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [results]);

  const handleSelect = useCallback(
    (result: SearchResult) => {
      navigate(result.url);
      onClose();
    },
    [navigate, onClose]
  );

  // Arrow keys, Enter and Esc work wherever the focus is while the search is
  // open - not only inside the text box. Before, one click anywhere in the
  // box sent the arrows to the page behind, which scrolled instead.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      // Still picking a letter on a Telugu (or other) keyboard: not ours yet.
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = results.length;
        if (n === 0) return;
        setSelectedIndex((prev) => (e.key === 'ArrowDown' ? (prev + 1) % n : (prev - 1 + n) % n));
        inputRef.current?.focus({ preventScroll: true });
      } else if (e.key === 'Enter') {
        // A button reached with Tab (Close, Clear) keeps its own Enter.
        const target = e.target as HTMLElement | null;
        if (target && target !== inputRef.current && target.tagName === 'BUTTON') return;
        e.preventDefault();
        if (results[selectedIndex]) handleSelect(results[selectedIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, results, selectedIndex, handleSelect, onClose]);

  // Keep the highlighted result in sight when the arrows move past the edge.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`);
    if (!list || !el) return;
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top - 8;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 8;
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111111]/60 backdrop-blur-xs flex items-start justify-center p-4 sm:p-6 md:p-12 animate-in fade-in duration-150 cursor-pointer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#D5D5D8] border border-[#111111] shadow-2xl flex flex-col overflow-hidden max-h-[80vh] cursor-default"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => {
          // Clicking inside the box keeps the cursor in the text box, so
          // typing and the arrow keys carry on. The result list itself is
          // left alone so its scrollbar can still be dragged.
          if (e.target !== inputRef.current && e.target !== listRef.current) e.preventDefault();
        }}
      >
        {/* Search Input Bar */}
        <div className="p-4 border-b border-[rgba(0,0,0,0.18)] flex items-center gap-3 bg-[#E2E2E4]">
          <Search size={18} className="text-[#4A4844] shrink-0" />
          <input
            ref={inputRef}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            type="text"
            placeholder="Search bills, garments, SKUs, or patron phone numbers..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent font-mono text-xs sm:text-sm focus:outline-none placeholder:text-[#4A4844]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[#4A4844] hover:text-[#111111] p-1 shrink-0"
              title="Clear input"
            >
              <X size={14} />
            </button>
          )}
          <span className="hidden sm:inline-block text-[10px] font-mono text-[#4A4844] border border-[rgba(0,0,0,0.18)] px-1.5 py-0.5 bg-[#D5D5D8] shrink-0">
            ESC
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#4A4844] hover:text-[#111111] hover:bg-[rgba(0,0,0,0.1)] transition-colors border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Close search"
            title="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Results List */}
        <div ref={listRef} className="relative overflow-y-auto overscroll-contain flex-1 min-h-0 p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-12 text-center font-mono text-xs text-[#4A4844]">
              No records found matching "{query}"
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <div
                  key={`${item.type}-${item.id}`}
                  data-index={idx}
                  onClick={() => handleSelect(item)}
                  onMouseMove={(e) => {
                    // Only a real mouse move picks a row. When the arrow keys
                    // scroll the list under a still mouse, the row under it
                    // must not steal the highlight back.
                    const last = lastPointer.current;
                    if (last && last.x === e.clientX && last.y === e.clientY) return;
                    lastPointer.current = { x: e.clientX, y: e.clientY };
                    if (!isSelected) setSelectedIndex(idx);
                  }}
                  className={`p-3 flex items-center justify-between cursor-pointer font-mono transition-colors ${
                    isSelected ? 'bg-[#111111] text-[#E2E2E4]' : 'text-[#111111]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`p-2 shrink-0 ${
                        isSelected ? 'bg-[#D5D5D8]/10 text-[#E2E2E4]' : 'bg-[#D5D5D8] text-[#111111]'
                      }`}
                    >
                      {item.type === 'BILL' && <Receipt size={15} />}
                      {item.type === 'PRODUCT' && <Shirt size={15} />}
                      {item.type === 'CUSTOMER' && <Users size={15} />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate flex items-center gap-2">
                        <span>{item.title}</span>
                        {item.badge && (
                          <span
                            className={`text-[9px] px-1.5 py-0.2 uppercase ${
                              isSelected
                                ? 'bg-[#D5D5D8] text-[#111111]'
                                : 'bg-[rgba(0,0,0,0.1)] text-[#4A4844]'
                            }`}
                          >
                            {item.badge}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-[11px] truncate mt-0.5 ${
                          isSelected ? 'text-neutral-300' : 'text-[#4A4844]'
                        }`}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <ArrowRight
                    size={14}
                    className={`shrink-0 ml-2 ${
                      isSelected ? 'text-[#E2E2E4]' : 'text-[#4A4844]'
                    }`}
                  />
                </div>
              );
            })
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-3 border-t border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] flex items-center justify-between text-[10px] font-mono text-[#4A4844]">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>ESC Close</span>
          </div>
          <span className="font-semibold text-[#111111]">DENY TERMINAL DISPATCH</span>
        </div>
      </div>
    </div>
  );
};
