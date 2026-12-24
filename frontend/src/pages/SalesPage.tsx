import React, { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { CreditCard, Plus } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
} from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  ExchangeRate,
  InventoryItem,
  OrderNote,
  Sale,
  TripSummary,
} from '../types';
import { findPreferredAccount, getTripLabel } from '../utils/accounts';
import { formatRateInput, resolveSellingRates } from '../utils/currency';
import { formatDate, formatMoney } from '../utils/format';

export const SalesPage: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [sales, setSales] = useState<Sale[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [rates, setRates] = useState<ExchangeRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [collectSale, setCollectSale] = useState<Sale | null>(null);
  const [collectForm, setCollectForm] = useState({
    amount_etb: '',
    payment_date: new Date().toISOString().slice(0, 10),
    payment_method: 'Cash',
    account_type: '',
    account_id: '',
    notes: '',
  });

  const [form, setForm] = useState({
    inventory_id: '',
    quantity_sold: '1',
    selling_price_per_unit: '',
    currency: 'ETB' as Currency,
    exchange_rate: '',
    customer_name: '',
    customer_phone: '',
    sale_date: new Date().toISOString().slice(0, 10),
    payment_method: 'Cash',
    account_type: '',
    account_id: '',
    amount_paid: '',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [sRes, iRes, tRes, bRes, cRes, rRes] = await Promise.all([
        apiRequest<{ sales: Sale[] }>('/sales'),
        apiRequest<{ inventory: InventoryItem[] }>('/inventory'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
        apiRequest<{ exchange_rates: ExchangeRate[] }>('/exchange-rates'),
      ]);
      setSales(sRes.sales);
      setInventory(iRes.inventory.filter((i) => i.quantity_available > 0));
      setTrips(tRes.trips);
      setBanks(bRes.bank_accounts);
      setCashes(cRes.cash_accounts);
      setRates(rRes.exchange_rates || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load sales'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const getDefaultSaleRate = (cur: Currency, tripId?: string): string => {
    if (cur === 'ETB') return '';
    const resolved = resolveSellingRates(user?.default_selling_rates, rates, tripId);
    return formatRateInput(cur === 'USD' ? resolved.usdToEtb : resolved.aedToEtb);
  };

  const openCreateModal = (preselectInventoryId?: string, orderNote?: OrderNote | null) => {
    setModalError('');
    const noteMatch =
      orderNote?.title
        ? inventory.find((i) => i.product_name.toLowerCase().includes(orderNote.title.toLowerCase()))
        : undefined;
    const picked =
      (preselectInventoryId && inventory.find((i) => i.id === preselectInventoryId)) ||
      noteMatch ||
      inventory[0];
    const pref = findPreferredAccount('ETB', 'Cash', cashes, banks);
    setForm((prev) => ({
      ...prev,
      inventory_id: picked?.id || '',
      quantity_sold: orderNote?.quantity ? String(orderNote.quantity) : '1',
      selling_price_per_unit:
        (orderNote && Number(orderNote.selling_price_etb) > 0 ? orderNote.selling_price_etb : '') ||
        picked?.selling_price_etb ||
        '',
      currency: 'ETB',
      exchange_rate: '',
      customer_name: orderNote?.customer_name || prev.customer_name,
      customer_phone: orderNote?.customer_phone || prev.customer_phone,
      account_type: pref.account_type,
      account_id: pref.account_id,
      payment_method: pref.payment_method,
      amount_paid: '',
      notes: orderNote ? [orderNote.title, orderNote.content].filter(Boolean).join(' — ') : prev.notes,
    }));
    setCreateOpen(true);
  };

  useEffect(() => {
    if (loading) return;
    const invId = searchParams.get('inventory_id') || '';
    const orderNote = (location.state as { orderNote?: OrderNote } | null)?.orderNote;
    if (invId) {
      openCreateModal(invId, orderNote);
      searchParams.delete('inventory_id');
      setSearchParams(searchParams, { replace: true });
    } else if (searchParams.get('new') === '1') {
      openCreateModal(undefined, orderNote);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [loading, searchParams]);

  const selectedBatch = inventory.find((i) => i.id === form.inventory_id);

  const handleCreateSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const payload: Record<string, unknown> = {
        ...form,
        quantity_sold: Number(form.quantity_sold),
      };
      if (form.amount_paid !== '') {
        payload.amount_paid = form.amount_paid;
      } else {
        delete payload.amount_paid;
      }
      await apiRequest('/sales', { method: 'POST', body: JSON.stringify(payload) });
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to record sale'));
    } finally {
      setSaving(false);
    }
  };

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectSale) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/sales/${collectSale.id}/payments`, {
        method: 'POST',
        body: JSON.stringify(collectForm),
      });
      setCollectSale(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to collect payment'));
    } finally {
      setSaving(false);
    }
  };

  const totalRev = sales.reduce((acc, s) => acc + Number(s.total_revenue_etb), 0);
  const totalCOGS = sales.reduce((acc, s) => acc + Number(s.cogs_etb), 0);
  const totalProfit = sales.reduce((acc, s) => acc + Number(s.gross_profit_etb), 0);

  const accountOptions = [
    ...cashes
      .filter((c) => c.currency === form.currency)
      .map((c) => ({ key: `cash:${c.id}`, label: `${c.name} (${c.currency})` })),
    ...(form.currency === 'ETB'
      ? banks.map((b) => ({ key: `bank:${b.id}`, label: `${b.account_name} (ETB)` }))
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Personal Product Sales')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Record product sales, track Cost of Goods Sold (COGS) & Gross Profit, and collect partial balances')}
          </p>
        </div>
        <Button onClick={() => openCreateModal()}>
          <Plus className="h-4 w-4" /> {t('Record Sale')}
        </Button>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-l-4 border-l-[#6C72FF] p-4">
          <div className="text-xs font-semibold uppercase text-dash-muted">{t('Sales Revenue')}</div>
          <div className="mt-1 text-xl font-bold">{formatMoney(totalRev)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold uppercase text-dash-muted">{t('Cost of Goods Sold (COGS)')}</div>
          <div className="mt-1 text-xl font-bold text-dash-muted">{formatMoney(totalCOGS)}</div>
        </Card>
        <Card className="border-l-4 border-l-[#CB3CFF] p-4">
          <div className="text-xs font-semibold uppercase text-dash-muted">{t('Gross Profit (Rev - COGS)')}</div>
          <div className="mt-1 text-xl font-bold text-dash-primaryText">{formatMoney(totalProfit)}</div>
        </Card>
      </div>

      {loading ? (
        <LoadingState label={t('Loading sales...')} />
      ) : sales.length === 0 ? (
        <EmptyState
          title={t('No sales recorded yet')}
          description={t('Sell available products from your personal inventory to track revenue, COGS, and gross profit.')}
          action={<Button onClick={() => setCreateOpen(true)}>{t('Record First Sale')}</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('Sale')}</th>
                  <th className="px-4 py-3">{t('Product & Qty')}</th>
                  <th className="px-4 py-3">{t('Revenue')}</th>
                  <th className="px-4 py-3">{t('COGS')}</th>
                  <th className="px-4 py-3">{t('Gross Profit')}</th>
                  <th className="px-4 py-3">{t('Payment')}</th>
                  <th className="px-4 py-3 text-right">{t('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {sales.map((s) => (
                  <tr key={s.id} className="h-14 transition dash-row-hover">
                    <td className="px-4 py-3">
                      <div className="text-xs font-semibold text-dash-accentText">
                        {s.sale_code} · {t(getTripLabel(trips, s.trip_id))}
                      </div>
                      <div className="text-xs text-dash-muted">{formatDate(s.sale_date)}</div>
                      {s.customer_name && <div className="text-xs text-dash-muted">{s.customer_name}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-dash-text">{s.product_name}</div>
                      <div className="text-xs text-dash-muted">{t('Qty')}: {s.quantity_sold}</div>
                    </td>
                    <td className="px-4 py-3 font-medium">{formatMoney(s.total_revenue_etb)}</td>
                    <td className="px-4 py-3 text-dash-muted">{formatMoney(s.cogs_etb)}</td>
                    <td className="px-4 py-3 font-semibold text-dash-primaryText">{formatMoney(s.gross_profit_etb)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={s.payment_status} />
                      {Number(s.outstanding_balance_etb) > 0 && (
                        <div className="mt-1 text-xs text-dash-danger">
                          {t('Due')}: {formatMoney(s.outstanding_balance_etb)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {Number(s.outstanding_balance_etb) > 0 && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setModalError('');
                            const pref = findPreferredAccount('ETB', 'Cash', cashes, banks);
                            setCollectSale(s);
                            setCollectForm({
                              amount_etb: s.outstanding_balance_etb,
                              payment_date: new Date().toISOString().slice(0, 10),
                              payment_method: pref.payment_method,
                              account_type: pref.account_type,
                              account_id: pref.account_id,
                              notes: '',
                            });
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> {t('Collect')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Record Sale Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('Record Personal Product Sale')}
        maxWidth="max-w-xl"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCreateSale} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Select Inventory Item *')}</label>
            <select
              required
              value={form.inventory_id}
              onChange={(e) => {
                const b = inventory.find((x) => x.id === e.target.value);
                setForm({
                  ...form,
                  inventory_id: e.target.value,
                  selling_price_per_unit: b?.selling_price_etb || form.selling_price_per_unit,
                  exchange_rate:
                    form.currency !== 'ETB'
                      ? getDefaultSaleRate(form.currency, b?.trip_id)
                      : '',
                });
              }}
              className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="">{t('Choose available stock...')}</option>
              {inventory.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.product_name} ({i.sku}) — {t('Avail')}: {i.quantity_available} · {t('Cost')}: {i.landed_unit_cost_etb} ETB
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('Quantity Sold')} {selectedBatch ? `(${t('max')} ${selectedBatch.quantity_available})` : ''} *
              </label>
              <input
                type="number"
                min="1"
                max={selectedBatch?.quantity_available}
                required
                value={form.quantity_sold}
                onChange={(e) => setForm({ ...form, quantity_sold: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Selling Price per Unit *')}</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.selling_price_per_unit}
                onChange={(e) => setForm({ ...form, selling_price_per_unit: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Currency')}</label>
              <select
                value={form.currency}
                onChange={(e) => {
                  const cur = e.target.value as Currency;
                  const pref = findPreferredAccount(cur, form.payment_method, cashes, banks);
                  setForm({
                    ...form,
                    currency: cur,
                    exchange_rate: getDefaultSaleRate(cur, selectedBatch?.trip_id),
                    account_type: pref.account_type,
                    account_id: pref.account_id,
                    payment_method: pref.payment_method,
                  });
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
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Exchange Rate to ETB')}</label>
                <input
                  type="number"
                  step="0.0001"
                  placeholder={t('Uses setting/trip rate if blank')}
                  value={form.exchange_rate}
                  onChange={(e) => setForm({ ...form, exchange_rate: e.target.value })}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                />
                {Number(form.selling_price_per_unit) > 0 && Number(form.exchange_rate) > 0 && (
                  <p className="mt-1 text-[11px] text-dash-muted">
                    {t('Est. ETB')}:{' '}
                    <strong className="text-dash-primaryText">
                      {formatMoney(
                        (
                          Number(form.selling_price_per_unit) *
                          (Number(form.quantity_sold) || 1) *
                          Number(form.exchange_rate)
                        ).toFixed(2),
                        'ETB'
                      )}
                    </strong>
                  </p>
                )}
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Sale Date *')}</label>
              <input type="date" required value={form.sale_date} onChange={(e) => setForm({ ...form, sale_date: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Amount Paid Now (blank = full)')}</label>
              <input type="number" step="0.01" placeholder={t('Full amount if blank')} value={form.amount_paid} onChange={(e) => setForm({ ...form, amount_paid: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Deposit To Account')}</label>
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
                <option value="">{t('Record only')}</option>
                {accountOptions.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </div>
            <input placeholder={t('Customer Name (optional)')} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} className="rounded-xl border border-dash-border px-3 py-2 text-sm" />
            <input placeholder={t('Customer Phone (optional)')} value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} className="rounded-xl border border-dash-border px-3 py-2 text-sm" />
          </div>
          <input placeholder={t('Sale notes (optional)')} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Complete Sale')}</Button>
          </div>
        </form>
      </Modal>

      {/* Collect Partial Sale Balance Modal */}
      <Modal
        open={Boolean(collectSale)}
        onClose={() => setCollectSale(null)}
        title={`${t('Collect Balance')} — ${collectSale?.sale_code || ''}`}
        maxWidth="max-w-md"
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCollect} className="space-y-4">
          <p className="text-xs text-dash-muted">
            {t('Remaining balance')}: <strong>{formatMoney(collectSale?.outstanding_balance_etb)}</strong>
          </p>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Amount Collected (ETB) *')}</label>
            <input type="number" step="0.01" required value={collectForm.amount_etb} onChange={(e) => setCollectForm({ ...collectForm, amount_etb: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Payment Date *')}</label>
            <input type="date" required value={collectForm.payment_date} onChange={(e) => setCollectForm({ ...collectForm, payment_date: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Deposit To ETB Account (optional)')}</label>
            <select
              value={collectForm.account_id ? `${collectForm.account_type}:${collectForm.account_id}` : ''}
              onChange={(e) => {
                if (!e.target.value) {
                  setCollectForm({ ...collectForm, account_type: '', account_id: '', payment_method: 'Cash' });
                  return;
                }
                const [acctType, id] = e.target.value.split(':');
                setCollectForm({ ...collectForm, account_type: acctType, account_id: id, payment_method: acctType === 'bank' ? 'Bank Transfer' : 'Cash' });
              }}
              className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="">{t('Record only')}</option>
              {cashes.filter((c) => c.currency === 'ETB').map((c) => (
                <option key={`cash:${c.id}`} value={`cash:${c.id}`}>{c.name} (ETB)</option>
              ))}
              {banks.map((b) => (
                <option key={`bank:${b.id}`} value={`bank:${b.id}`}>{b.account_name} (ETB)</option>
              ))}
            </select>
          </div>
          <input placeholder={t('Notes (optional)')} value={collectForm.notes} onChange={(e) => setCollectForm({ ...collectForm, notes: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCollectSale(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Record Collection')}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
