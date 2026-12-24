import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CreditCard,
  Headphones,
  Package,
  PackagePlus,
  Search,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { ShipmentProgressCard } from '../../components/dashboard/ShipmentProgressCard';
import {
  AnimatedNumber,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
} from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type { CustomerPayment, PackageItem } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

export const SenderHome: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    Promise.all([
      apiRequest<{ packages: PackageItem[] }>('/packages'),
      apiRequest<{ payments: CustomerPayment[] }>('/payments'),
    ])
      .then(([pRes, payRes]) => {
        setPackages(pRes.packages);
        setPayments(payRes.payments);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load shipments'))
      .finally(() => setLoading(false));
  }, []);

  if (loading && packages.length === 0) {
    return <LoadingState label={t('Loading Package Sender Portal...')} />;
  }

  const firstName = user?.full_name?.split(' ')[0] || user?.username || 'Sender';
  const filtered = packages.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      p.package_code.toLowerCase().includes(q) ||
      p.item_name.toLowerCase().includes(q) ||
      p.customer_name.toLowerCase().includes(q) ||
      p.status.toLowerCase().includes(q)
    );
  });

  const activePackages = packages.filter(
    (p) => p.status !== 'Delivered' && p.status !== 'Cancelled'
  );
  const pendingApprovalPackages = packages.filter(
    (p) => p.approval_status === 'pending_approval'
  );
  const inTransitCount = activePackages.length;
  const totalCharges = packages
    .filter((p) => p.status !== 'Cancelled')
    .reduce((acc, p) => acc + Number(p.agreed_total_etb || 0), 0);
  const totalPaid = payments.reduce((acc, pay) => acc + Number(pay.amount_etb || 0), 0);
  const outstandingETB = Math.max(0, totalCharges - totalPaid).toFixed(2);
  const currentShipment = activePackages[0] || packages[0];

  return (
    <div className="space-y-6">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6C72FF]/30 bg-[#3A36DB]/15 px-3 py-1 text-xs font-semibold text-dash-primaryText">
          {t('Package Sender Portal')}
        </span>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.02em] text-dash-text sm:text-[28px]">
          {t('Welcome, {name}', { name: firstName })}
        </h1>
        <p className="mt-1 text-[13px] text-dash-muted">
          {t('Track Dubai ↔ Ethiopia shipments, request pickups & review balances.')}
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {pendingApprovalPackages.length > 0 && (
        <Link
          to="/packages"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-dash-danger/35 bg-dash-danger/10 px-5 py-4 text-sm transition hover:border-dash-danger/60 hover:bg-dash-danger/15"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-dash-danger/20 text-dash-danger">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <div className="font-semibold text-dash-text">
                {t('Confirm Package Receipt ({count})', { count: pendingApprovalPackages.length })}
              </div>
              <div className="text-xs text-dash-muted">
                {t('Delivered package(s) linked to your account. Please confirm you received them or dispute any issue.')}
              </div>
            </div>
          </div>
          <span className="rounded-[8px] bg-[#3A36DB] px-3.5 py-2 text-xs font-semibold text-white">
            {t('Review Now →')}
          </span>
        </Link>
      )}

      {/* Quick Action Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <Link
          to="/packages"
          className="group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-indigo-500/40 bg-gradient-to-br from-indigo-500/15 via-dash-surface to-violet-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/75 hover:shadow-[0_10px_24px_rgba(99,102,241,0.2)]"
        >
          <div>
            <div className="text-sm font-semibold text-dash-text sm:text-base">
              {t('Track My Packages')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('Live transit status')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-[#3A36DB] to-[#7C3AED] text-white shadow-[0_4px_14px_rgba(58,54,219,0.4)] transition group-hover:scale-105">
              <Search className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/packages?new=1"
          className="dash-card group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-fuchsia-500/35 bg-gradient-to-br from-fuchsia-500/12 via-dash-surface to-pink-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-fuchsia-400/70 hover:shadow-[0_10px_24px_rgba(217,70,239,0.18)]"
        >
          <div>
            <div className="text-sm font-semibold text-dash-text sm:text-base">
              {t('Request Pickup')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('Schedule next trip')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-fuchsia-500 to-pink-500 text-white shadow-[0_4px_12px_rgba(217,70,239,0.35)] transition group-hover:scale-105">
              <PackagePlus className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/payments"
          className="dash-card group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-sky-500/35 bg-gradient-to-br from-sky-500/12 via-dash-surface to-cyan-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/70 hover:shadow-[0_10px_24px_rgba(14,165,233,0.18)]"
        >
          <div>
            <div className="text-sm font-semibold text-dash-text sm:text-base">
              {t('Payment Summary')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">ETB / USD / AED</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-[0_4px_12px_rgba(14,165,233,0.35)] transition group-hover:scale-105">
              <CreditCard className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/support"
          className="dash-card group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-dash-surface to-teal-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400/70 hover:shadow-[0_10px_24px_rgba(16,185,129,0.18)]"
        >
          <div>
            <div className="text-sm font-semibold text-dash-text sm:text-base">
              {t('Contact Support')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('Dubai & Ethiopia')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-[0_4px_12px_rgba(16,185,129,0.35)] transition group-hover:scale-105">
              <Headphones className="h-4 w-4" />
            </div>
          </div>
        </Link>
      </div>

      {/* 3 Status Summary Tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Card className="border-t-2 border-t-sky-400 bg-gradient-to-br from-sky-500/8 to-dash-surface p-4 sm:p-5">
          <div className="text-2xl font-bold tracking-[-0.03em] text-sky-400 sm:text-[30px]">
            <AnimatedNumber value={packages.length} />
          </div>
          <div className="mt-1.5 truncate text-xs font-medium text-dash-muted">{t('Shipments')}</div>
        </Card>
        <Card className="border-t-2 border-t-indigo-400 bg-gradient-to-br from-indigo-500/8 to-dash-surface p-4 sm:p-5">
          <div className="text-2xl font-bold tracking-[-0.03em] text-dash-primaryText sm:text-[30px]">
            <AnimatedNumber value={inTransitCount} />
          </div>
          <div className="mt-1.5 truncate text-xs font-medium text-dash-muted">{t('In Transit')}</div>
        </Card>
        <Card className="col-span-2 border-t-2 border-t-fuchsia-400 border-[#CB3CFF]/30 bg-gradient-to-br from-[#CB3CFF]/10 to-dash-surface p-4 sm:col-span-1 sm:p-5">
          <div className="truncate text-lg font-bold tabular-nums tracking-[-0.03em] text-dash-text sm:text-[26px]">
            {formatMoney(outstandingETB)}
          </div>
          <div className="mt-1.5 truncate text-xs font-medium text-dash-muted">{t('Balance')}</div>
        </Card>
      </div>

      {currentShipment && (
        <ShipmentProgressCard
          pkg={currentShipment}
          title={t('Current Shipment')}
          seeAllTo="/packages"
        />
      )}

      {/* Recent Shipments Feed */}
      <Card className="min-w-0 overflow-hidden p-5 sm:p-6">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[17px] font-medium text-dash-text">{t('Recent Shipments')}</h2>
            <p className="text-[13px] text-dash-muted">
              {t('Quick status overview for your packages')}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('Filter by code or item...')}
              className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2 pl-9 pr-3 text-xs text-dash-text"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={t('No shipments found')}
            description={t('Submit a pickup request or add a shipment to start tracking it here.')}
          />
        ) : (
          <div className="space-y-2.5">
            {filtered.slice(0, 6).map((p) => (
              <Link
                key={p.id}
                to="/packages"
                className="flex flex-col justify-between gap-2 rounded-xl border border-dash-border/70 bg-dash-input p-4 transition hover:border-[#6C72FF]/45 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-dash-border bg-dash-surface text-dash-primaryText">
                    <Package className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-dash-text">
                        ID: {p.package_code}
                      </span>
                      <StatusBadge status={p.status} />
                    </div>
                    <div className="mt-0.5 truncate text-sm font-medium text-dash-text">
                      {p.item_name}
                    </div>
                    <div className="text-xs tabular-nums text-dash-muted">
                      {p.collection_location_dubai || t('Dubai')} →{' '}
                      {p.delivery_location_ethiopia || t('Ethiopia')} ·{' '}
                      {formatDate(p.collection_date)}
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-sm font-bold tabular-nums text-dash-text">
                    {formatMoney(p.agreed_total_etb)}
                  </div>
                  <div className="text-[11px] tabular-nums text-dash-muted">{p.weight_kg} kg</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
