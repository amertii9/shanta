import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, Boxes, Eye, PackagePlus, Pencil, Plus, Receipt, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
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
import { useLanguage } from '../context/LanguageContext';
import type {
  BankAccount,
  CurrencyExchangeTransaction,
  ExchangeRate,
  Expense,
  InventoryItem,
  PackageItem,
  Sale,
  TripStatus,
  TripSummary,
} from '../types';
import { formatDate, formatMoney, toInputDate } from '../utils/format';

interface TripFormState {
  trip_code: string;
  name: string;
  departure_date: string;
  return_date: string;
  status: TripStatus;
  bank_account_id: string;
  deduct_initial_expenses: boolean;
  starting_bank_balance_etb: string;
  initial_trip_capital_etb: string;
  flight_ticket_expense_etb: string;
  visa_expense_etb: string;
  notes: string;
}

const emptyForm: TripFormState = {
  trip_code: '',
  name: '',
  departure_date: new Date().toISOString().slice(0, 10),
  return_date: '',
  status: 'Planning',
  bank_account_id: '',
  deduct_initial_expenses: true,
  starting_bank_balance_etb: '0',
  initial_trip_capital_etb: '0',
  flight_ticket_expense_etb: '0',
  visa_expense_etb: '0',
  notes: '',
};

interface TripDetailPayload {
  summary: TripSummary;
  exchanges: CurrencyExchangeTransaction[];
  exchange_rate?: ExchangeRate | null;
  expenses: Expense[];
  packages: PackageItem[];
  inventory: InventoryItem[];
  sales: Sale[];
}

