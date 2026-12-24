import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  PackagePlus,
  Plane,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest, resolveAssetUrl } from '../../api/client';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
} from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  PackageItem,
  PackageStatus,
  TripSummary,
} from '../../types';
import { getTripLabel, pickDefaultTripId } from '../../utils/accounts';
import { formatDate, formatMoney } from '../../utils/format';

const TRACKING_STAGES = [
  'Collected in Dubai',
  'In transit',
  'Arrived in Ethiopia',
  'Ready for delivery',
  'Delivered',
];

const SENDER_STATUS_OPTIONS: PackageStatus[] = [
  'Collected in Dubai',
  'In transit',
  'Arrived in Ethiopia',
  'Ready for delivery',
  'Delivered',
  'Cancelled',
];

interface SenderProductDraft {
  item_name: string;
  pricing_method: 'per_kg' | 'fixed';
  weight_kg: string;
  price_per_kg: string;
  fixed_price: string;
}

const createEmptySenderDraft = (): SenderProductDraft => ({
  item_name: '',
  pricing_method: 'per_kg',
  weight_kg: '2',
  price_per_kg: '1000',
  fixed_price: '0',
});

export const SenderPackagesPage: React.FC = () => {
  const { user } = useAuth();
  const { t, ts } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [tripFilter, setTripFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'warning'; text: string } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionBusyId, setActionBusyId] = useState('');
  const [rejectTarget, setRejectTarget] = useState<PackageItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [form, setForm] = useState({
    trip_id: '',
    items: [createEmptySenderDraft()],
    currency: 'ETB' as Currency,
    exchange_rate: '',
    collector_payment_method: 'Cash',
    collector_account_type: '',
    collector_account_id: '',
    collection_location_dubai: 'Deira, Dubai',
    delivery_location_ethiopia: 'Addis Ababa',
    collection_date: new Date().toISOString().slice(0, 10),
    receiver_name: user?.full_name || '',
    receiver_phone: user?.phone_number || '',
    notes: '',
  });

  const showToast = (type: 'success' | 'warning', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, tRes, bRes, caRes] = await Promise.all([
        apiRequest<{ packages: PackageItem[] }>('/packages'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
      ]);
      setPackages(pRes.packages);
      setTrips(tRes.trips);
      setBanks(bRes.bank_accounts);
      setCashes(caRes.cash_accounts);
      const activeTrips = tRes.trips.filter((tr) => tr.trip.status !== 'Completed');
      setForm((prev) => ({
        ...prev,
        trip_id:
          prev.trip_id && activeTrips.some((tr) => tr.trip.id === prev.trip_id)
            ? prev.trip_id
            : pickDefaultTripId(activeTrips),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load packages'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!loading && searchParams.get('new') === '1') {
      setModalOpen(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [loading, searchParams]);

  const updateSenderItem = (idx: number, patch: Partial<SenderProductDraft>) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const calcSenderItemTotal = (item: SenderProductDraft) =>
    item.pricing_method === 'per_kg'
      ? Number(item.weight_kg || 0) * Number(item.price_per_kg || 0)
      : Number(item.fixed_price || 0);

  const totalCollectorPayment = form.items.reduce(
    (sum, item) => sum + calcSenderItemTotal(item),
    0
  );

  const accountOptions = [
    ...cashes
      .filter((c) => c.currency === form.currency)
      .map((c) => ({ key: `cash:${c.id}`, label: `${c.name} (${c.current_balance} ${c.currency})` })),
    ...(form.currency === 'ETB'
      ? banks.map((b) => ({
          key: `bank:${b.id}`,
          label: `${b.account_name} (${b.current_balance} ETB)`,
        }))
      : []),
  ];

  const handleRequestPickup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      const payload: Record<string, unknown> = {
        trip_id: form.trip_id,
        items: form.items.map((item) => ({
          item_name: item.item_name,
          pricing_method: item.pricing_method,
          weight_kg: item.weight_kg,
          price_per_kg: item.price_per_kg,
          fixed_price: item.fixed_price,
        })),
        currency: form.currency,
        exchange_rate: form.exchange_rate,
        record_collector_expense: true,
        collector_payment_method: form.collector_payment_method,
        collector_account_type: form.collector_account_type,
        collector_account_id: form.collector_account_id,
        collection_location_dubai: form.collection_location_dubai,
        delivery_location_ethiopia: form.delivery_location_ethiopia,
        collection_date: form.collection_date,
        notes: form.notes || 'Pickup requested from Package Sender Portal',
        new_customer: {
          full_name: form.receiver_name || user?.full_name || 'Sender Customer',
          phone_number: form.receiver_phone || user?.phone_number || '+251900000000',
          email: user?.email || '',
          delivery_address: form.delivery_location_ethiopia,
          location: form.delivery_location_ethiopia,
        },
      };

      const paidAmountLabel = formatMoney(totalCollectorPayment.toFixed(2), form.currency);
      await apiRequest('/packages', { method: 'POST', body: JSON.stringify(payload) });
      setModalOpen(false);
      setForm((prev) => ({
        ...prev,
        items: [createEmptySenderDraft()],
        exchange_rate: '',
        notes: '',
      }));
      await loadData();
      window.dispatchEvent(new Event('shanta:packages-updated'));
      showToast(
        'success',
        t('Shipment sent and {amount} paid to collector recorded as an expense.', {
          amount: paidAmountLabel,
        })
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to submit pickup request'));
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (pkg: PackageItem) => {
    const previous = packages;
    setError('');
    setActionBusyId(pkg.id);
    // Optimistic UI update
    setPackages((curr) =>
      curr.map((item) =>
        item.id === pkg.id
          ? {
              ...item,
              approval_status: 'approved',
              status: 'Delivered',
              approved_at: new Date().toISOString(),
              rejection_reason: '',
            }
          : item
      )
    );
    try {
      const res = await apiRequest<{ package: PackageItem }>(`/packages/${pkg.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setPackages((curr) => curr.map((item) => (item.id === pkg.id ? res.package : item)));
      window.dispatchEvent(new Event('shanta:packages-updated'));
      showToast('success', t('Confirmed receipt of package {code}.', { code: pkg.package_code }));
    } catch (err) {
      setPackages(previous);
      setError(err instanceof Error ? err.message : t('Failed to approve package'));
    } finally {
      setActionBusyId('');
    }
  };

  const handleStatusChange = async (pkg: PackageItem, nextStatus: PackageStatus) => {
    if (nextStatus === pkg.status) return;
    if (nextStatus === 'Delivered') {
      await handleApprove(pkg);
      return;
    }
    const previous = packages;
    setError('');
    setActionBusyId(pkg.id);
    setPackages((curr) =>
      curr.map((item) => (item.id === pkg.id ? { ...item, status: nextStatus } : item))
    );
    try {
      const res = await apiRequest<{ package: PackageItem }>(`/packages/${pkg.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setPackages((curr) => curr.map((item) => (item.id === pkg.id ? res.package : item)));
      window.dispatchEvent(new Event('shanta:packages-updated'));
      showToast(
        'success',
        t('Updated status for {code} to {status}.', {
          code: pkg.package_code,
          status: ts(nextStatus),
        })
      );
    } catch (err) {
      setPackages(previous);
      setError(err instanceof Error ? err.message : t('Failed to update status'));
    } finally {
      setActionBusyId('');
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const target = rejectTarget;
    const reason = rejectReason.trim();
    const previous = packages;
    setError('');
    setActionBusyId(target.id);
    setRejectTarget(null);
    setRejectReason('');
    // Optimistic UI update
    setPackages((curr) =>
      curr.map((item) =>
        item.id === target.id
          ? {
              ...item,
              approval_status: 'rejected',
              status: 'Delivered',
              rejection_reason: reason,
            }
          : item
      )
    );
    try {
      const res = await apiRequest<{ package: PackageItem }>(`/packages/${target.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setPackages((curr) => curr.map((item) => (item.id === target.id ? res.package : item)));
      window.dispatchEvent(new Event('shanta:packages-updated'));
      showToast('warning', t('Receipt dispute logged for {code} and flagged for review.', { code: target.package_code }));
    } catch (err) {
      setPackages(previous);
      setError(err instanceof Error ? err.message : t('Failed to reject package'));
    } finally {
      setActionBusyId('');
    }
  };

  const pendingApprovals = packages.filter((p) => p.approval_status === 'pending_approval');

  const tripOptions = Array.from(
    new Map(
      packages.map((p) => [
        p.trip_id,
        p.trip_code && p.trip_name
          ? `${p.trip_code} — ${p.trip_name}`
          : getTripLabel(trips, p.trip_id),
      ])
    ).entries()
  );

  const filtered = packages.filter((p) => {
    if (p.approval_status === 'pending_approval' && statusFilter !== 'Pending Receipt') {
      return false;
    }
    if (tripFilter && p.trip_id !== tripFilter) return false;
    if (statusFilter === 'Pending Receipt') {
      if (p.approval_status !== 'pending_approval') return false;
    } else if (statusFilter === 'Rejected') {
      if (p.approval_status !== 'rejected') return false;
    } else if (statusFilter && p.status !== statusFilter) {
      return false;
    }
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.package_code.toLowerCase().includes(q) ||
      p.item_name.toLowerCase().includes(q) ||
      p.customer_name.toLowerCase().includes(q) ||
      p.status.toLowerCase().includes(q)
    );
  });

  const renderTripLabel = (p: PackageItem) =>
    p.trip_code && p.trip_name ? `${p.trip_code} — ${p.trip_name}` : t(getTripLabel(trips, p.trip_id));

  if (loading && packages.length === 0) return <LoadingState label={t('Loading shipment tracker...')} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-extrabold text-dash-text">{t('Track & Request Shipments')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Track Dubai ↔ Ethiopia shipments, confirm package receipt on delivery, or request a pickup')}
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)} className="min-h-[48px] w-full sm:w-auto">
          <PackagePlus className="h-5 w-5" /> {t('Request Pickup / New Shipment')}
        </Button>
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-sm ${
            toast.type === 'success'
              ? 'border-[#14CA74]/30 bg-[#05C168]/15 text-dash-success'
              : 'border-amber-400/30 bg-amber-400/15 text-dash-warning'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-dash-success" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-dash-warning" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            {t('Dismiss')}
          </button>
        </div>
      )}

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {/* Pending Approval Action Cards (above main package list) */}
      {pendingApprovals.length > 0 && (
        <div className="space-y-3 rounded-2xl border-2 border-[#FF5A65]/35 bg-gradient-to-br from-[#3A36DB]/15 to-dash-surface p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3A36DB] text-white">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-dash-text">
                  {t('Confirm Package Receipt ({count})', { count: pendingApprovals.length })}
                </h2>
                <p className="text-xs text-dash-muted">
                  {t('Delivered package(s) linked to your account. Please confirm you received them or dispute any issue.')}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {pendingApprovals.map((p) => (
              <Card key={p.id} className="border-[#FF5A65]/35 p-4 sm:p-5">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-dash-primaryText">
                        {p.package_code}
                      </span>
                      <StatusBadge status={p.status} />
                      <span className="inline-flex items-center gap-1 rounded-full bg-dash-input px-2.5 py-0.5 text-[11px] font-semibold text-dash-muted">
                        <Plane className="h-3 w-3 text-dash-primaryText" />
                        {renderTripLabel(p)}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-extrabold text-dash-text">{p.item_name}</h3>
                      {p.description && (
                        <p className="mt-0.5 text-xs text-dash-muted">{p.description}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-dash-muted">
                      <span>
                        {t('Weight')}: <strong className="text-dash-text">{p.weight_kg} kg</strong>
                      </span>
                      <span>
                        {t('Agreed Fee')}:{' '}
                        <strong className="text-dash-text">
                          {formatMoney(p.agreed_total_etb)}
                        </strong>
                      </span>
                      <span>
                        {t('Route')}:{' '}
                        <strong className="text-dash-text">
                          {p.collection_location_dubai || t('Dubai')} →{' '}
                          {p.delivery_location_ethiopia || t('Ethiopia')}
                        </strong>
                      </span>
                      <span>{t('Collected')}: {formatDate(p.collection_date)}</span>
                    </div>

                    {p.notes && (
                      <div className="rounded-xl bg-dash-input px-3 py-1.5 text-xs text-dash-muted">
                        {t('Note')}: {p.notes}
                      </div>
                    )}

                    {p.photos?.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {p.photos.map((src, i) => (
                          <a key={i} href={resolveAssetUrl(src)} target="_blank" rel="noreferrer">
                            <img
                              src={resolveAssetUrl(src)}
                              alt={p.item_name}
                              className="h-16 w-16 rounded-xl border border-dash-border object-cover transition hover:scale-105"
                            />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col gap-2 sm:flex-row lg:flex-col">
                    <Button
                      onClick={() => handleApprove(p)}
                      disabled={actionBusyId === p.id}
                      className="min-h-[44px]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {actionBusyId === p.id ? t('Confirming...') : t('Approve / Received')}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setRejectTarget(p);
                        setRejectReason('');
                      }}
                      disabled={actionBusyId === p.id}
                      className="min-h-[44px] border-[#FF5A65]/30 text-dash-danger hover:bg-[#FF5A65]/15"
                    >
                      <XCircle className="h-4 w-4" /> {t('Dispute / Not Received')}
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Track by package ID, item, status...')}
              className="w-full rounded-xl border border-dash-border bg-dash-input py-2 pl-10 pr-3 text-sm text-dash-text"
            />
          </div>
          <select
            value={tripFilter}
            onChange={(e) => setTripFilter(e.target.value)}
            className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
          >
            <option value="">{t('All Trips')}</option>
            {tripOptions.map(([id, label]) => (
              <option key={id} value={id}>
                {t(label)}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
          >
            <option value="">{t('All Statuses')}</option>
            <option value="Pending Receipt">{t('Awaiting Receipt Confirmation')}</option>
            <option value="Rejected">{t('Disputed / Not Received')}</option>
            {TRACKING_STAGES.map((st) => (
              <option key={st} value={st}>
                {ts(st)}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title={t('No shipments found')}
          description={
            pendingApprovals.length > 0
              ? t('Your pending packages are shown in the Pending Approval section above.')
              : t('No matching packages yet. Tap Request Pickup / New Shipment above to schedule one.')
          }
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((p) => {
            const stageIdx = TRACKING_STAGES.indexOf(p.status);
            return (
              <Card key={p.id} className="p-4 sm:p-6">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Package className="h-4 w-4 text-dash-primaryText" />
                      <span className="font-mono text-xs font-bold text-dash-primaryText">
                        {p.package_code}
                      </span>
                      <StatusBadge status={p.status} />
                      {p.approval_status === 'approved' && (
                        <span className="rounded-full bg-[#05C168]/15 px-2 py-0.5 text-[11px] font-semibold text-dash-success">
                          {t('Receipt Confirmed')}
                        </span>
                      )}
                      {p.approval_status === 'rejected' && (
                        <span className="rounded-full bg-[#FF5A65]/15 px-2 py-0.5 text-[11px] font-semibold text-dash-danger">
                          {t('Disputed / Rejected')}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-base font-bold text-dash-text">{p.item_name}</h3>
                    <p className="text-xs text-dash-muted">
                      {renderTripLabel(p)} · {p.collection_location_dubai || t('Dubai')} →{' '}
                      {p.delivery_location_ethiopia || t('Ethiopia')} · {t('Collected')}{' '}
                      {formatDate(p.collection_date)}
                    </p>
                    {p.approval_status === 'rejected' && p.rejection_reason && (
                      <div className="mt-2 rounded-xl border border-[#FF5A65]/30 bg-[#FF5A65]/15 px-3 py-1.5 text-xs text-dash-danger">
                        <strong>{t('Dispute Reason')}:</strong> {p.rejection_reason}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-start gap-2 sm:items-end">
                    <div className="text-left sm:text-right">
                      <div className="text-lg font-extrabold text-dash-text">
                        {formatMoney(p.agreed_total_etb)}
                      </div>
                      <div className="text-xs text-dash-muted">
                        {p.weight_kg} kg ({p.currency})
                      </div>
                    </div>
                    {p.status !== 'Delivered' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                          {t('Status')}:
                        </label>
                        <select
                          aria-label={t('Status')}
                          value={p.status}
                          disabled={actionBusyId === p.id}
                          onChange={(e) => handleStatusChange(p, e.target.value as PackageStatus)}
                          className="min-h-[36px] rounded-xl border border-dash-border bg-dash-input px-2.5 py-1.5 text-xs font-medium text-dash-text disabled:opacity-60"
                        >
                          {p.status === 'Pending Sender Approval' && (
                            <option value="Pending Sender Approval">
                              {ts('Pending Sender Approval')}
                            </option>
                          )}
                          {SENDER_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {ts(st)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {p.status !== 'Cancelled' &&
                      p.approval_status !== 'approved' && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => handleApprove(p)}
                            disabled={actionBusyId === p.id}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {actionBusyId === p.id ? t('Confirming...') : t('Approve / Received')}
                          </Button>
                          {p.status === 'Delivered' && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setRejectTarget(p);
                                setRejectReason('');
                              }}
                              disabled={actionBusyId === p.id}
                              className="border-[#FF5A65]/30 text-dash-danger hover:bg-[#FF5A65]/15"
                            >
                              <XCircle className="h-3.5 w-3.5" /> {t('Dispute')}
                            </Button>
                          )}
                        </div>
                      )}
                  </div>
                </div>

                {p.photos?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {p.photos.slice(0, 4).map((src, i) => (
                      <a key={i} href={resolveAssetUrl(src)} target="_blank" rel="noreferrer">
                        <img
                          src={resolveAssetUrl(src)}
                          alt={p.item_name}
                          className="h-12 w-12 rounded-xl border border-dash-border object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}

                {p.status !== 'Cancelled' && p.status !== 'Pending Sender Approval' && (
                  <div className="mt-4 grid grid-cols-5 gap-1.5">
                    {TRACKING_STAGES.map((stage, idx) => {
                      const done = stageIdx >= idx;
                      return (
                        <div key={stage} className="text-center">
                          <div
                            className={`h-2 rounded-full ${
                              done
                                ? 'bg-gradient-to-r from-[#3A36DB] to-[#6C72FF]'
                                : 'bg-dash-divider'
                            }`}
                          />
                          <div className="mt-1 hidden truncate text-[10px] font-medium text-dash-muted sm:block">
                            {ts(stage)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Reject / Dispute Reason Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={rejectTarget ? `${t('Dispute / Reject')} ${rejectTarget.package_code}` : t('Dispute Package')}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRejectSubmit} className="space-y-4">
          <p className="text-xs text-dash-muted">
            {t('Flag {item} for picker and admin review. You can optionally explain what looks incorrect (e.g. wrong weight, fee, or item).', {
              item: rejectTarget?.item_name || '',
            })}
          </p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-dash-muted">
              {t('Reason / Note (optional)')}
            </label>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={t('e.g. Weight should be 2.5 kg, or wrong item listed...')}
              className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm text-dash-text"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" variant="danger">
              {t('Submit Dispute / Reject')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Request Pickup Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('Request Pickup / New Shipment')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleRequestPickup} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Select Trip *')}</label>
            <select
              required
              value={form.trip_id}
              onChange={(e) => setForm({ ...form, trip_id: e.target.value })}
              className="w-full rounded-2xl border border-dash-border px-3 py-2.5 text-sm"
            >
              <option value="">{t('Choose upcoming or active trip...')}</option>
              {trips
                .filter((tItem) => tItem.trip.status !== 'Completed')
                .map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>
                    {tItem.trip.trip_code} — {tItem.trip.name} ({ts(tItem.trip.status)})
                  </option>
                ))}
            </select>
            {trips.filter((tItem) => tItem.trip.status !== 'Completed').length === 0 && (
              <p className="mt-1 text-xs text-dash-warning">
                {t('No active or upcoming trips are open right now. Please contact support to schedule a pickup.')}
              </p>
            )}
          </div>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-dash-muted">
                {t('Products')} ({form.items.length}) *
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    items: [...prev.items, createEmptySenderDraft()],
                  }))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-dash-border bg-dash-input px-2.5 py-1 text-xs font-bold text-dash-primaryText hover:bg-[#3A36DB]/20"
              >
                <Plus className="h-3.5 w-3.5" /> {t('Add Product')}
              </button>
            </div>
            {form.items.map((item, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-2xl border border-dash-border bg-dash-input p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-dash-text">{t('Product')} #{idx + 1}</span>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[#3A36DB]/15 px-2.5 py-0.5 text-xs font-bold text-dash-primaryText">
                      {formatMoney(calcSenderItemTotal(item).toFixed(2), form.currency)}
                    </span>
                    {form.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            items: prev.items.filter((_, i) => i !== idx),
                          }))
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-dash-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {t('Remove')}
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    value={item.item_name}
                    onChange={(e) => updateSenderItem(idx, { item_name: e.target.value })}
                    placeholder={t('Item name (e.g. Laptop)')}
                    className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={item.weight_kg}
                    onChange={(e) => updateSenderItem(idx, { weight_kg: e.target.value })}
                    placeholder={t('Weight kg')}
                    className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                  />
                  <select
                    aria-label={t('Pricing Method *')}
                    value={item.pricing_method}
                    onChange={(e) =>
                      updateSenderItem(idx, {
                        pricing_method: e.target.value as 'per_kg' | 'fixed',
                      })
                    }
                    className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                  >
                    <option value="per_kg">{t('Per Kilogram (Weight × Rate)')}</option>
                    <option value="fixed">{t('Fixed Price')}</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={item.pricing_method === 'per_kg' ? item.price_per_kg : item.fixed_price}
                    onChange={(e) =>
                      item.pricing_method === 'per_kg'
                        ? updateSenderItem(idx, { price_per_kg: e.target.value })
                        : updateSenderItem(idx, { fixed_price: e.target.value })
                    }
                    placeholder={
                      item.pricing_method === 'per_kg'
                        ? t('Price per kg *')
                        : t('Agreed Fixed Price *')
                    }
                    className="rounded-xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-3 rounded-2xl border border-[#6C72FF]/30 bg-[#3A36DB]/10 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-dash-text">
                  {t('Collector Payment (Recorded as Expense)')}
                </div>
                <p className="text-[11px] text-dash-muted">
                  {t(
                    'Amount paid to the collector for this shipment will be automatically recorded as a Delivery expense.'
                  )}
                </p>
              </div>
              <span className="rounded-full bg-[#3A36DB] px-3 py-1 text-xs font-bold text-white tabular-nums">
                {formatMoney(totalCollectorPayment.toFixed(2), form.currency)}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">
                  {t('Currency')}
                </label>
                <select
                  value={form.currency}
                  onChange={(e) => {
                    const cur = e.target.value as Currency;
                    setForm({
                      ...form,
                      currency: cur,
                      collector_account_type: '',
                      collector_account_id: '',
                    });
                  }}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                >
                  <option value="ETB">ETB</option>
                  <option value="USD">USD</option>
                  <option value="AED">AED</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">
                  {t('Payment Method')}
                </label>
                <select
                  value={form.collector_payment_method}
                  onChange={(e) => {
                    setForm({
                      ...form,
                      collector_payment_method: e.target.value,
                    });
                  }}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                >
                  <option value="Cash">{t('Cash')}</option>
                  <option value="Bank Transfer">{t('Bank Transfer')}</option>
                  <option value="Telebirr">{t('Telebirr')}</option>
                  <option value="Other">{t('Other')}</option>
                </select>
              </div>
              {form.currency !== 'ETB' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-dash-muted">
                    {t('Exchange Rate to ETB (optional)')}
                  </label>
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
              <div className={form.currency === 'ETB' ? 'sm:col-span-2' : ''}>
                <label className="mb-1 block text-xs font-semibold text-dash-muted">
                  {t('Pay From Account (optional)')}
                </label>
                <select
                  value={
                    form.collector_account_id
                      ? `${form.collector_account_type}:${form.collector_account_id}`
                      : ''
                  }
                  onChange={(e) => {
                    if (!e.target.value) {
                      setForm({ ...form, collector_account_type: '', collector_account_id: '' });
                      return;
                    }
                    const [acctType, id] = e.target.value.split(':');
                    setForm({
                      ...form,
                      collector_account_type: acctType,
                      collector_account_id: id,
                      collector_payment_method: acctType === 'bank' ? 'Bank Transfer' : 'Cash',
                    });
                  }}
                  className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
                >
                  <option value="">{t('Record only (do not deduct wallet)')}</option>
                  {accountOptions.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Dubai Pickup Location')}
              </label>
              <input
                value={form.collection_location_dubai}
                onChange={(e) => setForm({ ...form, collection_location_dubai: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">
                {t('Ethiopia Delivery City')}
              </label>
              <input
                value={form.delivery_location_ethiopia}
                onChange={(e) => setForm({ ...form, delivery_location_ethiopia: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2.5 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Receiver Name')}</label>
              <input
                value={form.receiver_name}
                onChange={(e) => setForm({ ...form, receiver_name: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Phone Number')}</label>
              <input
                value={form.receiver_phone}
                onChange={(e) => setForm({ ...form, receiver_phone: e.target.value })}
                placeholder="+251..."
                className="w-full rounded-2xl border border-dash-border px-3 py-2.5 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-dash-muted">{t('Notes')}</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder={t('Pickup instructions or item notes...')}
              className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={saving} className="min-h-[48px]">
              {saving ? t('Submitting...') : t('Submit Shipment Request')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
