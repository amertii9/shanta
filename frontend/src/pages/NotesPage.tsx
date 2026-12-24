import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Circle,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Plane,
  Plus,
  Search,
  ShoppingBag,
  StickyNote,
  Store,
  Trash2,
  User,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
} from '../components/ui/Primitives';
import { useLanguage } from '../context/LanguageContext';
import { usePortal } from '../context/PortalContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  ExchangeRate,
  OrderNote,
  OrderNoteStatus,
  OrderNoteType,
  TripSummary,
} from '../types';
import { findPreferredAccount, pickDefaultTripId } from '../utils/accounts';
import { formatRateInput, resolveActiveRates } from '../utils/currency';
import { formatDate, formatMoney } from '../utils/format';

interface NoteFormState {
  note_type: OrderNoteType;
  title: string;
  content: string;
  quantity: string;
  buy_price: string;
  buy_currency: Currency;
  selling_price_etb: string;
  supplier_name: string;
  purchase_date: string;
  customer_name: string;
  customer_phone: string;
  trip_id: string;
  status: OrderNoteStatus;
  is_pinned: boolean;
}

interface CompleteFormState {
  title: string;
  quantity: string;
  category: string;
  weight_kg: string;
  buy_price: string;
  buy_currency: Currency;
  exchange_rate: string;
  supplier_name: string;
  purchase_date: string;
  selling_price_etb: string;
  trip_id: string;
  payment_method: string;
  account_type: string;
  account_id: string;
  add_to_inventory: boolean;
  customer_name: string;
  customer_phone: string;
  content: string;
  status: 'purchased' | 'completed';
}

const emptyNoteForm = (noteType: OrderNoteType = 'order'): NoteFormState => ({
  note_type: noteType,
  title: '',
  content: '',
  quantity: '1',
  buy_price: '',
  buy_currency: 'AED',
  selling_price_etb: '',
  supplier_name: '',
  purchase_date: '',
  customer_name: '',
  customer_phone: '',
  trip_id: '',
  status: 'open',
  is_pinned: false,
});

const STATUS_META: Record<OrderNoteStatus, { label: string; cls: string }> = {
  open: { label: 'Ordered', cls: 'bg-amber-500/15 text-dash-warning' },
  purchased: { label: 'Bought in Dubai', cls: 'bg-[#6C72FF]/15 text-dash-primaryText' },
  completed: { label: 'Completed', cls: 'bg-[#05C168]/15 text-dash-success' },
};

