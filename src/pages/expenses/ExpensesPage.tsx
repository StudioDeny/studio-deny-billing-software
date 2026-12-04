import React, { useEffect, useMemo, useState } from 'react';
import { useStore, store } from '../../services/store';
import { Button } from '../../components/ui/Button';
import { usePaged } from '../../components/ui/Pagination';
import { formatINR, formatDateTime, istToday, toIstDateTime } from '../../utils/formatters';
import {
  EXPENSE_MODES,
  Expense,
  ExpenseMode,
  deleteExpense,
  expenseModeLabel,
  refreshExpenses,
  saveExpense,
  useExpenses,
} from '../../api/expenses';
import { Wallet, Plus, Save, Pencil, Trash2, X, Search } from 'lucide-react';

// What the shop spends: cause, date (now or picked), amount and how it was
// paid. Tracked for the month and the year, with the same date filters as
// the rest of the app.

type Range = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH' | 'PICK MONTH' | 'YEAR' | 'CUSTOM';
const RANGES: Range[] = ['ALL', 'TODAY', 'WEEK', 'MONTH', 'PICK MONTH', 'YEAR', 'CUSTOM'];

const fieldCls =
  'w-full bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] px-3 py-2 text-xs font-mono focus:outline-none focus:border-[#111111]';
const labelCls = 'block text-[10px] uppercase tracking-widest text-[#4A4844] mb-1';

// "YYYY-MM-DDTHH:mm" (IST) for a datetime-local box.
const nowLocal = () => toIstDateTime(new Date()).slice(0, 16).replace(' ', 'T');