export const TripsPage: React.FC = () => {
  const { t, ts } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<TripFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TripSummary | null>(null);
  const [detailData, setDetailData] = useState<TripDetailPayload | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'expenses' | 'packages' | 'inventory' | 'exchanges'>('overview');

  const loadTrips = async () => {
    setLoading(true);
    setError('');
    try {
      const [res, bankRes] = await Promise.all([
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
      ]);
      setTrips(res.trips);
      setBanks(bankRes.bank_accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load trips'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrips();
  }, []);

  useEffect(() => {
    const targetId = searchParams.get('id');
    if (targetId) {
      openDetail(targetId);
    }
  }, [searchParams]);

  const openCreate = () => {
    const defaultBank = banks[0];
    setEditingId(null);
    setModalError('');
    setForm({
      ...emptyForm,
      bank_account_id: defaultBank?.id || '',
      starting_bank_balance_etb: defaultBank?.current_balance || '0',
    });
    setModalOpen(true);
  };

  const openEdit = (t: TripSummary) => {
    setEditingId(t.trip.id);
    setModalError('');
    setForm({
      trip_code: t.trip.trip_code,
      name: t.trip.name,
      departure_date: toInputDate(t.trip.departure_date),
      return_date: toInputDate(t.trip.return_date),
      status: t.trip.status,
      bank_account_id: '',
      deduct_initial_expenses: false,
      starting_bank_balance_etb: t.trip.starting_bank_balance_etb,
      initial_trip_capital_etb: t.trip.initial_trip_capital_etb,
      flight_ticket_expense_etb: t.trip.flight_ticket_expense_etb,
      visa_expense_etb: t.trip.visa_expense_etb,
      notes: t.trip.notes,
    });
    setModalOpen(true);
  };

  const openDetail = async (id: string) => {
    try {
      const res = await apiRequest<TripDetailPayload>(`/trips/${id}`);
      setDetailTab('overview');
      setDetailData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load trip details'));
    }
  };

  const closeDetail = () => {
    setDetailData(null);
    if (searchParams.get('id')) {
      searchParams.delete('id');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      if (editingId) {
        await apiRequest(`/trips/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await apiRequest('/trips', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setModalOpen(false);
      await loadTrips();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to save trip'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiRequest(`/trips/${deleteTarget.trip.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadTrips();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to delete trip'));
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Trip Management')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Track each Dubai trip with isolated capital, expenses, packages, purchases, and profit')}
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          {t('New Trip')}
        </Button>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {loading ? (
        <LoadingState label={t('Loading trips...')} />
      ) : trips.length === 0 ? (
        <EmptyState
          title={t('No trips created yet')}
          description={t('Create your first Dubai trip to isolate expenses, currency exchanges, packages, and personal inventory purchases.')}
          action={<Button onClick={openCreate}>{t('Create First Trip')}</Button>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {trips.map((item) => (
            <Card key={item.trip.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-dash-accentText">{item.trip.trip_code}</span>
                    <h3 className="text-lg font-bold text-dash-text">{item.trip.name}</h3>
                    <p className="text-xs text-dash-muted">
                      {formatDate(item.trip.departure_date)}
                      {item.trip.return_date ? ` → ${formatDate(item.trip.return_date)}` : ''}
                    </p>
                  </div>
                  <StatusBadge status={item.trip.status} />
                </div>

                <dl className="mt-4 space-y-1.5 border-t border-dash-divider pt-3 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-dash-muted">{t('Initial Capital')}</dt>
                    <dd className="font-medium">{formatMoney(item.trip.initial_trip_capital_etb)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-dash-muted">{t('Total Trip Expenses')}</dt>
                    <dd className="font-medium text-dash-danger">{formatMoney(item.total_trip_expenses_etb)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-dash-muted">{t('Packages (Coll. / Deliv.)')}</dt>
                    <dd className="font-medium">{item.packages_collected} / {item.packages_delivered}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-dash-muted">{t('Personal Purchases')}</dt>
                    <dd className="font-medium">{formatMoney(item.personal_purchase_cost_etb)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-dash-muted">{t('Total Revenue')}</dt>
                    <dd className="font-medium">{formatMoney(item.total_trip_revenue_etb)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-dash-divider pt-1.5 font-semibold">
                    <dt className="text-dash-text">{t('Net Trip Profit')}</dt>
                    <dd className="text-dash-primaryText">{formatMoney(item.net_trip_profit_etb)}</dd>
                  </div>
                </dl>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-dash-divider pt-3">
                <Button variant="secondary" size="sm" onClick={() => openDetail(item.trip.id)}>
                  <Eye className="h-3.5 w-3.5" /> {t('Workspace')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openEdit(item)}>
                  <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(item)} title={t('Delete Trip')}>
                  <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Trip Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? t('Edit Trip') : t('Create New Trip')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip Name *')}</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={t('e.g. Dubai Business Trip #1')}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Reference Code (optional)')}</label>
              <input
                value={form.trip_code}
                onChange={(e) => setForm({ ...form, trip_code: e.target.value })}
                placeholder={t('Auto-generated if blank')}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Departure Date *')}</label>
              <input
                type="date"
                required
                value={form.departure_date}
                onChange={(e) => setForm({ ...form, departure_date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Return Date')}</label>
              <input
                type="date"
                value={form.return_date}
                onChange={(e) => setForm({ ...form, return_date: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Status')}</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as TripStatus })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="Planning">{t('Planning')}</option>
                <option value="Ongoing">{t('Ongoing')}</option>
                <option value="Completed">{t('Completed')}</option>
              </select>
            </div>
            {!editingId && (
              <div>
                <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Linked Bank Account (optional)')}</label>
                <select
                  value={form.bank_account_id}
                  onChange={(e) => {
                    const bank = banks.find((b) => b.id === e.target.value);
                    setForm({
                      ...form,
                      bank_account_id: e.target.value,
                      starting_bank_balance_etb: bank ? bank.current_balance : form.starting_bank_balance_etb,
                    });
                  }}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                >
                  <option value="">{t('None (enter manually)')}</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.account_name} ({formatMoney(b.current_balance, 'ETB')})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Starting Bank Balance (ETB)')}</label>
              <input
                type="number"
                step="0.01"
                value={form.starting_bank_balance_etb}
                onChange={(e) => setForm({ ...form, starting_bank_balance_etb: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Initial Trip Capital (ETB)')}</label>
              <input
                type="number"
                step="0.01"
                value={form.initial_trip_capital_etb}
                onChange={(e) => setForm({ ...form, initial_trip_capital_etb: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            {!editingId && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Flight Ticket Expense (ETB)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.flight_ticket_expense_etb}
                    onChange={(e) => setForm({ ...form, flight_ticket_expense_etb: e.target.value })}
                    className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Visa Expense (ETB)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.visa_expense_etb}
                    onChange={(e) => setForm({ ...form, visa_expense_etb: e.target.value })}
                    className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                  />
                </div>
                {form.bank_account_id && (
                  <label className="sm:col-span-2 flex items-center gap-2 rounded-xl bg-dash-input px-3 py-2 text-xs text-dash-muted">
                    <input
                      type="checkbox"
                      checked={form.deduct_initial_expenses}
                      onChange={(e) => setForm({ ...form, deduct_initial_expenses: e.target.checked })}
                    />
                    <span>{t('Deduct Flight & Visa expenses from the linked Bank Account balance automatically')}</span>
                  </label>
                )}
              </>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Notes')}</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t('Saving...') : editingId ? t('Save Changes') : t('Create Trip')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Unified Trip Workspace Hub Modal */}
      <Modal
        open={Boolean(detailData)}
        onClose={closeDetail}
        title={detailData ? `${detailData.summary.trip.trip_code} — ${detailData.summary.trip.name}` : ''}
        maxWidth="max-w-4xl"
      >
        {detailData && (
          <div className="space-y-4 text-sm">
            {/* Quick Actions Bar */}
            <div className="flex flex-wrap gap-2 border-b border-dash-divider pb-3">
              <Button size="sm" onClick={() => navigate(`/expenses?trip_id=${detailData.summary.trip.id}&new=1`)}>
                <Receipt className="h-3.5 w-3.5" /> {t('+ Expense')}
              </Button>
              <Button size="sm" onClick={() => navigate(`/packages?trip_id=${detailData.summary.trip.id}&new=1`)}>
                <PackagePlus className="h-3.5 w-3.5" /> {t('+ Package')}
              </Button>
              <Button size="sm" onClick={() => navigate(`/inventory?trip_id=${detailData.summary.trip.id}&new=1`)}>
                <Boxes className="h-3.5 w-3.5" /> {t('+ Inventory Purchase')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => navigate(`/finances?trip_id=${detailData.summary.trip.id}&exchange=1`)}>
                <ArrowRightLeft className="h-3.5 w-3.5" /> {t('Exchange Currency')}
              </Button>
            </div>

            {/* Tabs */}
            <div className="flex flex-wrap gap-2">
              {([
                ['overview', t('Overview')],
                ['expenses', `${t('Expenses')} (${detailData.expenses?.length || 0})`],
                ['packages', `${t('Packages')} (${detailData.packages?.length || 0})`],
                ['inventory', `${t('Inventory')} (${detailData.inventory?.length || 0})`],
                ['exchanges', `${t('Exchanges')} (${detailData.exchanges?.length || 0})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDetailTab(key)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    detailTab === key ? 'bg-[#3A36DB] text-white' : 'bg-dash-surfaceAlt text-dash-muted hover:bg-dash-active'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat label={t('Starting Bank / Capital')} value={`${formatMoney(detailData.summary.trip.starting_bank_balance_etb)} / ${formatMoney(detailData.summary.trip.initial_trip_capital_etb)}`} />
                  <Stat label={t('Operating Expenses')} value={formatMoney(detailData.summary.total_trip_expenses_etb)} />
                  <Stat label={t('Exchanged Foreign Cash')} value={`${formatMoney(detailData.summary.total_exchanged_to_usd, 'USD')} · ${formatMoney(detailData.summary.total_exchanged_to_aed, 'AED')}`} />
                  <Stat label={t('Package Revenue (Earned)')} value={formatMoney(detailData.summary.package_revenue_earned_etb)} />
                  <Stat label={t('Personal Sales / COGS')} value={`${formatMoney(detailData.summary.personal_sales_revenue_etb)} / ${formatMoney(detailData.summary.personal_cogs_etb)}`} />
                  <Stat label={t('Net Trip Profit')} value={formatMoney(detailData.summary.net_trip_profit_etb)} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dash-divider bg-dash-input px-4 py-2.5 text-xs">
                  <span>
                    <strong>{t('Trip FX Rate:')}</strong>{' '}
                    {detailData.exchange_rate
                      ? `1 USD = ${detailData.exchange_rate.usd_to_etb} ETB · 1 USD = ${detailData.exchange_rate.usd_to_aed} AED · 1 AED = ${detailData.exchange_rate.aed_to_etb} ETB`
                      : t('Using Global Default FX Rate')}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(`/finances?trip_id=${detailData.summary.trip.id}&rate=1`)}
                    className="font-semibold text-dash-primaryText underline"
                  >
                    {t('Configure Trip FX Rate')}
                  </button>
                </div>
              </div>
            )}

            {detailTab === 'expenses' && (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {detailData.expenses?.length ? (
                  detailData.expenses.map((e) => (
                    <div key={e.id} className="flex items-center justify-between rounded-xl border border-dash-divider px-3 py-2 text-xs">
                      <div>
                        <span className="font-semibold text-dash-text">{e.title}</span> · {e.category}
                        {e.nights ? ` (${e.nights} ${t('nights')})` : ''}
                        <div className="text-dash-muted">{formatDate(e.date)} · {ts(e.payment_method)}</div>
                      </div>
                      <span className="font-semibold text-dash-danger">{formatMoney(e.amount_etb)}</span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-dash-muted">{t('No expenses linked to this trip yet.')}</p>
                )}
              </div>
            )}

            {detailTab === 'packages' && (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {detailData.packages?.length ? (
                  detailData.packages.map((p) => (
                    <div key={p.id} className="flex items-center justify-between rounded-xl border border-dash-divider px-3 py-2 text-xs">
                      <div>
                        <span className="font-semibold text-dash-accentText">{p.package_code}</span> · {p.item_name} ({p.customer_name})
                        <div className="text-dash-muted">{formatDate(p.collection_date)} · {p.weight_kg} kg</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={p.status} />
                        <span className="font-semibold">{formatMoney(p.agreed_total_etb)}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-dash-muted">{t('No packages collected on this trip yet.')}</p>
                )}
              </div>
            )}

            {detailTab === 'inventory' && (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {detailData.inventory?.length ? (
                  detailData.inventory.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between rounded-xl border border-dash-divider px-3 py-2 text-xs">
                      <div>
                        <span className="font-semibold text-dash-accentText">{inv.sku}</span> · {inv.product_name}
                        <div className="text-dash-muted">
                          {t('Avail')}: {inv.quantity_available}/{inv.quantity_purchased} · {t('Landed')}: {formatMoney(inv.landed_unit_cost_etb)}
                        </div>
                      </div>
                      <StatusBadge status={inv.status} />
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-dash-muted">{t('No personal inventory purchased on this trip yet.')}</p>
                )}
              </div>
            )}

            {detailTab === 'exchanges' && (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {detailData.exchanges?.length ? (
                  detailData.exchanges.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between rounded-xl border border-dash-divider bg-dash-input px-3 py-2 text-xs">
                      <span>
                        {ex.source_account_name} ({formatMoney(ex.source_amount, ex.source_currency)}) →{' '}
                        <strong>{ex.target_account_name} ({formatMoney(ex.target_amount, ex.target_currency)})</strong>
                      </span>
                      <span className="text-dash-muted">
                        {t('Rate')}: {ex.effective_exchange_rate} · {t('Fee')}: {formatMoney(ex.fee_amount, ex.fee_currency)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-dash-muted">{t('No currency exchanges recorded for this trip.')}</p>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('Delete Trip')}
        message={t('Permanently delete {code} ({name}) and all linked records (expenses, packages, inventory, sales, and exchanges)? This cannot be undone.', {
          code: deleteTarget?.trip.trip_code || '',
          name: deleteTarget?.trip.name || '',
        })}
        confirmLabel={t('Delete Trip')}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        loading={saving}
      />
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl border border-dash-divider bg-dash-input p-3">
    <div className="text-[11px] text-dash-muted">{label}</div>
    <div className="mt-1 font-bold text-dash-text">{value}</div>
  </div>
);
