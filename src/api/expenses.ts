import { useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabaseClient';
import { fetchAllRows } from './fetchAll';
import { toIstDateTime } from '../utils/formatters';
import { DbPosExpense } from '../types/supabase';

// What the shop spends (Expenses page, right below Sales Audit). Only staff
// with the EXPENSES permission can read or change them (db/migrations/0015);
// for everyone else the list is simply empty.

export type ExpenseMode = DbPosExpense['payment_mode'];

export const EXPENSE_MODES: { value: ExpenseMode; label: string }[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK', label: 'Bank transfer' },
  { value: 'OTHER', label: 'Other' },
];

export const expenseModeLabel = (mode: string) => EXPENSE_MODES.find((m) => m.value === mode)?.label || mode;

export interface Expense {
  id: string;
  cause: string;
  amount: number;
  paymentMode: ExpenseMode;
  // "YYYY-MM-DD HH:mm:ss" in IST, like every bill time.
  spentAt: string;
  staffId: string | null;
}

export async function fetchExpenses(): Promise<Expense[]> {
  const { data, error } = await fetchAllRows((from, to) =>
    supabase
      .from('pos_expenses')
      .select('id, cause, amount, payment_mode, spent_at, staff_id, created_at')
      .order('spent_at', { ascending: false })
      .order('id')
      .range(from, to)
  );
  if (error) throw new Error(error.message);
  return ((data || []) as DbPosExpense[]).map((r) => ({
    id: r.id,
    cause: r.cause,
    amount: Number(r.amount) || 0,
    paymentMode: r.payment_mode,
    spentAt: toIstDateTime(r.spent_at),
    staffId: r.staff_id,
  }));
}

export async function saveExpense(input: {
  id?: string;
  cause: string;
  amount: number;
  paymentMode: ExpenseMode;
  // ISO time; null = now.
  spentAt: string | null;
  staffId: string | null;
}): Promise<void> {
  const row: Record<string, unknown> = {
    cause: input.cause.trim(),
    amount: input.amount,
    payment_mode: input.paymentMode,
    ...(input.spentAt ? { spent_at: input.spentAt } : input.id ? {} : { spent_at: new Date().toISOString() }),
  };
  if (!input.id) row.staff_id = input.staffId;
  const { error } = input.id
    ? await supabase.from('pos_expenses').update(row).eq('id', input.id)
    : await supabase.from('pos_expenses').insert(row);
  if (error) throw new Error(error.message);
  await refreshExpenses();
}

export async function deleteExpense(id: string): Promise<void> {
  const { error } = await supabase.from('pos_expenses').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await refreshExpenses();
}

// ---- one shared list for the Expenses page and Sales Audit
let cache: Expense[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function refreshExpenses(): Promise<void> {
  loading = fetchExpenses()
    .then((list) => {
      cache = list;
      listeners.forEach((l) => l());
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
  return loading;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (cache === null && !loading) void refreshExpenses();
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => cache;

/** Every expense, newest first; null until the first load finishes. */
export function useExpenses(): Expense[] | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