export const NotesPage: React.FC = () => {
  const { t, ts } = useLanguage();
  const { activePortal } = usePortal();
  const navigate = useNavigate();

  const [notes, setNotes] = useState<OrderNote[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [rates, setRates] = useState<ExchangeRate[]>([]);
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'' | OrderNoteStatus | 'note'>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);
  const [savingModal, setSavingModal] = useState(false);
  const [busyId, setBusyId] = useState('');

  const [quickForm, setQuickForm] = useState<NoteFormState>(() => emptyNoteForm('order'));
  const [editingNote, setEditingNote] = useState<OrderNote | null>(null);
  const [editForm, setEditForm] = useState<NoteFormState>(() => emptyNoteForm('order'));
  const [completingNote, setCompletingNote] = useState<OrderNote | null>(null);
  const [completeForm, setCompleteForm] = useState<CompleteFormState>({
    title: '',
    quantity: '1',
    category: 'General',
    weight_kg: '1',
    buy_price: '',
    buy_currency: 'AED',
    exchange_rate: '',
    supplier_name: '',
    purchase_date: new Date().toISOString().slice(0, 10),
    selling_price_etb: '',
    trip_id: '',
    payment_method: 'Cash',
    account_type: '',
    account_id: '',
    add_to_inventory: true,
    customer_name: '',
    customer_phone: '',
    content: '',
    status: 'completed',
  });
  const [deleteTarget, setDeleteTarget] = useState<OrderNote | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      if (filterMode === 'note') {
        qs.set('note_type', 'note');
      } else if (filterMode) {
        qs.set('status', filterMode);
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const [nRes, tRes, bRes, cRes, rRes] = await Promise.all([
        apiRequest<{ notes: OrderNote[] }>(`/notes${suffix}`),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
        apiRequest<{ exchange_rates: ExchangeRate[] }>('/exchange-rates'),
      ]);
      setNotes(nRes.notes || []);
      setTrips(tRes.trips || []);
      setBanks(bRes.bank_accounts || []);
      setCashes(cRes.cash_accounts || []);
      setRates(rRes.exchange_rates || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load order notes'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadData();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [query, filterMode]);

  const availableTrips =
    activePortal === 'package_sender'
      ? trips.filter((tr) => tr.trip.status !== 'Completed')
      : trips;

  const getRateForCurrency = (cur: Currency, tripId: string): string => {
    if (cur === 'ETB') return '1';
    const active = resolveActiveRates(rates, tripId);
    return formatRateInput(cur === 'USD' ? active.usdToEtb : active.aedToEtb);
  };

  const serializePayload = (f: NoteFormState) => ({
    note_type: f.note_type,
    title: f.title,
    content: f.content,
    quantity: f.note_type === 'note' ? 1 : Math.max(1, Number(f.quantity) || 1),
    buy_price: f.buy_price || '0',
    buy_currency: f.buy_currency,
    selling_price_etb: f.selling_price_etb || '0',
    supplier_name: f.supplier_name,
    purchase_date: f.purchase_date,
    customer_name: f.note_type === 'note' ? '' : f.customer_name,
    customer_phone: f.note_type === 'note' ? '' : f.customer_phone,
    trip_id: f.note_type === 'note' ? '' : f.trip_id,
    status: f.status,
    is_pinned: f.is_pinned,
  });

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickForm.title.trim() && !quickForm.content.trim()) {
      setError(
        quickForm.note_type === 'note'
          ? t('Please write a note or title.')
          : t('Please enter the product to buy or order details.')
      );
      return;
    }
    setSavingQuick(true);
    setError('');
    try {
      const activeMode = quickForm.note_type;
      const res = await apiRequest<{ note: OrderNote }>('/notes', {
        method: 'POST',
        body: JSON.stringify(serializePayload(quickForm)),
      });
      setQuickForm(emptyNoteForm(activeMode));
      setNotes((prev) => [res.note, ...prev]);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to save note'));
    } finally {
      setSavingQuick(false);
    }
  };

  const openCompleteModal = (note: OrderNote) => {
    setModalError('');
    const cur: Currency = note.buy_currency || 'AED';
    const tripPool = availableTrips.length > 0 ? availableTrips : trips;
    const tripId = note.trip_id || pickDefaultTripId(tripPool);
    const pref = findPreferredAccount(cur, 'Cash', cashes, banks);
    setCompletingNote(note);
    setCompleteForm({
      title: note.title || '',
      quantity: String(note.quantity || 1),
      category: 'General',
      weight_kg: '1',
      buy_price: Number(note.buy_price) > 0 ? note.buy_price : '',
      buy_currency: cur,
      exchange_rate: getRateForCurrency(cur, tripId),
      supplier_name: note.supplier_name || '',
      purchase_date: note.purchase_date || new Date().toISOString().slice(0, 10),
      selling_price_etb: Number(note.selling_price_etb) > 0 ? note.selling_price_etb : '',
      trip_id: tripId,
      payment_method: pref.payment_method,
      account_type: pref.account_type,
      account_id: pref.account_id,
      add_to_inventory: Boolean(tripId),
      customer_name: note.customer_name || '',
      customer_phone: note.customer_phone || '',
      content: note.content || '',
      status: note.status === 'purchased' ? 'completed' : 'completed',
    });
  };

  const handleCompleteCurrencyChange = (cur: Currency) => {
    const pref = findPreferredAccount(cur, 'Cash', cashes, banks);
    setCompleteForm((prev) => ({
      ...prev,
      buy_currency: cur,
      exchange_rate: getRateForCurrency(cur, prev.trip_id),
      account_type: pref.account_type,
      account_id: pref.account_id,
      payment_method: pref.payment_method,
    }));
  };

  const handleCompleteNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingNote) return;

    const unitBuy = Number(completeForm.buy_price);
    if (!completeForm.title.trim()) {
      setModalError(t('Please enter the product name.'));
      return;
    }
    if (!Number.isFinite(unitBuy) || unitBuy <= 0) {
      setModalError(t('Please enter how much you bought the product for.'));
      return;
    }
    if (completeForm.add_to_inventory && !completeForm.trip_id) {
      setModalError(t('Please select a trip to record this purchase in Inventory, or uncheck inventory sync.'));
      return;
    }

    const qty = Math.max(1, Number(completeForm.quantity) || 1);
    setSavingModal(true);
    setModalError('');
    try {
      if (completeForm.add_to_inventory && completeForm.trip_id) {
        const noteParts = [
          completeForm.customer_name ? `Order for ${completeForm.customer_name}` : '',
          completeForm.customer_phone,
          completeForm.content,
        ]
          .filter(Boolean)
          .join(' · ');

        await apiRequest('/purchases', {
          method: 'POST',
          body: JSON.stringify({
            trip_id: completeForm.trip_id,
            supplier_name: completeForm.supplier_name.trim() || 'Dubai Supplier',
            purchase_date: completeForm.purchase_date || new Date().toISOString().slice(0, 10),
            currency: completeForm.buy_currency,
            exchange_rate: completeForm.exchange_rate || getRateForCurrency(completeForm.buy_currency, completeForm.trip_id),
            payment_method: completeForm.payment_method || 'Cash',
            account_type: completeForm.account_type,
            account_id: completeForm.account_id,
            notes: noteParts,
            items: [
              {
                product_name: completeForm.title.trim(),
                category: completeForm.category.trim() || 'General',
                quantity: qty,
                weight_kg: completeForm.weight_kg || '1',
                unit_price_original: completeForm.buy_price,
                selling_price_etb: completeForm.selling_price_etb || '0',
              },
            ],
          }),
        });
      }

      const res = await apiRequest<{ note: OrderNote }>(`/notes/${completingNote.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          note_type: 'order',
          title: completeForm.title.trim(),
          content: completeForm.content,
          quantity: qty,
          buy_price: completeForm.buy_price,
          buy_currency: completeForm.buy_currency,
          selling_price_etb: completeForm.selling_price_etb || '0',
          supplier_name: completeForm.supplier_name,
          purchase_date: completeForm.purchase_date,
          customer_name: completeForm.customer_name,
          customer_phone: completeForm.customer_phone,
          trip_id: completeForm.trip_id,
          status: completeForm.status,
          is_pinned: completingNote.is_pinned,
        }),
      });
      setNotes((prev) => prev.map((n) => (n.id === completingNote.id ? res.note : n)));
      setCompletingNote(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to complete order note'));
    } finally {
      setSavingModal(false);
    }
  };

  const openEditModal = (note: OrderNote) => {
    setModalError('');
    setEditingNote(note);
    setEditForm({
      note_type: note.note_type === 'note' ? 'note' : 'order',
      title: note.title,
      content: note.content,
      quantity: String(note.quantity || 1),
      buy_price: Number(note.buy_price) > 0 ? note.buy_price : '',
      buy_currency: note.buy_currency || 'AED',
      selling_price_etb: Number(note.selling_price_etb) > 0 ? note.selling_price_etb : '',
      supplier_name: note.supplier_name || '',
      purchase_date: note.purchase_date || '',
      customer_name: note.customer_name || '',
      customer_phone: note.customer_phone || '',
      trip_id: note.trip_id || '',
      status: note.status,
      is_pinned: note.is_pinned,
    });
  };

  const handleUpdateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNote) return;
    setSavingModal(true);
    setModalError('');
    try {
      const res = await apiRequest<{ note: OrderNote }>(`/notes/${editingNote.id}`, {
        method: 'PATCH',
        body: JSON.stringify(serializePayload(editForm)),
      });
      setNotes((prev) => prev.map((n) => (n.id === editingNote.id ? res.note : n)));
      setEditingNote(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update note'));
    } finally {
      setSavingModal(false);
    }
  };

  const handleQuickToggle = async (
    note: OrderNote,
    patch: { status?: OrderNoteStatus; is_pinned?: boolean }
  ) => {
    setBusyId(note.id);
    setError('');
    try {
      const res = await apiRequest<{ note: OrderNote }>(`/notes/${note.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          note_type: note.note_type || 'order',
          title: note.title,
          content: note.content,
          quantity: note.quantity || 1,
          buy_price: note.buy_price || '0',
          buy_currency: note.buy_currency || 'AED',
          selling_price_etb: note.selling_price_etb || '0',
          supplier_name: note.supplier_name || '',
          purchase_date: note.purchase_date || '',
          customer_name: note.customer_name,
          customer_phone: note.customer_phone,
          trip_id: note.trip_id || '',
          status: patch.status ?? note.status,
          is_pinned: patch.is_pinned ?? note.is_pinned,
        }),
      });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update note'));
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteNote = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setBusyId(id);
    setError('');
    try {
      await apiRequest(`/notes/${id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to delete note'));
    } finally {
      setBusyId('');
    }
  };

  const handleSellInEthiopia = (note: OrderNote) => {
    navigate('/sales?new=1', { state: { orderNote: note } });
  };

  const openCount = notes.filter((n) => n.note_type !== 'note' && n.status === 'open').length;
  const purchasedCount = notes.filter((n) => n.note_type !== 'note' && n.status === 'purchased').length;
  const notesCount = notes.filter((n) => n.note_type === 'note').length;
  const completedCount = notes.filter((n) => n.status === 'completed').length;

  const completeQty = Math.max(1, Number(completeForm.quantity) || 1);
  const completeUnitBuy = Number(completeForm.buy_price) || 0;
  const completeRate =
    completeForm.buy_currency === 'ETB' ? 1 : Number(completeForm.exchange_rate) || 0;
  const completeTotalOrig = completeUnitBuy * completeQty;
  const completeTotalETB = completeTotalOrig * completeRate;
  const completeUnitBuyETB = completeUnitBuy * completeRate;
  const completeSellUnit = Number(completeForm.selling_price_etb) || 0;
  const completeEstProfitETB =
    completeSellUnit > 0 && completeUnitBuyETB > 0
      ? (completeSellUnit - completeUnitBuyETB) * completeQty
      : null;

  const completeAccountOptions = [
    ...cashes
      .filter((c) => c.currency === completeForm.buy_currency)
      .map((c) => ({
        key: `cash:${c.id}`,
        type: 'cash',
        id: c.id,
        label: `${c.name} (${c.current_balance} ${c.currency})`,
        method: 'Cash',
      })),
    ...banks
      .filter((b) => b.currency === completeForm.buy_currency)
      .map((b) => ({
        key: `bank:${b.id}`,
        type: 'bank',
        id: b.id,
        label: `${b.bank_name} — ${b.account_number} (${b.current_balance} ${b.currency})`,
        method: 'Bank Transfer',
      })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-gradient-to-r from-amber-500/15 to-orange-500/15 px-3 py-1 text-xs font-semibold text-amber-400">
            <StickyNote className="h-3.5 w-3.5" /> {t('Shopping List & Order Notes')}
          </span>
          <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Order Notes')}
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Write down products customers order when you do not know the price yet. When completing a note, enter how much you bought it for and resale details.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 font-semibold text-dash-text">
            {t('To Buy')}: <span className="text-amber-400">{openCount}</span>
          </span>
          <span className="rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 font-semibold text-dash-text">
            {t('Bought in Dubai')}: <span className="text-sky-400">{purchasedCount}</span>
          </span>
          <span className="rounded-full border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-1.5 font-semibold text-dash-text">
            {t('Notes Only')}: <span className="text-fuchsia-400">{notesCount}</span>
          </span>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 font-semibold text-dash-text">
            {t('Completed')}: <span className="text-emerald-400">{completedCount}</span>
          </span>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {/* Quick Composer — Choose between Product Order or Note Only */}
      <Card className="border-t-2 border-t-[#6C72FF] bg-gradient-to-br from-[#3A36DB]/8 via-dash-surface to-amber-500/6 p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-dash-border bg-dash-input p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setQuickForm((prev) => ({ ...prev, note_type: 'order' }))}
                  className={`rounded-full px-3 py-1 transition ${
                    quickForm.note_type === 'order'
                      ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                      : 'text-dash-muted hover:text-dash-text'
                  }`}
                >
                  {t('Product Order')}
                </button>
                <button
                  type="button"
                  onClick={() => setQuickForm((prev) => ({ ...prev, note_type: 'note' }))}
                  className={`rounded-full px-3 py-1 transition ${
                    quickForm.note_type === 'note'
                      ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                      : 'text-dash-muted hover:text-dash-text'
                  }`}
                >
                  {t('Note Only')}
                </button>
              </div>
              <h2 className="text-[16px] font-semibold text-dash-text">
                {quickForm.note_type === 'note'
                  ? t('Quick Note')
                  : t('New Order Note (What to Buy)')}
              </h2>
            </div>
            <p className="mt-1 text-xs text-dash-muted">
              {quickForm.note_type === 'note'
                ? t('Write any plain note or reminder — no customer, quantity, trip, or price fields needed.')
                : t('No price needed now — you will be asked how much you bought it for when you complete the note.')}
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-dash-muted">
            <input
              type="checkbox"
              checked={quickForm.is_pinned}
              onChange={(e) => setQuickForm((prev) => ({ ...prev, is_pinned: e.target.checked }))}
              className="rounded border-dash-border"
            />
            <Pin className="h-3.5 w-3.5 text-dash-primaryText" />
            {t('Pin to top')}
          </label>
        </div>

        <form onSubmit={handleQuickCreate} className="space-y-3">
          {quickForm.note_type === 'note' ? (
            <>
              <input
                value={quickForm.title}
                onChange={(e) => setQuickForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder={t('Title (optional)')}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
              />
              <textarea
                rows={3}
                value={quickForm.content}
                onChange={(e) => setQuickForm((prev) => ({ ...prev, content: e.target.value }))}
                placeholder={t('Write your note...')}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
              />
            </>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <input
                  value={quickForm.title}
                  onChange={(e) => setQuickForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder={t('Product to buy (e.g. iPhone 16 Pro, Perfume)')}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-2"
                />
                <input
                  type="number"
                  min="1"
                  value={quickForm.quantity}
                  onChange={(e) => setQuickForm((prev) => ({ ...prev, quantity: e.target.value }))}
                  placeholder={t('Qty')}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
                />
                <input
                  value={quickForm.customer_name}
                  onChange={(e) => setQuickForm((prev) => ({ ...prev, customer_name: e.target.value }))}
                  placeholder={t('Buyer / Customer name')}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
                />
                <input
                  value={quickForm.customer_phone}
                  onChange={(e) => setQuickForm((prev) => ({ ...prev, customer_phone: e.target.value }))}
                  placeholder={t('Customer phone')}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
                />
                <select
                  aria-label={t('Related Trip (optional)')}
                  value={quickForm.trip_id}
                  onChange={(e) => setQuickForm((prev) => ({ ...prev, trip_id: e.target.value }))}
                  className="rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
                >
                  <option value="">{t('Trip (optional)')}</option>
                  {availableTrips.map((tr) => (
                    <option key={tr.trip.id} value={tr.trip.id}>
                      {tr.trip.trip_code} — {tr.trip.name} ({ts(tr.trip.status)})
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                value={quickForm.content}
                onChange={(e) => setQuickForm((prev) => ({ ...prev, content: e.target.value }))}
                placeholder={t('Product specs, color, size, storage, delivery instructions, or customer requests...')}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2.5 text-sm"
              />
            </>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={savingQuick} className="min-h-[44px] w-full sm:w-auto">
              <Plus className="h-4 w-4" />
              {savingQuick
                ? t('Saving...')
                : quickForm.note_type === 'note'
                  ? t('Save Note')
                  : t('Save Order Note')}
            </Button>
          </div>
        </form>
      </Card>

      {/* Search & Status Filters */}
      <Card className="p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Search notes by product, buyer, shop, phone, or details...')}
              className="w-full rounded-xl border border-dash-border bg-dash-input py-2 pl-10 pr-3 text-sm text-dash-text"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-full border border-dash-border bg-dash-input p-1 text-xs font-semibold">
            {(
              [
                { key: '', label: t('All') },
                { key: 'open', label: t('To Buy') },
                { key: 'purchased', label: t('Bought in Dubai') },
                { key: 'note', label: t('Notes Only') },
                { key: 'completed', label: t('Completed') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key || 'all'}
                type="button"
                onClick={() => setFilterMode(tab.key)}
                className={`rounded-full px-3 py-1.5 transition ${
                  filterMode === tab.key
                    ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                    : 'text-dash-muted hover:text-dash-text'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Notes Grid */}
      {loading && notes.length === 0 ? (
        <LoadingState label={t('Loading order notes...')} />
      ) : notes.length === 0 ? (
        <EmptyState
          title={t('No order notes yet')}
          description={t('Take notes of things customers order so you can buy them in Dubai and record the purchase price when completing each note.')}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {notes.map((note) => {
            const isCompleted = note.status === 'completed';
            const isPlainNote = note.note_type === 'note';
            const meta = isPlainNote
              ? isCompleted
                ? { label: 'Done', cls: 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25' }
                : { label: 'Note', cls: 'bg-fuchsia-500/15 text-fuchsia-400 border border-fuchsia-500/25' }
              : STATUS_META[note.status] || STATUS_META.open;
            const cardAccent = isCompleted
              ? 'border-l-4 border-l-emerald-400'
              : isPlainNote
                ? 'border-l-4 border-l-fuchsia-400'
                : note.status === 'purchased'
                  ? 'border-l-4 border-l-sky-400'
                  : 'border-l-4 border-l-amber-400';
            const hasBuy = Number(note.buy_price) > 0;
            const hasSell = Number(note.selling_price_etb) > 0;
            return (
              <Card
                key={note.id}
                className={`flex flex-col justify-between p-5 ${cardAccent} ${
                  note.is_pinned ? 'border-[#6C72FF]/50 bg-gradient-to-br from-indigo-500/8 via-dash-surface to-dash-surfaceAlt' : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {note.is_pinned && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#3A36DB]/15 px-2 py-0.5 text-[11px] font-semibold text-dash-primaryText">
                            <Pin className="h-3 w-3" /> {t('Pinned')}
                          </span>
                        )}
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
                          {t(meta.label)}
                        </span>
                        {!isPlainNote && (
                          <span className="rounded-full border border-dash-border bg-dash-input px-2 py-0.5 text-[11px] font-semibold text-dash-text">
                            {t('Qty')}: {note.quantity || 1}
                          </span>
                        )}
                        {note.trip_code && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-dash-border bg-dash-input px-2 py-0.5 text-[11px] font-medium text-dash-muted">
                            <Plane className="h-3 w-3 text-dash-primaryText" />
                            {note.trip_code}
                            {note.trip_name ? ` — ${note.trip_name}` : ''}
                          </span>
                        )}
                      </div>
                      <h3
                        className={`mt-1.5 text-base font-bold ${
                          isCompleted ? 'text-dash-muted line-through' : 'text-dash-text'
                        }`}
                      >
                        {note.title}
                      </h3>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={busyId === note.id}
                        onClick={() => handleQuickToggle(note, { is_pinned: !note.is_pinned })}
                        title={note.is_pinned ? t('Unpin note') : t('Pin note')}
                        className={`rounded-lg p-1.5 transition ${
                          note.is_pinned
                            ? 'bg-[#3A36DB]/15 text-dash-primaryText'
                            : 'text-dash-muted hover:bg-dash-surfaceAlt hover:text-dash-text'
                        }`}
                      >
                        {note.is_pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === note.id}
                        onClick={() =>
                          isCompleted
                            ? handleQuickToggle(note, { status: 'open' })
                            : isPlainNote
                              ? handleQuickToggle(note, { status: 'completed' })
                              : openCompleteModal(note)
                        }
                        title={
                          isCompleted
                            ? t('Reopen note')
                            : isPlainNote
                              ? t('Mark note done')
                              : t('Complete note & enter buy details')
                        }
                        className={`rounded-lg p-1.5 transition ${
                          isCompleted
                            ? 'bg-[#05C168]/15 text-dash-success'
                            : 'text-dash-muted hover:bg-[#05C168]/15 hover:text-dash-success'
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {(hasBuy || hasSell || note.supplier_name || note.purchase_date) && (
                    <div className="space-y-1.5 rounded-xl border border-dash-border/70 bg-dash-input p-2.5 text-xs">
                      {(hasBuy || hasSell) && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <span className="text-dash-muted">{t('Bought For')}: </span>
                            <strong className="tabular-nums text-dash-text">
                              {hasBuy
                                ? `${formatMoney(note.buy_price, note.buy_currency || 'AED')} / unit`
                                : '—'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-dash-muted">{t('Ethiopia Sell')}: </span>
                            <strong className="tabular-nums text-dash-success">
                              {hasSell ? `${formatMoney(note.selling_price_etb, 'ETB')} / unit` : '—'}
                            </strong>
                          </div>
                        </div>
                      )}
                      {(note.supplier_name || note.purchase_date) && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-dash-muted">
                          {note.supplier_name && (
                            <span className="inline-flex items-center gap-1">
                              <Store className="h-3 w-3 text-dash-primaryText" />
                              {note.supplier_name}
                            </span>
                          )}
                          {note.purchase_date && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3 text-dash-primaryText" />
                              {note.purchase_date}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {(note.customer_name || note.customer_phone) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-dash-muted">
                      {note.customer_name && (
                        <span className="inline-flex items-center gap-1 text-dash-text">
                          <User className="h-3.5 w-3.5 text-dash-primaryText" />
                          {note.customer_name}
                        </span>
                      )}
                      {note.customer_phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-dash-success" />
                          {note.customer_phone}
                        </span>
                      )}
                    </div>
                  )}

                  {note.content && (
                    <p className="whitespace-pre-wrap rounded-xl border border-dash-border/70 bg-dash-input p-3 text-sm text-dash-text">
                      {note.content}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-dash-divider pt-3">
                  <span className="text-[11px] tabular-nums text-dash-muted">
                    {t('Updated')} {formatDate(note.updated_at)}
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isCompleted && !isPlainNote && (
                      <Button
                        size="sm"
                        variant={note.status === 'open' ? 'primary' : 'secondary'}
                        onClick={() => openCompleteModal(note)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t('Complete Note')}
                      </Button>
                    )}
                    {!isCompleted && isPlainNote && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyId === note.id}
                        onClick={() => handleQuickToggle(note, { status: 'completed' })}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t('Mark Done')}
                      </Button>
                    )}
                    {!isPlainNote && note.status === 'purchased' && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleSellInEthiopia(note)}
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        {t('Sell in Ethiopia')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openEditModal(note)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-dash-danger hover:bg-dash-danger/15"
                      onClick={() => setDeleteTarget(note)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Complete Order Note Modal — asks how much you bought it for & purchase details */}
      <Modal
        open={Boolean(completingNote)}
        onClose={() => setCompletingNote(null)}
        title={t('Complete Order Note — Purchase Details')}
        maxWidth="max-w-2xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCompleteNote} className="space-y-4">
          <p className="text-xs text-dash-muted">
            {t('Enter how much you bought this product for, supplier & purchase details, and your selling price in Ethiopia.')}
          </p>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Product Bought *')}
              </label>
              <input
                required
                value={completeForm.title}
                onChange={(e) => setCompleteForm((prev) => ({ ...prev, title: e.target.value }))}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Quantity Bought *')}
              </label>
              <input
                type="number"
                min="1"
                required
                value={completeForm.quantity}
                onChange={(e) => setCompleteForm((prev) => ({ ...prev, quantity: e.target.value }))}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('How much did you buy it for? (per unit) *')}
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  autoFocus
                  placeholder="0.00"
                  value={completeForm.buy_price}
                  onChange={(e) =>
                    setCompleteForm((prev) => ({ ...prev, buy_price: e.target.value }))
                  }
                  className="min-w-0 flex-1 rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
                <select
                  aria-label={t('Buy currency')}
                  value={completeForm.buy_currency}
                  onChange={(e) => handleCompleteCurrencyChange(e.target.value as Currency)}
                  className="rounded-xl border border-dash-border bg-dash-input px-2.5 py-2 text-sm"
                >
                  <option value="AED">AED</option>
                  <option value="USD">USD</option>
                  <option value="ETB">ETB</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Ethiopia Selling Price per unit (ETB)')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder={t('Target or sold price in ETB')}
                value={completeForm.selling_price_etb}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, selling_price_etb: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Shop / Supplier in Dubai')}
              </label>
              <input
                placeholder={t('e.g. Deira Market, Naif')}
                value={completeForm.supplier_name}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, supplier_name: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Purchase Date')}
              </label>
              <input
                type="date"
                value={completeForm.purchase_date}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, purchase_date: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            {completeForm.buy_currency !== 'ETB' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">
                  {t(`Exchange Rate (1 ${completeForm.buy_currency} = ? ETB)`)}
                </label>
                <input
                  type="number"
                  step="0.0001"
                  value={completeForm.exchange_rate}
                  onChange={(e) =>
                    setCompleteForm((prev) => ({ ...prev, exchange_rate: e.target.value }))
                  }
                  className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">
                  {t('Category')}
                </label>
                <input
                  value={completeForm.category}
                  onChange={(e) =>
                    setCompleteForm((prev) => ({ ...prev, category: e.target.value }))
                  }
                  className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
              </div>
            )}
          </div>

          {completeTotalOrig > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dash-border bg-dash-input px-4 py-2.5 text-xs">
              <div>
                <span className="text-dash-muted">{t('Total Buy Cost')}: </span>
                <strong className="text-sm text-dash-text">
                  {formatMoney(completeTotalOrig.toFixed(2), completeForm.buy_currency)}
                </strong>
                {completeForm.buy_currency !== 'ETB' && completeTotalETB > 0 && (
                  <span className="ml-1.5 text-dash-muted">
                    ({formatMoney(completeTotalETB.toFixed(2), 'ETB')})
                  </span>
                )}
              </div>
              {completeEstProfitETB !== null && (
                <div>
                  <span className="text-dash-muted">{t('Estimated Profit')}: </span>
                  <strong
                    className={`text-sm ${
                      completeEstProfitETB >= 0 ? 'text-dash-success' : 'text-dash-danger'
                    }`}
                  >
                    {formatMoney(completeEstProfitETB.toFixed(2), 'ETB')}
                  </strong>
                </div>
              )}
            </div>
          )}

          {/* Inventory Purchase Integration */}
          <div className="space-y-3 rounded-xl border border-dash-border bg-dash-input p-3.5">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-dash-text">
              <input
                type="checkbox"
                checked={completeForm.add_to_inventory}
                disabled={trips.length === 0}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, add_to_inventory: e.target.checked }))
                }
                className="rounded border-dash-border"
              />
              {t('Also record this purchase into Inventory & Purchases')}
            </label>
            {trips.length === 0 && (
              <p className="text-[11px] text-dash-muted">
                {t('Create a trip first if you want this purchase added to Inventory automatically.')}
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">
                  {t('Related Trip')}
                </label>
                <select
                  value={completeForm.trip_id}
                  onChange={(e) => {
                    const nextTrip = e.target.value;
                    setCompleteForm((prev) => ({
                      ...prev,
                      trip_id: nextTrip,
                      exchange_rate: getRateForCurrency(prev.buy_currency, nextTrip),
                    }));
                  }}
                  className="w-full rounded-xl border border-dash-border bg-dash-surface px-3 py-2 text-sm"
                >
                  <option value="">{t('None')}</option>
                  {availableTrips.map((tr) => (
                    <option key={tr.trip.id} value={tr.trip.id}>
                      {tr.trip.trip_code} — {tr.trip.name} ({ts(tr.trip.status)})
                    </option>
                  ))}
                </select>
              </div>

              {completeForm.add_to_inventory && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-dash-muted">
                    {t('Paid From Account')}
                  </label>
                  <select
                    value={
                      completeForm.account_type && completeForm.account_id
                        ? `${completeForm.account_type}:${completeForm.account_id}`
                        : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        setCompleteForm((prev) => ({
                          ...prev,
                          account_type: '',
                          account_id: '',
                          payment_method: 'Cash',
                        }));
                        return;
                      }
                      const opt = completeAccountOptions.find((o) => o.key === val);
                      setCompleteForm((prev) => ({
                        ...prev,
                        account_type: opt?.type || '',
                        account_id: opt?.id || '',
                        payment_method: opt?.method || 'Cash',
                      }));
                    }}
                    className="w-full rounded-xl border border-dash-border bg-dash-surface px-3 py-2 text-sm"
                  >
                    <option value="">{t('Record only (do not deduct wallet)')}</option>
                    {completeAccountOptions.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {completeForm.add_to_inventory && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-dash-muted">
                    {t('Category')}
                  </label>
                  <input
                    value={completeForm.category}
                    onChange={(e) =>
                      setCompleteForm((prev) => ({ ...prev, category: e.target.value }))
                    }
                    className="w-full rounded-xl border border-dash-border bg-dash-surface px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-dash-muted">
                    {t('Weight (kg)')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={completeForm.weight_kg}
                    onChange={(e) =>
                      setCompleteForm((prev) => ({ ...prev, weight_kg: e.target.value }))
                    }
                    className="w-full rounded-xl border border-dash-border bg-dash-surface px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Buyer / Customer Name')}
              </label>
              <input
                value={completeForm.customer_name}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, customer_name: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Customer Phone')}
              </label>
              <input
                value={completeForm.customer_phone}
                onChange={(e) =>
                  setCompleteForm((prev) => ({ ...prev, customer_phone: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-dash-muted">
              {t('Order & Purchase Notes')}
            </label>
            <textarea
              rows={2}
              value={completeForm.content}
              onChange={(e) => setCompleteForm((prev) => ({ ...prev, content: e.target.value }))}
              placeholder={t('Receipt details, warranty, delivery location, extra costs...')}
              className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-dash-muted">
              {t('Save Note Stage As')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCompleteForm((prev) => ({ ...prev, status: 'purchased' }))}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  completeForm.status === 'purchased'
                    ? 'border-[#6C72FF] bg-[#3A36DB]/15 text-dash-primaryText'
                    : 'border-dash-border bg-dash-input text-dash-muted hover:text-dash-text'
                }`}
              >
                {t('Bought in Dubai (Still to Sell)')}
              </button>
              <button
                type="button"
                onClick={() => setCompleteForm((prev) => ({ ...prev, status: 'completed' }))}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  completeForm.status === 'completed'
                    ? 'border-[#05C168] bg-[#05C168]/15 text-dash-success'
                    : 'border-dash-border bg-dash-input text-dash-muted hover:text-dash-text'
                }`}
              >
                {t('Completed (Done)')}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              disabled={savingModal}
              onClick={async () => {
                if (!completingNote) return;
                const target = completingNote;
                setCompletingNote(null);
                await handleQuickToggle(target, { status: 'completed' });
              }}
            >
              {t('Mark done without prices (Note Only)')}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setCompletingNote(null)}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={savingModal}>
                <CheckCircle2 className="h-4 w-4" />
                {savingModal ? t('Saving...') : t('Complete & Save Details')}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit Note Modal */}
      <Modal
        open={Boolean(editingNote)}
        onClose={() => setEditingNote(null)}
        title={t('Edit Order Note')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleUpdateNote} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Note Type')}</label>
            <div className="inline-flex rounded-full border border-dash-border bg-dash-input p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setEditForm((prev) => ({ ...prev, note_type: 'order' }))}
                className={`rounded-full px-3 py-1 transition ${
                  editForm.note_type === 'order'
                    ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                    : 'text-dash-muted hover:text-dash-text'
                }`}
              >
                {t('Product Order')}
              </button>
              <button
                type="button"
                onClick={() => setEditForm((prev) => ({ ...prev, note_type: 'note' }))}
                className={`rounded-full px-3 py-1 transition ${
                  editForm.note_type === 'note'
                    ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                    : 'text-dash-muted hover:text-dash-text'
                }`}
              >
                {t('Note Only')}
              </button>
            </div>
          </div>

          {editForm.note_type === 'note' ? (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Title (optional)')}</label>
                <input
                  value={editForm.title}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder={t('Note title')}
                  className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Note')}</label>
                <textarea
                  rows={4}
                  value={editForm.content}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, content: e.target.value }))}
                  className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
              </div>
            </>
          ) : (
            <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Product Ordered')}</label>
              <input
                value={editForm.title}
                onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder={t('Product name')}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Quantity')}</label>
              <input
                type="number"
                min="1"
                value={editForm.quantity}
                onChange={(e) => setEditForm((prev) => ({ ...prev, quantity: e.target.value }))}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Dubai Buy Price (optional)')}
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editForm.buy_price}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, buy_price: e.target.value }))}
                  className="min-w-0 flex-1 rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                />
                <select
                  value={editForm.buy_currency}
                  onChange={(e) =>
                    setEditForm((prev) => ({ ...prev, buy_currency: e.target.value as Currency }))
                  }
                  className="rounded-xl border border-dash-border bg-dash-input px-2.5 py-2 text-sm"
                >
                  <option value="AED">AED</option>
                  <option value="USD">USD</option>
                  <option value="ETB">ETB</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Ethiopia Sell Price (ETB)')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={editForm.selling_price_etb}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, selling_price_etb: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Shop / Supplier')}
              </label>
              <input
                value={editForm.supplier_name}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, supplier_name: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Purchase Date')}
              </label>
              <input
                type="date"
                value={editForm.purchase_date}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, purchase_date: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Buyer / Customer Name')}
              </label>
              <input
                value={editForm.customer_name}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, customer_name: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Customer Phone')}
              </label>
              <input
                value={editForm.customer_phone}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, customer_phone: e.target.value }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Related Trip')}
              </label>
              <select
                value={editForm.trip_id}
                onChange={(e) => setEditForm((prev) => ({ ...prev, trip_id: e.target.value }))}
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              >
                <option value="">{t('None')}</option>
                {trips.map((tr) => (
                  <option key={tr.trip.id} value={tr.trip.id}>
                    {tr.trip.trip_code} — {tr.trip.name} ({ts(tr.trip.status)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Order Stage')}
              </label>
              <select
                value={editForm.status}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    status: e.target.value as OrderNoteStatus,
                  }))
                }
                className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
              >
                <option value="open">{t('To Buy')}</option>
                <option value="purchased">{t('Bought in Dubai')}</option>
                <option value="completed">{t('Completed')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-dash-muted">
              {t('Order Details')}
            </label>
            <textarea
              rows={3}
              value={editForm.content}
              onChange={(e) => setEditForm((prev) => ({ ...prev, content: e.target.value }))}
              className="w-full rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
            />
          </div>
          </>
          )}

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-dash-muted">
            <input
              type="checkbox"
              checked={editForm.is_pinned}
              onChange={(e) => setEditForm((prev) => ({ ...prev, is_pinned: e.target.checked }))}
              className="rounded border-dash-border"
            />
            {t('Pin note to top')}
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditingNote(null)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={savingModal}>
              {savingModal ? t('Saving...') : t('Save Changes')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('Delete Order Note')}
        message={t('Delete note "{title}"?', { title: deleteTarget?.title || '' })}
        confirmLabel={t('Delete')}
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={handleDeleteNote}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
