import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Calculator, Layers, Pencil, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { apiRequest, resolveAssetUrl } from '../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
} from '../components/ui/Primitives';
import { ImageUploader } from '../components/forms/ImageUploader';
import { useLanguage } from '../context/LanguageContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  ExchangeRate,
  Expense,
  InventoryItem,
  InventoryStatus,
  OrderNote,
  ProductPurchase,
  TripSummary,
} from '../types';
import { findPreferredAccount, getTripLabel, pickDefaultTripId } from '../utils/accounts';
import { formatRateInput, resolveActiveRates } from '../utils/currency';
import { formatDate, formatMoney } from '../utils/format';

interface PurchaseLineDraft {
  product_name: string;
  category: string;
  quantity: string;
  weight_kg: string;
  unit_price_original: string;
  selling_price_etb: string;
  image_url: string;
}

export const InventoryPage: React.FC = () => {
  const { t, ts, tx } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [purchases, setPurchases] = useState<ProductPurchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [rates, setRates] = useState<ExchangeRate[]>([]);

  const [tripFilter, setTripFilter] = useState(searchParams.get('trip_id') || '');
  const [searchFilter, setSearchFilter] = useState(searchParams.get('q') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [purchaseModal, setPurchaseModal] = useState(false);
  const [allocModal, setAllocModal] = useState(false);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [editForm, setEditForm] = useState({
    product_name: '',
    sku: '',
    category: '',
    trip_id: '',
    quantity_purchased: '1',
    weight_kg: '0',
    purchase_cost_etb: '0',
    selling_price_etb: '0',
    status: 'Available in Ethiopia' as InventoryStatus,
    image_url: '',
  });
  const [editPurchase, setEditPurchase] = useState<ProductPurchase | null>(null);
  const [editPurchaseForm, setEditPurchaseForm] = useState({
    supplier_name: '',
    purchase_date: '',
    receipt_photo_url: '',
    notes: '',
  });
  const [deleteItem, setDeleteItem] = useState<InventoryItem | null>(null);
  const [deletePurchase, setDeletePurchase] = useState<ProductPurchase | null>(null);

  const [purForm, setPurForm] = useState({
    trip_id: '',
    supplier_name: '',
    purchase_date: new Date().toISOString().slice(0, 10),
    currency: '' as Currency | '',
    exchange_rate: '',
    payment_method: 'Cash',
    account_type: '',
    account_id: '',
    receipt_photo_url: '',
    notes: '',
  });
  const [lines, setLines] = useState<PurchaseLineDraft[]>([
    { product_name: '', category: 'Electronics', quantity: '1', weight_kg: '1', unit_price_original: '', selling_price_etb: '', image_url: '' },
  ]);

  const [allocForm, setAllocForm] = useState({
    expense_id: '',
    method: 'by_value' as 'equal' | 'by_value' | 'by_weight' | 'manual',
    inventory_ids: [] as string[],
    amount_etb: '',
    manual_amounts: {} as Record<string, string>,
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (tripFilter) params.set('trip_id', tripFilter);
      if (searchFilter) params.set('q', searchFilter);
      const invQs = params.toString() ? `?${params.toString()}` : '';
      const purQs = tripFilter ? `?trip_id=${encodeURIComponent(tripFilter)}` : '';
      const [invRes, purRes, expRes, tripRes, bankRes, cashRes, rateRes] = await Promise.all([
        apiRequest<{ inventory: InventoryItem[] }>(`/inventory${invQs}`),
        apiRequest<{ purchases: ProductPurchase[] }>(`/purchases${purQs}`),
        apiRequest<{ expenses: Expense[] }>('/expenses'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
        apiRequest<{ exchange_rates: ExchangeRate[] }>('/exchange-rates'),
      ]);
      setInventory(invRes.inventory);
      setPurchases(purRes.purchases);
      setExpenses(
        expRes.expenses.filter(
          (e) =>
            e.expense_type !== 'package_service_expense' &&
            Number(e.amount_etb) - Number(e.allocated_amount_etb) > 0.009
        )
      );
      setTrips(tripRes.trips);
      setBanks(bankRes.bank_accounts);
      setCashes(cashRes.cash_accounts);
      setRates(rateRes.exchange_rates);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load inventory'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [tripFilter, searchFilter]);

  const getDefaultRateForCurrency = (cur: Currency | '', tripId: string): string => {
    if (!cur) return '';
    if (cur === 'ETB') return '1';
    const active = resolveActiveRates(rates, tripId);
    return formatRateInput(cur === 'USD' ? active.usdToEtb : active.aedToEtb);
  };

  const openPurchaseModal = (overrideTripId?: string, orderNote?: OrderNote | null) => {
    setModalError('');
    const tripId = orderNote?.trip_id || overrideTripId || pickDefaultTripId(trips);
    const cur = orderNote?.buy_currency || '';
    const pref = cur ? findPreferredAccount(cur, 'Cash', cashes, banks) : null;
    setPurForm({
      trip_id: tripId,
      supplier_name: '',
      purchase_date: new Date().toISOString().slice(0, 10),
      currency: cur,
      exchange_rate: cur ? getDefaultRateForCurrency(cur, tripId) : '',
      payment_method: pref ? (pref.account_type === 'bank' ? 'Bank Transfer' : 'Cash') : 'Cash',
      account_type: pref?.account_type || '',
      account_id: pref?.account_id || '',
      receipt_photo_url: '',
      notes: orderNote
        ? [
            orderNote.customer_name ? `Order for ${orderNote.customer_name}` : '',
            orderNote.customer_phone,
            orderNote.content,
          ]
            .filter(Boolean)
            .join(' · ')
        : '',
    });
    if (orderNote) {
      setLines([
        {
          product_name: orderNote.title || '',
          category: 'Electronics',
          quantity: String(orderNote.quantity || 1),
          weight_kg: '1',
          unit_price_original: Number(orderNote.buy_price) > 0 ? orderNote.buy_price : '',
          selling_price_etb: Number(orderNote.selling_price_etb) > 0 ? orderNote.selling_price_etb : '',
          image_url: '',
        },
      ]);
    }
    setPurchaseModal(true);
  };

  const handlePurchaseCurrencySelect = (cur: Currency) => {
    const pref = findPreferredAccount(cur, 'Cash', cashes, banks);
    setPurForm((prev) => ({
      ...prev,
      currency: cur,
      exchange_rate: getDefaultRateForCurrency(cur, prev.trip_id),
      account_type: pref.account_type,
      account_id: pref.account_id,
      payment_method: pref.account_type === 'bank' ? 'Bank Transfer' : 'Cash',
    }));
  };

  useEffect(() => {
    if (loading) return;
    const qTrip = searchParams.get('trip_id') || '';
    const allocExpId = searchParams.get('allocate_expense');
    const orderNote = (location.state as { orderNote?: OrderNote } | null)?.orderNote;
    if (searchParams.get('new') === '1') {
      openPurchaseModal(qTrip, orderNote);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    } else if (allocExpId) {
      setModalError('');
      setAllocForm((prev) => ({ ...prev, expense_id: allocExpId }));
      setAllocModal(true);
      searchParams.delete('allocate_expense');
      setSearchParams(searchParams, { replace: true });
    }
  }, [loading, searchParams]);

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purForm.currency) {
      setModalError(t('Please choose a purchase currency (AED, USD, or ETB).'));
      return;
    }
    setSaving(true);
    setModalError('');
    try {
      await apiRequest('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          ...purForm,
          items: lines.map((l) => ({
            ...l,
            quantity: Number(l.quantity),
          })),
        }),
      });
      setPurchaseModal(false);
      setLines([{ product_name: '', category: 'Electronics', quantity: '1', weight_kg: '1', unit_price_original: '', selling_price_etb: '', image_url: '' }]);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to record purchase'));
    } finally {
      setSaving(false);
    }
  };

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await apiRequest('/expense-allocations', {
        method: 'POST',
        body: JSON.stringify(allocForm),
      });
      setAllocModal(false);
      setAllocForm({ expense_id: '', method: 'by_value', inventory_ids: [], amount_etb: '', manual_amounts: {}, notes: '' });
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Expense allocation failed'));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/inventory/${editItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          product_name: editForm.product_name,
          sku: editForm.sku,
          category: editForm.category,
          trip_id: editForm.trip_id,
          quantity_purchased: Number(editForm.quantity_purchased),
          weight_kg: editForm.weight_kg || '0',
          purchase_cost_etb: editForm.purchase_cost_etb,
          selling_price_etb: editForm.selling_price_etb,
          status: editForm.status,
          image_url: editForm.image_url,
        }),
      });
      setEditItem(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update inventory item'));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPurchase) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/purchases/${editPurchase.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editPurchaseForm),
      });
      setEditPurchase(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update purchase receipt'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteInventory = async () => {
    if (!deleteItem) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/inventory/${deleteItem.id}`, { method: 'DELETE' });
      setDeleteItem(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to delete inventory item'));
      setDeleteItem(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePurchase = async () => {
    if (!deletePurchase) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/purchases/${deletePurchase.id}`, { method: 'DELETE' });
      setDeletePurchase(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to delete purchase receipt'));
      setDeletePurchase(null);
    } finally {
      setSaving(false);
    }
  };

  const accountOptions = purForm.currency
    ? [
        ...cashes
          .filter((c) => c.currency === purForm.currency)
          .map((c) => ({ key: `cash:${c.id}`, label: `${c.name} (${c.current_balance} ${c.currency})` })),
        ...(purForm.currency === 'ETB'
          ? banks.map((b) => ({ key: `bank:${b.id}`, label: `${b.account_name} (${b.current_balance} ETB)` }))
          : []),
      ]
    : [];

  const draftPurchaseTotalOrig = lines.reduce(
    (sum, l) => sum + Number(l.quantity || 0) * Number(l.unit_price_original || 0),
    0
  );
  const effectivePurchaseRate =
    purForm.currency === 'ETB'
      ? 1
      : Number(purForm.exchange_rate) > 0
      ? Number(purForm.exchange_rate)
      : purForm.currency
      ? Number(getDefaultRateForCurrency(purForm.currency, purForm.trip_id)) || 0
      : 0;
  const draftPurchaseTotalETB =
    purForm.currency && effectivePurchaseRate > 0
      ? draftPurchaseTotalOrig * effectivePurchaseRate
      : 0;

  const totalInventoryValuation = inventory.reduce((sum, i) => sum + Number(i.total_inventory_value_etb), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Personal Products & Inventory')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Own-capital Dubai purchases, landed cost expense allocation, and Ethiopia resale stock')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setModalError('');
              setAllocForm((prev) => ({
                ...prev,
                expense_id: expenses[0]?.id || '',
              }));
              setAllocModal(true);
            }}
          >
            <Calculator className="h-4 w-4" /> {t('Allocate Landed Costs')}
          </Button>
          <Button onClick={() => openPurchaseModal()}>
            <Plus className="h-4 w-4" /> {t('Record Purchase')}
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          <input
            placeholder={t('Search SKU, product, category...')}
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
          />
          <select
            value={tripFilter}
            onChange={(e) => setTripFilter(e.target.value)}
            className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
          >
            <option value="">{t('All Trips')}</option>
            {trips.map((tItem) => (
              <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code} — {tItem.trip.name}</option>
            ))}
          </select>
        </div>
        <div className="rounded-xl border border-[#6C72FF]/35 bg-[#3A36DB]/15 px-4 py-2 text-sm font-semibold text-dash-primaryText">
          {t('Total Remaining Inventory Value')}: {formatMoney(totalInventoryValuation)}
        </div>
      </div>

      {loading ? (
        <LoadingState label={t('Loading inventory...')} />
      ) : inventory.length === 0 ? (
        <EmptyState
          title={t('No personal inventory yet')}
          description={t('Record products purchased with your own capital in Dubai to track landed unit costs and resale profit.')}
          action={<Button onClick={() => openPurchaseModal()}>{t('Record First Purchase')}</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('Product')}</th>
                  <th className="px-4 py-3">{t('Stock (Avail / Sold)')}</th>
                  <th className="px-4 py-3">{t('Purchase + Alloc')}</th>
                  <th className="px-4 py-3">{t('Landed Unit Cost')}</th>
                  <th className="px-4 py-3">{t('Selling & Exp. Profit')}</th>
                  <th className="px-4 py-3">{t('Total Value')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3 text-right">{t('Update')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {inventory.map((item) => (
                  <tr key={item.id} className="h-14 transition dash-row-hover">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {item.image_url ? (
                          <img src={resolveAssetUrl(item.image_url)} alt={item.product_name} className="h-10 w-10 rounded-lg border object-cover" />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-dash-surfaceAlt text-dash-muted">
                            <Layers className="h-4 w-4" />
                          </div>
                        )}
                        <div>
                          <div className="text-xs font-semibold text-dash-accentText">
                            {item.sku} · {t(getTripLabel(trips, item.trip_id))}
                          </div>
                          <div className="font-semibold text-dash-text">{item.product_name}</div>
                          <div className="text-xs text-dash-muted">{item.category}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <strong>{item.quantity_available}</strong> / {item.quantity_purchased}
                      <div className="text-xs text-dash-muted">{t('Sold')}: {item.quantity_sold}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>{t('Pur')}: {formatMoney(item.purchase_cost_etb)}</div>
                      <div className="text-dash-primaryText">{t('Alloc')}: {formatMoney(item.allocated_cost_etb)}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-dash-text">
                      {formatMoney(item.landed_unit_cost_etb)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>{t('Sell')}: {formatMoney(item.selling_price_etb)}</div>
                      <div className="font-medium text-dash-primaryText">
                        {t('Profit/unit')}: {formatMoney(item.expected_profit_per_unit_etb)}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold">{formatMoney(item.total_inventory_value_etb)}</td>
                    <td className="px-4 py-3"><StatusBadge status={item.status} /></td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {item.quantity_available > 0 && (
                        <Button
                          size="sm"
                          onClick={() => navigate(`/sales?inventory_id=${item.id}`)}
                        >
                          <ShoppingBag className="h-3.5 w-3.5" /> {t('Sell')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setModalError('');
                          setEditItem(item);
                          setEditForm({
                            product_name: item.product_name,
                            sku: item.sku,
                            category: item.category,
                            trip_id: item.trip_id,
                            quantity_purchased: String(item.quantity_purchased),
                            weight_kg: item.weight_kg || '0',
                            purchase_cost_etb: item.purchase_cost_etb,
                            selling_price_etb: item.selling_price_etb,
                            status: item.status,
                            image_url: item.image_url || '',
                          });
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title={t('Delete Inventory Item')}
                        onClick={() => setDeleteItem(item)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Recent Purchases History */}
      {purchases.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-3 font-semibold text-dash-text">{t('Purchase Receipts')}</h2>
          <div className="space-y-2 text-sm">
            {purchases.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dash-divider bg-dash-input px-4 py-2.5">
                <div>
                  <span className="font-semibold text-dash-text">{p.supplier_name}</span> · {formatDate(p.purchase_date)} ·{' '}
                  <span className="text-xs font-semibold text-dash-accentText">{t(getTripLabel(trips, p.trip_id))}</span>
                  <div className="text-xs text-dash-muted">
                    {p.items.map((it) => `${it.quantity}× ${it.product_name}`).join(', ')}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-semibold">{formatMoney(p.total_cost_etb)}</div>
                    <div className="text-xs text-dash-muted">
                      {formatMoney(p.total_original_amount, p.original_currency)} @ {p.exchange_rate}
                      {p.receipt_photo_url && (
                        <>
                          {' · '}
                          <a href={resolveAssetUrl(p.receipt_photo_url)} target="_blank" rel="noreferrer" className="text-dash-primaryText underline">
                            {t('Receipt')}
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setModalError('');
                      setEditPurchase(p);
                      setEditPurchaseForm({
                        supplier_name: p.supplier_name,
                        purchase_date: p.purchase_date ? p.purchase_date.slice(0, 10) : '',
                        receipt_photo_url: p.receipt_photo_url || '',
                        notes: p.notes || '',
                      });
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title={t('Delete Purchase Receipt')}
                    onClick={() => setDeletePurchase(p)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Record Purchase Modal */}
      <Modal
        open={purchaseModal}
        onClose={() => setPurchaseModal(false)}
        title={t('Record Personal Product Purchase')}
        maxWidth="max-w-3xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-dash-muted">
              {t('1. Choose Purchase Currency *')}
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {(
                [
                  { code: 'AED' as Currency, label: 'UAE Dirham' },
                  { code: 'USD' as Currency, label: 'US Dollar' },
                  { code: 'ETB' as Currency, label: 'Ethiopian Birr' },
                ] as const
              ).map(({ code, label }) => {
                const active = purForm.currency === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handlePurchaseCurrencySelect(code)}
                    className={`rounded-2xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-[#6C72FF] bg-gradient-to-r from-[#3A36DB]/20 to-[#6C72FF]/10 text-dash-text shadow-xs'
                        : 'border-dash-border bg-dash-input text-dash-muted dash-row-hover'
                    }`}
                  >
                    <div className="text-sm font-extrabold">{code}</div>
                    <div className="text-[11px] text-dash-muted">{t(label)}</div>
                  </button>
                );
              })}
            </div>
            {!purForm.currency && (
              <p className="mt-1.5 text-xs font-medium text-dash-primaryText">
                {t('Select AED, USD, or ETB to choose the purchase currency and matching wallet.')}
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip *')}</label>
              <select
                required
                value={purForm.trip_id}
                onChange={(e) => {
                  const nextTrip = e.target.value;
                  setPurForm((prev) => ({
                    ...prev,
                    trip_id: nextTrip,
                    exchange_rate: prev.currency
                      ? getDefaultRateForCurrency(prev.currency, nextTrip)
                      : prev.exchange_rate,
                  }));
                }}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Select Trip...')}</option>
                {trips.map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Store / Supplier *')}</label>
              <input required value={purForm.supplier_name} onChange={(e) => setPurForm({ ...purForm, supplier_name: e.target.value })} placeholder={t('e.g. Dragon Mart Electronics')} className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Purchase Date *')}</label>
              <input type="date" required value={purForm.purchase_date} onChange={(e) => setPurForm({ ...purForm, purchase_date: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Currency *')}</label>
              <select
                required
                value={purForm.currency}
                onChange={(e) => {
                  const val = e.target.value as Currency | '';
                  if (!val) {
                    setPurForm((prev) => ({
                      ...prev,
                      currency: '',
                      exchange_rate: '',
                      account_type: '',
                      account_id: '',
                    }));
                    return;
                  }
                  handlePurchaseCurrencySelect(val);
                }}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Choose currency...')}</option>
                <option value="AED">AED ({t('UAE Dirham')})</option>
                <option value="USD">USD ({t('US Dollar')})</option>
                <option value="ETB">ETB ({t('Ethiopian Birr')})</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Exchange Rate to ETB')}</label>
              <input
                type="number"
                step="0.0001"
                disabled={purForm.currency === 'ETB'}
                placeholder={purForm.currency ? t('Uses trip/default if blank') : t('Choose currency first')}
                value={purForm.exchange_rate}
                onChange={(e) => setPurForm({ ...purForm, exchange_rate: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm disabled:bg-dash-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Pay From Wallet')}</label>
              <select
                disabled={!purForm.currency}
                value={purForm.account_id ? `${purForm.account_type}:${purForm.account_id}` : ''}
                onChange={(e) => {
                  if (!e.target.value) {
                    setPurForm({ ...purForm, account_type: '', account_id: '' });
                    return;
                  }
                  const [acctType, id] = e.target.value.split(':');
                  setPurForm({ ...purForm, account_type: acctType, account_id: id, payment_method: acctType === 'bank' ? 'Bank Transfer' : 'Cash' });
                }}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm disabled:bg-dash-input"
              >
                <option value="">{purForm.currency ? t('Record only') : t('Choose currency first...')}</option>
                {accountOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </div>
          </div>

          {/* Multi-product lines */}
          <div className="space-y-3 rounded-xl border border-dash-border bg-dash-input p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-dash-muted">{t('Products on This Receipt')}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setLines([...lines, { product_name: '', category: 'Electronics', quantity: '1', weight_kg: '1', unit_price_original: '', selling_price_etb: '', image_url: '' }])
                }
              >
                {t('+ Add Product Line')}
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="space-y-2 rounded-xl border border-dash-border bg-dash-input p-3">
                <div className="grid gap-2 sm:grid-cols-7">
                  <input required placeholder={t('Product Name *')} value={line.product_name} onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, product_name: e.target.value } : l)))} className="rounded-lg border border-dash-border px-2.5 py-1.5 text-xs sm:col-span-2" />
                  <input placeholder={t('Category')} value={line.category} onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, category: e.target.value } : l)))} className="rounded-lg border border-dash-border px-2.5 py-1.5 text-xs" />
                  <input type="number" min="1" required placeholder={t('Qty *')} value={line.quantity} onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l)))} className="rounded-lg border border-dash-border px-2.5 py-1.5 text-xs" />
                  <input type="number" step="0.01" placeholder={t('Weight (kg)')} value={line.weight_kg} onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, weight_kg: e.target.value } : l)))} className="rounded-lg border border-dash-border px-2.5 py-1.5 text-xs" />
                  <input type="number" step="0.01" required placeholder={`${t('Unit')} (${purForm.currency || t('Currency')}) *`} value={line.unit_price_original} onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, unit_price_original: e.target.value } : l)))} className="rounded-lg border border-dash-border px-2.5 py-1.5 text-xs" />
                  <div className="flex gap-1">
                    <input type="number" step="0.01" placeholder={t('Target Sell ETB')} value={line.selling_price_etb} onChange={(e) => setLines(lines.map((l, i) => (i === idx ? { ...l, selling_price_etb: e.target.value } : l)))} className="w-full rounded-lg border border-dash-border px-2 py-1.5 text-xs" />
                    {lines.length > 1 && (
                      <button type="button" onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="text-dash-danger">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <ImageUploader
                  category="products"
                  urls={line.image_url ? [line.image_url] : []}
                  onChange={(urls) => setLines(lines.map((l, i) => (i === idx ? { ...l, image_url: urls[0] || '' } : l)))}
                  label={t('Product Image (optional)')}
                />
              </div>
            ))}
          </div>

          <input
            placeholder={t('Purchase notes (optional)')}
            value={purForm.notes}
            onChange={(e) => setPurForm({ ...purForm, notes: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />

          <ImageUploader
            category="receipts"
            urls={purForm.receipt_photo_url ? [purForm.receipt_photo_url] : []}
            onChange={(urls) => setPurForm({ ...purForm, receipt_photo_url: urls[0] || '' })}
            label={t('Receipt Photograph (optional)')}
          />
          {purForm.currency && draftPurchaseTotalOrig > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dash-border bg-dash-input px-4 py-2.5 text-xs">
              <div>
                <span className="text-dash-muted">{t('Purchase Total')}: </span>
                <strong className="text-sm text-dash-text">
                  {formatMoney(draftPurchaseTotalOrig.toFixed(2), purForm.currency)}
                </strong>
              </div>
              <div>
                <span className="text-dash-muted">{t('Equivalent in Birr')}: </span>
                <strong className="text-sm text-dash-primaryText">
                  {formatMoney(draftPurchaseTotalETB.toFixed(2), 'ETB')}
                </strong>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPurchaseModal(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Save Purchase')}</Button>
          </div>
        </form>
      </Modal>

      {/* Allocate Landed Cost Modal */}
      <Modal
        open={allocModal}
        onClose={() => setAllocModal(false)}
        title={t('Allocate Expense to Inventory Landed Cost')}
        maxWidth="max-w-2xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleAllocate} className="space-y-4">
          <p className="text-xs text-dash-muted">
            {t('Select an eligible unallocated expense to capitalize into product landed unit costs. Expenses cannot be allocated twice.')}
          </p>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Eligible Unallocated Expense *')}</label>
            <select required value={allocForm.expense_id} onChange={(e) => setAllocForm({ ...allocForm, expense_id: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm">
              <option value="">{t('Select expense...')}</option>
              {expenses.map((ex) => {
                const rem = (Number(ex.amount_etb) - Number(ex.allocated_amount_etb)).toFixed(2);
                return (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({tx(ex.expense_type)}) — {t('Remaining')}: {rem} ETB
                  </option>
                );
              })}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Allocation Method *')}</label>
              <select value={allocForm.method} onChange={(e) => setAllocForm({ ...allocForm, method: e.target.value as typeof allocForm.method })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm">
                <option value="by_value">{t('Proportional by Purchase Value')}</option>
                <option value="by_weight">{t('Proportional by Weight')}</option>
                <option value="equal">{t('Equal Allocation by Item')}</option>
                <option value="manual">{t('Manual Allocation')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Amount ETB (optional partial)')}</label>
              <input type="number" step="0.01" placeholder={t('Defaults to full remaining')} value={allocForm.amount_etb} onChange={(e) => setAllocForm({ ...allocForm, amount_etb: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Target Inventory Batches *')}</label>
            <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-dash-border p-3 text-sm">
              {inventory.map((it) => {
                const checked = allocForm.inventory_ids.includes(it.id);
                return (
                  <div key={it.id} className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAllocForm((prev) => ({
                            ...prev,
                            inventory_ids: checked
                              ? prev.inventory_ids.filter((x) => x !== it.id)
                              : [...prev.inventory_ids, it.id],
                          }))
                        }
                      />
                      <span>{it.product_name} ({it.quantity_purchased} {t('units')} · {formatMoney(it.purchase_cost_etb)})</span>
                    </label>
                    {allocForm.method === 'manual' && checked && (
                      <input
                        type="number"
                        step="0.01"
                        placeholder="ETB"
                        value={allocForm.manual_amounts[it.id] || ''}
                        onChange={(e) =>
                          setAllocForm((prev) => ({
                            ...prev,
                            manual_amounts: { ...prev.manual_amounts, [it.id]: e.target.value },
                          }))
                        }
                        className="w-28 rounded-lg border border-dash-border px-2 py-1 text-xs"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setAllocModal(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving || allocForm.inventory_ids.length === 0}>
              {saving ? t('Allocating...') : t('Apply Allocation')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Product & Inventory Modal */}
      <Modal
        open={Boolean(editItem)}
        onClose={() => setEditItem(null)}
        title={`${t('Edit Product & Inventory')} — ${editItem?.product_name || ''}`}
        maxWidth="max-w-2xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        {editItem && (
          <form onSubmit={handleUpdateInventory} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Product Name *')}</label>
                <input
                  required
                  value={editForm.product_name}
                  onChange={(e) => setEditForm({ ...editForm, product_name: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">SKU *</label>
                <input
                  required
                  value={editForm.sku}
                  onChange={(e) => setEditForm({ ...editForm, sku: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Category *')}</label>
                <input
                  required
                  value={editForm.category}
                  onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip *')}</label>
                <select
                  required
                  value={editForm.trip_id}
                  onChange={(e) => setEditForm({ ...editForm, trip_id: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                >
                  {trips.map((tItem) => (
                    <option key={tItem.trip.id} value={tItem.trip.id}>
                      {tItem.trip.trip_code} — {tItem.trip.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">
                  {t('Purchased Qty *')} {editItem.quantity_sold > 0 ? `(${t('min')} ${editItem.quantity_sold} ${t('sold')})` : ''}
                </label>
                <input
                  type="number"
                  required
                  min={Math.max(1, editItem.quantity_sold)}
                  value={editForm.quantity_purchased}
                  onChange={(e) => setEditForm({ ...editForm, quantity_purchased: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Weight (kg)')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editForm.weight_kg}
                  onChange={(e) => setEditForm({ ...editForm, weight_kg: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">
                  {t('Total Purchase Cost (ETB) *')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={editForm.purchase_cost_etb}
                  onChange={(e) => setEditForm({ ...editForm, purchase_cost_etb: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">
                  {t('Target Selling Price (ETB)')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editForm.selling_price_etb}
                  onChange={(e) => setEditForm({ ...editForm, selling_price_etb: e.target.value })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Inventory Status')}</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value as InventoryStatus })}
                  className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
                >
                  <option value="In Dubai">{ts('In Dubai')}</option>
                  <option value="In transit">{ts('In transit')}</option>
                  <option value="Available in Ethiopia">{ts('Available in Ethiopia')}</option>
                  <option value="Partially sold">{ts('Partially sold')}</option>
                  <option value="Sold out">{ts('Sold out')}</option>
                </select>
              </div>
            </div>

            <ImageUploader
              category="products"
              urls={editForm.image_url ? [editForm.image_url] : []}
              onChange={(urls) => setEditForm({ ...editForm, image_url: urls[0] || '' })}
              label={t('Product Image (optional)')}
            />

            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-dash-border bg-dash-input p-3 text-xs sm:grid-cols-3">
              <div>
                <span className="text-dash-muted">{t('Remaining Available')}:</span>{' '}
                <strong className="text-dash-text">
                  {Math.max(0, Number(editForm.quantity_purchased || 0) - editItem.quantity_sold)}
                </strong>
              </div>
              <div>
                <span className="text-dash-muted">{t('Landed Unit Cost')}:</span>{' '}
                <strong className="text-dash-primaryText">
                  {formatMoney(
                    (
                      (Number(editForm.purchase_cost_etb || 0) +
                        Number(editItem.allocated_cost_etb || 0)) /
                      Math.max(1, Number(editForm.quantity_purchased || 1))
                    ).toFixed(2)
                  )}
                </strong>
              </div>
              <div>
                <span className="text-dash-muted">{t('Expected Profit / Unit')}:</span>{' '}
                <strong className="text-dash-primaryText">
                  {formatMoney(
                    (
                      Number(editForm.selling_price_etb || 0) -
                      (Number(editForm.purchase_cost_etb || 0) +
                        Number(editItem.allocated_cost_etb || 0)) /
                        Math.max(1, Number(editForm.quantity_purchased || 1))
                    ).toFixed(2)
                  )}
                </strong>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditItem(null)}>{t('Cancel')}</Button>
              <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Save Changes')}</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Purchase Receipt Modal */}
      <Modal
        open={Boolean(editPurchase)}
        onClose={() => setEditPurchase(null)}
        title={t('Edit Purchase Receipt')}
        maxWidth="max-w-lg"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleUpdatePurchase} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Store / Supplier *')}</label>
            <input
              required
              value={editPurchaseForm.supplier_name}
              onChange={(e) => setEditPurchaseForm({ ...editPurchaseForm, supplier_name: e.target.value })}
              className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Purchase Date *')}</label>
            <input
              type="date"
              required
              value={editPurchaseForm.purchase_date}
              onChange={(e) => setEditPurchaseForm({ ...editPurchaseForm, purchase_date: e.target.value })}
              className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Notes')}</label>
            <textarea
              rows={2}
              value={editPurchaseForm.notes}
              onChange={(e) => setEditPurchaseForm({ ...editPurchaseForm, notes: e.target.value })}
              className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>
          <ImageUploader
            category="receipts"
            urls={editPurchaseForm.receipt_photo_url ? [editPurchaseForm.receipt_photo_url] : []}
            onChange={(urls) =>
              setEditPurchaseForm({ ...editPurchaseForm, receipt_photo_url: urls[0] || '' })
            }
            label={t('Receipt Photograph (optional)')}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditPurchase(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Save Receipt')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteItem)}
        title={t('Delete Product & Inventory')}
        message={t('Remove "{name}" ({sku}) from inventory? If it has no sales or allocated landed costs, any linked wallet payment for this item will also be restored.', {
          name: deleteItem?.product_name || '',
          sku: deleteItem?.sku || '',
        })}
        confirmLabel={t('Delete Inventory')}
        onConfirm={handleDeleteInventory}
        onCancel={() => setDeleteItem(null)}
        loading={saving}
      />

      <ConfirmDialog
        open={Boolean(deletePurchase)}
        title={t('Delete Purchase Receipt')}
        message={t('Remove purchase receipt from "{supplier}" ({cost}) and all linked unsold inventory batches? Any wallet payment will be restored.', {
          supplier: deletePurchase?.supplier_name || '',
          cost: formatMoney(deletePurchase?.total_cost_etb),
        })}
        confirmLabel={t('Delete Receipt')}
        onConfirm={handleDeletePurchase}
        onCancel={() => setDeletePurchase(null)}
        loading={saving}
      />
    </div>
  );
};