export const ExpensesPage: React.FC = () => {
  const { staff, currentStaff } = useStore();
  const expensesOrNull = useExpenses();
  const expenses = useMemo(() => expensesOrNull || [], [expensesOrNull]);
  const loading = expensesOrNull === null;

  // Always read fresh when the page opens (another till may have added some).
  useEffect(() => {
    void refreshExpenses();
  }, []);

  const staffName = (id: string | null) => (id ? staff.find((s) => s.id === id)?.name || '—' : '—');

  // ---- the form (add, or edit one)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cause, setCause] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<ExpenseMode>('CASH');
  const [customDate, setCustomDate] = useState(false);
  const [dateValue, setDateValue] = useState(nowLocal);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setCause('');
    setAmount('');
    setMode('CASH');
    setCustomDate(false);
    setDateValue(nowLocal());
  };

  const startEdit = (e: Expense) => {
    setEditingId(e.id);
    setCause(e.cause);
    setAmount(String(e.amount));
    setMode(e.paymentMode);
    setCustomDate(true);
    setDateValue(e.spentAt.slice(0, 16).replace(' ', 'T'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const amt = Number(amount);
    if (!cause.trim()) {
      store.addToast('Cause Needed', 'Write what the money was spent on.', 'warning');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      store.addToast('Amount Needed', 'Enter the amount paid (more than ₹0).', 'warning');
      return;
    }
    let spentAt: string | null = null;
    if (customDate) {
      const d = new Date(`${dateValue}:00+05:30`);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dateValue) || isNaN(d.getTime())) {
        store.addToast('Pick The Date', 'Choose the date and time of this expense.', 'warning');
        return;
      }
      spentAt = d.toISOString();
    }
    setSaving(true);
    try {
      await saveExpense({
        id: editingId || undefined,
        cause,
        amount: Math.round(amt * 100) / 100,
        paymentMode: mode,
        spentAt,
        staffId: currentStaff?.id || null,
      });
      store.addToast(editingId ? 'Expense Updated' : 'Expense Added', `${cause.trim()} · ${formatINR(amt)}`, 'success');
      resetForm();
    } catch (err) {
      store.addToast('Not Saved', err instanceof Error ? err.message : 'Could not save this expense.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (e: Expense) => {
    if (!window.confirm(`Delete this expense?\n\n${e.cause} · ${formatINR(e.amount)} · ${formatDateTime(e.spentAt)}`)) return;
    try {
      await deleteExpense(e.id);
      if (editingId === e.id) resetForm();
      store.addToast('Expense Deleted', `${e.cause} · ${formatINR(e.amount)}`, 'info');
    } catch (err) {
      store.addToast('Not Deleted', err instanceof Error ? err.message : 'Could not delete this expense.', 'error');
    }
  };

  // ---- filters
  const todayStr = istToday();
  const [range, setRange] = useState<Range>('MONTH');
  const [pickMonth, setPickMonth] = useState(() => todayStr.slice(0, 7));
  const [pickYear, setPickYear] = useState(() => todayStr.slice(0, 4));
  const [fromDate, setFromDate] = useState(() => `${todayStr.slice(0, 8)}01`);
  const [toDate, setToDate] = useState(() => todayStr);
  const [modeFilter, setModeFilter] = useState<'ALL' | ExpenseMode>('ALL');
  const [search, setSearch] = useState('');

  const years = useMemo(() => {
    const ys = new Set<string>([todayStr.slice(0, 4)]);
    expenses.forEach((e) => ys.add(e.spentAt.slice(0, 4)));
    return Array.from(ys).sort().reverse();
  }, [expenses, todayStr]);

  const inRange = (at: string) => {
    switch (range) {
      case 'TODAY':
        return at.startsWith(todayStr);
      case 'WEEK': {
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        return at >= toIstDateTime(weekAgo);
      }
      case 'MONTH':
        return at.startsWith(todayStr.slice(0, 7));
      case 'PICK MONTH':
        return at.startsWith(pickMonth);
      case 'YEAR':
        return at.startsWith(pickYear);
      case 'CUSTOM': {
        const day = at.slice(0, 10);
        return (!fromDate || day >= fromDate) && (!toDate || day <= toDate);
      }
      default:
        return true;
    }
  };

  const inScope = expenses.filter((e) => inRange(e.spentAt));
  const q = search.trim().toLowerCase();
  const shown = inScope.filter(
    (e) => (modeFilter === 'ALL' || e.paymentMode === modeFilter) && (!q || e.cause.toLowerCase().includes(q))
  );
  const page = usePaged(shown, 15);

  const sum = (list: Expense[]) => list.reduce((s, e) => s + e.amount, 0);
  const monthTotal = sum(expenses.filter((e) => e.spentAt.startsWith(todayStr.slice(0, 7))));
  const yearTotal = sum(expenses.filter((e) => e.spentAt.startsWith(todayStr.slice(0, 4))));
  const shownTotal = sum(shown);
  const byMode = EXPENSE_MODES.map((m) => ({
    ...m,
    total: sum(inScope.filter((e) => e.paymentMode === m.value)),
    count: inScope.filter((e) => e.paymentMode === m.value).length,
  })).filter((m) => m.count > 0);

  const monthName = (ym: string) =>
    new Date(`${ym}-01T00:00:00+05:30`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const scopeLabel =
    range === 'PICK MONTH'
      ? monthName(pickMonth).toUpperCase()
      : range === 'YEAR'
      ? `YEAR ${pickYear}`
      : range === 'CUSTOM'
      ? `${fromDate || '...'} TO ${toDate || '...'}`
      : range === 'MONTH'
      ? `THIS MONTH (${monthName(todayStr.slice(0, 7)).toUpperCase()})`
      : range === 'WEEK'
      ? 'LAST 7 DAYS'
      : range === 'TODAY'
      ? 'TODAY'
      : 'ALL EXPENSES';

  return (
    <div className="space-y-6 animate-in fade-in duration-200 font-mono">
      {/* Header */}
      <div className="border-b border-[rgba(0,0,0,0.18)] pb-5">
        <div className="text-[10px] uppercase tracking-widest text-[#4A4844]">SHOP SPENDING</div>
        <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-[#111111] mt-1">EXPENSES</h1>
        <p className="text-xs text-[#4A4844] mt-1">What the shop spends, how it was paid - for the month and the year.</p>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)]">
          <div className="text-[10px] uppercase tracking-widest text-[#4A4844]">THIS MONTH</div>
          <div className="font-display font-extrabold text-2xl text-[#111111] mt-1">{formatINR(monthTotal)}</div>
          <div className="text-[10px] text-[#4A4844]">{monthName(todayStr.slice(0, 7))}</div>
        </div>
        <div className="p-4 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)]">
          <div className="text-[10px] uppercase tracking-widest text-[#4A4844]">THIS YEAR</div>
          <div className="font-display font-extrabold text-2xl text-[#111111] mt-1">{formatINR(yearTotal)}</div>
          <div className="text-[10px] text-[#4A4844]">{todayStr.slice(0, 4)}</div>
        </div>
        <div className="p-4 bg-[#111111] text-[#E2E2E4] border border-[#111111]">
          <div className="text-[10px] uppercase tracking-widest text-neutral-400">SHOWN BELOW</div>
          <div className="font-display font-extrabold text-2xl mt-1">{formatINR(shownTotal)}</div>
          <div className="text-[10px] text-neutral-400">
            {shown.length} expense{shown.length === 1 ? '' : 's'} · {scopeLabel}
          </div>
        </div>
      </div>

      {/* Add / edit */}
      <form onSubmit={handleSave} className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] p-5 space-y-4 shadow-subtle">
        <div className="flex items-center justify-between border-b border-[rgba(0,0,0,0.1)] pb-3">
          <div className="flex items-center gap-2">
            <Wallet size={16} className="text-[#111111]" />
            <h2 className="font-bold text-xs uppercase tracking-wider text-[#111111]">
              {editingId ? 'EDIT EXPENSE' : 'ADD EXPENSE'}
            </h2>
          </div>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-[10px] uppercase underline text-[#4A4844] hover:text-[#111111] flex items-center gap-1">
              <X size={11} /> CANCEL EDIT
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className={labelCls}>Cause</label>
            <input
              type="text"
              value={cause}
              maxLength={200}
              onChange={(e) => setCause(e.target.value)}
              placeholder="e.g. Shop rent, electricity, courier, tea"
              className={fieldCls}
            />
          </div>
          <div className="md:col-span-3">
            <label className={labelCls}>Amount paid (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className={`${fieldCls} font-bold`}
            />
          </div>
          <div className="md:col-span-4">
            <label className={labelCls}>Mode of payment</label>
            <div className="grid grid-cols-5 border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8]">
              {EXPENSE_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setMode(m.value)}
                  className={`py-2 text-[10px] font-bold uppercase transition-colors ${
                    mode === m.value ? 'bg-[#111111] text-[#E2E2E4]' : 'text-[#4A4844] hover:text-[#111111]'
                  }`}
                  title={m.label}
                >
                  {m.value === 'BANK' ? 'BANK' : m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className={labelCls}>Date</label>
            <div className="flex border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setCustomDate(false)}
                className={`px-3 py-2 uppercase ${!customDate ? 'bg-[#111111] text-[#E2E2E4]' : 'text-[#4A4844] hover:text-[#111111]'}`}
              >
                {editingId ? 'KEEP DATE' : 'NOW (AUTOMATIC)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomDate(true);
                  if (!dateValue) setDateValue(nowLocal());
                }}
                className={`px-3 py-2 uppercase ${customDate ? 'bg-[#111111] text-[#E2E2E4]' : 'text-[#4A4844] hover:text-[#111111]'}`}
              >
                PICK DATE & TIME
              </button>
            </div>
          </div>
          {customDate && (
            <div>
              <label className={labelCls}>Date & time (IST)</label>
              <input
                type="datetime-local"
                value={dateValue}
                onChange={(e) => setDateValue(e.target.value)}
                className={fieldCls}
              />
            </div>
          )}
          <div className="ml-auto">
            <Button type="submit" variant="primary" size="md" disabled={saving} icon={editingId ? <Save size={14} /> : <Plus size={14} />}>
              {saving ? 'SAVING...' : editingId ? 'SAVE CHANGES' : 'ADD EXPENSE'}
            </Button>
          </div>
        </div>
      </form>

      {/* Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap border border-[rgba(0,0,0,0.18)] bg-[#D5D5D8] text-xs">
            {RANGES.map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-3 py-1.5 font-bold uppercase transition-colors ${
                  range === r ? 'bg-[#111111] text-[#E2E2E4]' : 'text-[#4A4844] hover:text-[#111111]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'ALL' | ExpenseMode)}
            aria-label="Mode of payment"
            className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] px-3 py-1.5 text-xs font-bold uppercase focus:outline-none focus:border-[#111111]"
          >
            <option value="ALL">ALL MODES</option>
            {EXPENSE_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label.toUpperCase()}
              </option>
            ))}
          </select>
          <div className="flex-1 min-w-[180px] flex items-center gap-2 bg-[#D5D5D8] px-3 py-1.5 border border-[rgba(0,0,0,0.18)] focus-within:border-[#111111]">
            <Search size={14} className="text-[#4A4844] shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cause..."
              className="w-full bg-transparent text-xs focus:outline-none placeholder:text-[#4A4844]"
            />
          </div>
        </div>

        {(range === 'PICK MONTH' || range === 'YEAR' || range === 'CUSTOM') && (
          <div className="flex flex-wrap items-end gap-3 text-xs">
            {range === 'PICK MONTH' && (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-widest text-[#4A4844]">MONTH</span>
                <input type="month" value={pickMonth} onChange={(e) => setPickMonth(e.target.value)} className={fieldCls} />
              </label>
            )}
            {range === 'YEAR' && (
              <label className="flex flex-col gap-1">
                <span className="text-[10px] uppercase tracking-widest text-[#4A4844]">YEAR</span>
                <select value={pickYear} onChange={(e) => setPickYear(e.target.value)} className={fieldCls}>
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {range === 'CUSTOM' && (
              <>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-widest text-[#4A4844]">FROM</span>
                  <input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} className={fieldCls} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-widest text-[#4A4844]">TO</span>
                  <input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} className={fieldCls} />
                </label>
              </>
            )}
            <span className="text-[10px] uppercase tracking-widest text-[#4A4844] pb-2">{scopeLabel}</span>
          </div>
        )}

        {/* By mode of payment, for the dates picked */}
        {byMode.length > 0 && (
          <div className="flex flex-wrap gap-2 text-[11px]">
            {byMode.map((m) => (
              <div key={m.value} className="px-3 py-1.5 bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)]">
                <span className="text-[#4A4844] uppercase">{m.label}:</span>{' '}
                <span className="font-bold text-[#111111]">{formatINR(m.total)}</span>{' '}
                <span className="text-[#4A4844]">({m.count})</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* List */}
      <div className="bg-[#D5D5D8] border border-[rgba(0,0,0,0.18)] shadow-subtle overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#E2E2E4] border-b border-[rgba(0,0,0,0.18)] text-[10px] uppercase tracking-widest text-[#4A4844]">
              <th className="text-left px-4 py-2.5">Date & time</th>
              <th className="text-left px-4 py-2.5">Cause</th>
              <th className="text-left px-4 py-2.5">Mode</th>
              <th className="text-right px-4 py-2.5">Amount</th>
              <th className="text-left px-4 py-2.5">Added by</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(0,0,0,0.1)]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[#4A4844]">Loading expenses...</td>
              </tr>
            ) : shown.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[#4A4844]">
                  No expenses {q || modeFilter !== 'ALL' ? 'match these filters' : 'for these dates'}.
                </td>
              </tr>
            ) : (
              page.rows.map((e) => (
                <tr key={e.id} className={editingId === e.id ? 'bg-[#E2E2E4]' : ''}>
                  <td className="px-4 py-2.5 whitespace-nowrap">{formatDateTime(e.spentAt)}</td>
                  <td className="px-4 py-2.5 font-bold text-[#111111]">{e.cause}</td>
                  <td className="px-4 py-2.5 uppercase">{expenseModeLabel(e.paymentMode)}</td>
                  <td className="px-4 py-2.5 text-right font-bold text-[#111111]">{formatINR(e.amount)}</td>
                  <td className="px-4 py-2.5 text-[#4A4844]">{staffName(e.staffId)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <button onClick={() => startEdit(e)} className="p-1 text-[#4A4844] hover:text-[#111111]" title="Edit">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => handleDelete(e)} className="p-1 text-[#4A4844] hover:text-red-600" title="Delete">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {shown.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-[#111111] font-bold text-[#111111]">
                <td className="px-4 py-2.5" colSpan={3}>
                  TOTAL ({shown.length})
                </td>
                <td className="px-4 py-2.5 text-right">{formatINR(shownTotal)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {page.pager}
    </div>
  );
};
