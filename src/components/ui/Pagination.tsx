import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { clsx } from 'clsx';

// Long lists show one page at a time: "11-20 OF 65" with PREV / NEXT and
// page numbers. Back to page 1 whenever the list itself changes (a search,
// a filter), so nobody is left looking at an empty page.
export function usePaged<T extends { id?: string }>(items: T[], pageSize = 15) {
  const [page, setPage] = useState(1);
  const key = `${items.length}:${items[0]?.id ?? ''}`;
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    if (page !== 1) setPage(1);
  }
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  return {
    rows: items.slice(start, start + pageSize),
    pager: (
      <Pagination
        page={current}
        pages={pages}
        total={items.length}
        from={start + 1}
        to={Math.min(items.length, start + pageSize)}
        onPage={setPage}
      />
    ),
  };
}

// 1 ... 4 5 6 ... 12 around the current page.
function pageList(page: number, pages: number): (number | '...')[] {
  const want = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages));
  const list: (number | '...')[] = [];
  Array.from(want)
    .sort((a, b) => a - b)
    .forEach((p, i, arr) => {
      if (i > 0 && p - arr[i - 1] > 1) list.push('...');
      list.push(p);
    });
  return list;
}

export const Pagination: React.FC<{
  page: number;
  pages: number;
  total: number;
  from: number;
  to: number;
  onPage: (page: number) => void;
  className?: string;
}> = ({ page, pages, total, from, to, onPage, className }) => {
  if (pages <= 1) return null;
  const box =
    'h-8 min-w-[2rem] px-2.5 flex items-center justify-center border text-[11px] font-mono font-bold uppercase transition-colors';
  return (
    <nav
      aria-label="Pages"
      className={clsx(
        'flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[rgba(0,0,0,0.18)] font-mono no-print',
        className
      )}
    >
      <span className="text-[10px] uppercase tracking-widest text-[#4A4844]">
        {from}-{to} OF {total}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          className={clsx(box, 'gap-1 bg-[#D5D5D8] border-[rgba(0,0,0,0.18)] text-[#111111] hover:border-[#111111] disabled:opacity-30')}
        >
          <ChevronLeft size={13} />
          <span className="hidden sm:inline">PREV</span>
        </button>
        {pageList(page, pages).map((p, i) =>
          p === '...' ? (
            <span key={`gap-${i}`} className="px-1 text-[11px] text-[#4A4844]">
              ...
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPage(p)}
              aria-current={p === page ? 'page' : undefined}
              className={clsx(
                box,
                p === page
                  ? 'bg-[#111111] text-[#E2E2E4] border-[#111111]'
                  : 'bg-[#D5D5D8] text-[#111111] border-[rgba(0,0,0,0.18)] hover:border-[#111111]'
              )}
            >
              {p}
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          className={clsx(box, 'gap-1 bg-[#D5D5D8] border-[rgba(0,0,0,0.18)] text-[#111111] hover:border-[#111111] disabled:opacity-30')}
        >
          <span className="hidden sm:inline">NEXT</span>
          <ChevronRight size={13} />
        </button>
      </div>
    </nav>
  );
};

// For lists inside screens that return early: the rows and the page buttons,
// without calling the hook in the screen itself.
export function Paged<T extends { id?: string }>({
  items,
  size = 10,
  children,
}: {
  items: T[];
  size?: number;
  children: (rows: T[], pager: React.ReactNode) => React.ReactNode;
}) {
  const { rows, pager } = usePaged(items, size);
  return <>{children(rows, pager)}</>;
}
