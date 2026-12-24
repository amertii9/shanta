import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Calculator, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { apiRequest, resolveAssetUrl } from '../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
} from '../components/ui/Primitives';
import { ImageUploader } from '../components/forms/ImageUploader';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  Expense,
  ExpenseCategory,
  ExpenseType,
  TripSummary,
} from '../types';
import { findPreferredAccount, getTripLabel, pickDefaultTripId } from '../utils/accounts';
import { formatDate, formatMoney } from '../utils/format';

export const ExpensesPage: React.FC = () => {
  const { user } = useAuth();
  const { t, tx } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [summaries, setSummaries] = useState<{
    total_etb: string;
    total_operating_etb: string;
    by_category_etb: Record<string, string>;
    by_currency_original: Record<string, string>;
  } | null>(null);

  const [filters, setFilters] = useState({
    trip_id: searchParams.get('trip_id') || '',
    category: '',
    currency: '',
    expense_type: '',
    from: '',
    to: '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCat, setNewCat] = useState({ group: 'Custom', name: '' });
  const [editingCat, setEditingCat] = useState<ExpenseCategory | null>(null);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [catSaving, setCatSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    title: '',
    category_group: 'Travel',
    category: 'Flight ticket',
    expense_type: 'trip_expense' as ExpenseType,
    amount: '',
    currency: 'ETB' as Currency,
    exchange_rate: '',
    date: new Date().toISOString().slice(0, 10),
    nights: '',
    nightly_rate: '',
    trip_id: '',
    payment_method: 'Cash',
    account_type: '',
    account_id: '',
    description: '',
    receipt_url: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const [expRes, catRes, tripRes, bankRes, cashRes] = await Promise.all([
        apiRequest<{ expenses: Expense[]; summaries: typeof summaries }>(`/expenses?${qs.toString()}`),
        apiRequest<{ categories: ExpenseCategory[] }>('/expense-categories'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
      ]);
      setExpenses(expRes.expenses);
      setSummaries(expRes.summaries);
      setCategories(catRes.categories);
      setTrips(tripRes.trips);
      setBanks(bankRes.bank_accounts);
      setCashes(cashRes.cash_accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load expenses'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filters.trip_id, filters.category, filters.currency, filters.expense_type, filters.from, filters.to]);

  const isAccommodation =
    form.category_group.toLowerCase() === 'accommodation' ||
    ['hotel', 'apartment', 'other accommodation'].includes(form.category.toLowerCase());

  const openExpenseModal = (overrideTripId?: string) => {
    setModalError('');
    const pref = findPreferredAccount(form.currency, form.payment_method, cashes, banks);
    setForm((prev) => ({
      ...prev,
      trip_id: overrideTripId || prev.trip_id || pickDefaultTripId(trips),
      account_type: pref.account_type,
      account_id: pref.account_id,
      payment_method: pref.payment_method,
    }));
    setModalOpen(true);
  };

  useEffect(() => {
    if (!loading && searchParams.get('new') === '1') {
      const qTrip = searchParams.get('trip_id') || '';
      openExpenseModal(qTrip);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [loading, searchParams]);

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const payload: Record<string, unknown> = {
        title: form.title,
        category_group: form.category_group,
        category: form.category,
        expense_type: form.expense_type,
        amount: form.amount,
        currency: form.currency,
        exchange_rate: form.exchange_rate,
        date: form.date,
        trip_id: form.trip_id,
        payment_method: form.payment_method,
        account_type: form.account_type,
        account_id: form.account_id,
        description: form.description,
        receipt_url: form.receipt_url,
      };
      if (isAccommodation && form.nights && Number(form.nights) > 0) {
        payload.nights = Number(form.nights);
      }
      await apiRequest('/expenses', { method: 'POST', body: JSON.stringify(payload) });
      setModalOpen(false);
      setForm({ ...form, title: '', amount: '', nights: '', nightly_rate: '', description: '', receipt_url: '' });
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to save expense'));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setCatSaving(true);
    try {
      if (editingCat) {
        const res = await apiRequest<{ category: ExpenseCategory }>(`/expense-categories/${editingCat.id}`, {
          method: 'PATCH',
          body: JSON.stringify(newCat),
        });
        if (filters.category === editingCat.name) {
          setFilters((prev) => ({ ...prev, category: res.category.name }));
        }
        if (form.category === editingCat.name) {
          setForm((prev) => ({
            ...prev,
            category: res.category.name,
            category_group: res.category.group,
          }));
        }
        setEditingCat(null);
      } else {
        await apiRequest('/expense-categories', { method: 'POST', body: JSON.stringify(newCat) });
      }
      setNewCat({ group: 'Custom', name: '' });
      await loadData();
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : t(editingCat ? 'Failed to update category' : 'Failed to add category')
      );
    } finally {
      setCatSaving(false);
    }
  };

  const handleDeleteCategory = async (cat: ExpenseCategory) => {
    setModalError('');
    setCatSaving(true);
    try {
      await apiRequest(`/expense-categories/${cat.id}`, { method: 'DELETE' });
      setConfirmDeleteCatId(null);
      if (editingCat?.id === cat.id) {
        setEditingCat(null);
        setNewCat({ group: 'Custom', name: '' });
      }
      if (filters.category === cat.name) {
        setFilters((prev) => ({ ...prev, category: '' }));
      }
      if (form.category === cat.name) {
        const fallback = categories.find((item) => item.id !== cat.id);
        setForm((prev) => ({
          ...prev,
          category: fallback?.name || '',
          category_group: fallback?.group || 'Custom',
        }));
      }
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to delete category'));
    } finally {
      setCatSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to reverse expense'));
    } finally {
      setSaving(false);
    }
  };

  const accountOptions = [
    ...cashes
      .filter((c) => c.currency === form.currency)
      .map((c) => ({ key: `cash:${c.id}`, type: 'cash', id: c.id, label: `${c.name} (${c.current_balance} ${c.currency})` })),
    ...(form.currency === 'ETB'
      ? banks.map((b) => ({ key: `bank:${b.id}`, type: 'bank', id: b.id, label: `${b.account_name} (${b.current_balance} ETB)` }))
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Travel & Operational Expenses')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Track trip, package service, personal inventory, and general expenses across ETB, USD, and AED')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setModalError('');
              setEditingCat(null);
              setConfirmDeleteCatId(null);
              setNewCat({ group: 'Custom', name: '' });
              setCatModalOpen(true);
            }}
          >
            <Tag className="h-4 w-4" /> {t('Manage Categories')}
          </Button>
          <Button onClick={() => openExpenseModal()}>
            <Plus className="h-4 w-4" /> {t('Record Expense')}
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {/* Summaries */}
      {summaries && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-l-4 border-l-[#6C72FF] p-4">
            <div className="text-xs font-semibold uppercase text-dash-muted">{t('Total Recorded (ETB)')}</div>
            <div className="mt-1 text-xl font-bold text-dash-text">{formatMoney(summaries.total_etb)}</div>
          </Card>
          <Card className="border-l-4 border-l-[#CB3CFF] p-4">
            <div className="text-xs font-semibold uppercase text-dash-muted">{t('Unallocated Operating (ETB)')}</div>
            <div className="mt-1 text-xl font-bold text-dash-text">{formatMoney(summaries.total_operating_etb)}</div>
          </Card>
          <Card className="p-4 sm:col-span-2">
            <div className="text-xs font-semibold uppercase text-dash-muted">{t('By Currency (Original)')}</div>
            <div className="mt-2 flex flex-wrap gap-4 text-sm font-semibold text-dash-text">
              {Object.entries(summaries.by_currency_original).map(([cur, amt]) => (
                <span key={cur} className="rounded-lg bg-dash-surfaceAlt px-3 py-1">
                  {formatMoney(amt, cur)}
                </span>
              ))}
              {Object.keys(summaries.by_currency_original).length === 0 && (
                <span className="text-dash-muted">{t('No expenses yet')}</span>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Filters */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <select
            value={filters.trip_id}
            onChange={(e) => setFilters({ ...filters, trip_id: e.target.value })}
            className="rounded-xl border border-dash-border px-3 py-2 text-sm"
          >
            <option value="">{t('All Trips')}</option>
            {trips.map((tItem) => (
              <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code}</option>
            ))}
          </select>
          <select
            value={filters.expense_type}
            onChange={(e) => setFilters({ ...filters, expense_type: e.target.value })}
            className="rounded-xl border border-dash-border px-3 py-2 text-sm"
          >
            <option value="">{t('All Types')}</option>
            <option value="trip_expense">{t('Trip Expenses')}</option>
            <option value="package_service_expense">{t('Package Service')}</option>
            <option value="personal_inventory_expense">{t('Personal Inventory')}</option>
            <option value="general_business_expense">{t('General Business')}</option>
          </select>
          <select
            value={filters.category}
            onChange={(e) => setFilters({ ...filters, category: e.target.value })}
            className="rounded-xl border border-dash-border px-3 py-2 text-sm"
          >
            <option value="">{t('All Categories')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>
          <select
            value={filters.currency}
            onChange={(e) => setFilters({ ...filters, currency: e.target.value })}
            className="rounded-xl border border-dash-border px-3 py-2 text-sm"
          >
            <option value="">{t('All Currencies')}</option>
            <option value="ETB">ETB</option>
            <option value="USD">USD</option>
            <option value="AED">AED</option>
          </select>
          <input
            type="date"
            value={filters.from}
            onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            className="rounded-xl border border-dash-border px-3 py-2 text-sm"
          />
          <input
            type="date"
            value={filters.to}
            onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            className="rounded-xl border border-dash-border px-3 py-2 text-sm"
          />
        </div>
      </Card>

      {/* Expenses Table */}
      {loading ? (
        <LoadingState label={t('Loading expenses...')} />
      ) : expenses.length === 0 ? (
        <EmptyState
          title={t('No expenses found')}
          description={t('Record travel, accommodation, daily, or business expenses to track trip profitability.')}
          action={<Button onClick={() => openExpenseModal()}>{t('Record Expense')}</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('Date & Trip')}</th>
                  <th className="px-4 py-3">{t('Title & Category')}</th>
                  <th className="px-4 py-3">{t('Type')}</th>
                  <th className="px-4 py-3">{t('Original')}</th>
                  <th className="px-4 py-3">{t('ETB Equivalent')}</th>
                  <th className="px-4 py-3">{t('Receipt')}</th>
                  <th className="px-4 py-3 text-right">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {expenses.map((exp) => {
                  const canAllocate =
                    exp.expense_type !== 'package_service_expense' &&
                    Number(exp.amount_etb) - Number(exp.allocated_amount_etb) > 0.009;
                  return (
                  <tr key={exp.id} className="h-14 transition dash-row-hover">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div>{formatDate(exp.date)}</div>
                      <div className="text-[11px] font-semibold text-dash-accentText">{t(getTripLabel(trips, exp.trip_id))}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-dash-text">{exp.title}</div>
                      <div className="text-xs text-dash-muted">
                        {t(exp.category_group)} · {exp.category}
                        {exp.nights && exp.nights > 0 ? (
                          <span className="ml-1.5 inline-block rounded-md bg-[#3A36DB]/15 px-1.5 py-0.5 text-[11px] font-medium text-dash-primaryText">
                            {exp.nights} {t(exp.nights === 1 ? 'night' : 'nights')} (
                            {formatMoney(Number(exp.original_amount) / exp.nights, exp.original_currency)}/{t('night')})
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-dash-muted">
                      {tx(exp.expense_type)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatMoney(exp.original_amount, exp.original_currency)}
                      <div className="text-[11px] text-dash-muted">{t('Rate')}: {exp.exchange_rate}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold text-dash-text">
                      {formatMoney(exp.amount_etb)}
                      {Number(exp.allocated_amount_etb) > 0 && (
                        <div className="text-[11px] text-dash-primaryText">
                          {t('Capitalized')}: {formatMoney(exp.allocated_amount_etb)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {exp.receipt_url ? (
                        <a href={resolveAssetUrl(exp.receipt_url)} target="_blank" rel="noreferrer" className="text-xs font-medium text-dash-primaryText underline">
                          {t('View')}
                        </a>
                      ) : (
                        <span className="text-xs text-dash-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1 whitespace-nowrap">
                      {canAllocate && exp.expense_type === 'personal_inventory_expense' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/inventory?allocate_expense=${exp.id}`)}
                        >
                          <Calculator className="h-3.5 w-3.5" /> {t('Allocate')}
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(exp)}>
                        <Trash2 className="h-4 w-4 text-dash-danger" />
                      </Button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('Record Business Expense')}
        maxWidth="max-w-2xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCreateExpense} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Expense Title *')}</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder={t('e.g. Hotel 5 nights in Deira')}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Category *')}</label>
              <select
                value={form.category}
                onChange={(e) => {
                  const found = categories.find((c) => c.name === e.target.value);
                  const nextGroup = found?.group || 'Business';
                  const nextIsAcc =
                    nextGroup.toLowerCase() === 'accommodation' ||
                    ['hotel', 'apartment', 'other accommodation'].includes(e.target.value.toLowerCase());
                  setForm({
                    ...form,
                    category: e.target.value,
                    category_group: nextGroup,
                    nights: nextIsAcc ? form.nights : '',
                    nightly_rate: nextIsAcc ? form.nightly_rate : '',
                  });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    [{t(c.group)}] {c.name}
                  </option>
                ))}
              </select>
            </div>
            {isAccommodation && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-dash-muted">
                    {t('Nights Stayed')} ({form.category})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder={t('e.g. 5')}
                    value={form.nights}
                    onChange={(e) => {
                      const n = e.target.value;
                      const rate = Number(form.nightly_rate);
                      const nextAmount =
                        n && Number(n) > 0 && form.nightly_rate && rate > 0
                          ? (Number(n) * rate).toFixed(2)
                          : form.amount;
                      setForm({ ...form, nights: n, amount: nextAmount });
                    }}
                    className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-dash-muted">
                    {t('Rate per Night ({currency}, optional)', { currency: form.currency })}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder={t('Auto-calculates total')}
                    value={form.nightly_rate}
                    onChange={(e) => {
                      const r = e.target.value;
                      const n = Number(form.nights);
                      const nextAmount =
                        form.nights && n > 0 && r && Number(r) > 0
                          ? (n * Number(r)).toFixed(2)
                          : form.amount;
                      setForm({ ...form, nightly_rate: r, amount: nextAmount });
                    }}
                    className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Expense Allocation Type')}</label>
              <select
                value={form.expense_type}
                onChange={(e) => setForm({ ...form, expense_type: e.target.value as ExpenseType })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="trip_expense">{t('Trip Expense')}</option>
                <option value="package_service_expense">{t('Package Service Expense')}</option>
                <option value="personal_inventory_expense">{t('Personal Inventory Expense (Allocatable)')}</option>
                <option value="general_business_expense">{t('General Business Expense')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip')}</label>
              <select
                value={form.trip_id}
                onChange={(e) => setForm({ ...form, trip_id: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('General / Unassigned')}</option>
                {trips.map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code} — {tItem.trip.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('Total Amount *')}
                {isAccommodation && Number(form.nights) > 0 && Number(form.amount) > 0 && (
                  <span className="ml-2 font-normal text-dash-primaryText">
                    ({(Number(form.amount) / Number(form.nights)).toFixed(2)} {form.currency}/{t('night')})
                  </span>
                )}
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value, nightly_rate: '' })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Currency *')}</label>
              <select
                value={form.currency}
                onChange={(e) => {
                  const cur = e.target.value as Currency;
                  const pref = findPreferredAccount(cur, form.payment_method, cashes, banks);
                  setForm({ ...form, currency: cur, account_type: pref.account_type, account_id: pref.account_id });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="ETB">ETB</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
              </select>
            </div>
            {form.currency !== 'ETB' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Exchange Rate to ETB (optional)')}</label>
                <input
                  type="number"
                  step="0.0001"
                  placeholder={t('Uses trip/default rate if blank')}
                  value={form.exchange_rate}
                  onChange={(e) => setForm({ ...form, exchange_rate: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Date *')}</label>
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Pay From Account (optional)')}</label>
              <select
                value={form.account_id ? `${form.account_type}:${form.account_id}` : ''}
                onChange={(e) => {
                  if (!e.target.value) {
                    setForm({ ...form, account_type: '', account_id: '' });
                    return;
                  }
                  const [acctType, id] = e.target.value.split(':');
                  setForm({ ...form, account_type: acctType, account_id: id, payment_method: acctType === 'bank' ? 'Bank Transfer' : 'Cash' });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Record only (do not deduct wallet)')}</option>
                {accountOptions.map((o) => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>
          <textarea
            rows={2}
            placeholder={t('Description / notes')}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />
          <ImageUploader
            category="receipts"
            urls={form.receipt_url ? [form.receipt_url] : []}
            onChange={(urls) => setForm({ ...form, receipt_url: urls[0] || '' })}
            label={t('Optional Receipt / Photo Attachment')}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Save Expense')}</Button>
          </div>
        </form>
      </Modal>

      {/* Manage Expense Categories Modal */}
      <Modal
        open={catModalOpen}
        onClose={() => {
          setCatModalOpen(false);
          setEditingCat(null);
          setConfirmDeleteCatId(null);
        }}
        title={t('Expense Categories')}
        maxWidth="max-w-lg"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <div className="space-y-4">
          <form onSubmit={handleSaveCategory} className="space-y-3 rounded-xl border border-dash-border bg-dash-input/60 p-3.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-dash-muted">
              {editingCat ? t('Edit Category') : t('Add Custom Expense Category')}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <select
                value={newCat.group}
                onChange={(e) => setNewCat({ ...newCat, group: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="Travel">{t('Travel')}</option>
                <option value="Accommodation">{t('Accommodation')}</option>
                <option value="Daily">{t('Daily')}</option>
                <option value="Business">{t('Business')}</option>
                <option value="Custom">{t('Custom')}</option>
              </select>
              <input
                required
                placeholder={t('Category Name')}
                value={newCat.name}
                onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {editingCat && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingCat(null);
                    setNewCat({ group: 'Custom', name: '' });
                  }}
                >
                  {t('Cancel Edit')}
                </Button>
              )}
              <Button type="submit" size="sm" disabled={catSaving}>
                {catSaving
                  ? t('Saving...')
                  : editingCat
                  ? t('Save Changes')
                  : t('Add Category')}
              </Button>
            </div>
          </form>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {[...categories]
              .sort((a, b) => Number(b.is_custom) - Number(a.is_custom) || a.group.localeCompare(b.group) || a.name.localeCompare(b.name))
              .map((c) => {
                const canModify = c.is_custom || user?.role === 'admin';
                const isConfirming = confirmDeleteCatId === c.id;
                const isEditing = editingCat?.id === c.id;
                return (
                  <div
                    key={c.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-sm transition ${
                      isEditing
                        ? 'border-[#6C72FF]/60 bg-[#3A36DB]/10'
                        : 'border-dash-border/70 bg-dash-input/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-dash-text">{c.name}</span>
                        <span className="rounded-full border border-dash-border bg-dash-surface px-2 py-0.5 text-[10px] font-semibold text-dash-muted">
                          {t(c.group)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            c.is_custom
                              ? 'bg-[#CB3CFF]/15 text-dash-accentText'
                              : 'bg-[#3A36DB]/15 text-dash-primaryText'
                          }`}
                        >
                          {c.is_custom ? t('Custom') : t('Built-in')}
                        </span>
                      </div>
                    </div>
                    {canModify && (
                      <div className="flex shrink-0 items-center gap-1">
                        {isConfirming ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="danger"
                              disabled={catSaving}
                              onClick={() => handleDeleteCategory(c)}
                            >
                              {t('Delete')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={catSaving}
                              onClick={() => setConfirmDeleteCatId(null)}
                            >
                              {t('Cancel')}
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title={t('Edit Category')}
                              onClick={() => {
                                setModalError('');
                                setConfirmDeleteCatId(null);
                                setEditingCat(c);
                                setNewCat({ group: c.group, name: c.name });
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              title={t('Delete Category')}
                              className="text-dash-danger hover:text-dash-danger"
                              onClick={() => {
                                setModalError('');
                                setConfirmDeleteCatId(c.id);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('Reverse Expense')}
        message={t('Reverse and archive "{title}" ({amount})? If paid from a cash/bank wallet, the balance will be restored.', {
          title: deleteTarget?.title || '',
          amount: formatMoney(deleteTarget?.amount_etb),
        })}
        confirmLabel={t('Reverse Expense')}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        loading={saving}
      />
    </div>
  );
};
