import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardList,
  Package,
  PackageCheck,
  PackagePlus,
  Plane,
  Receipt,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { BusinessOverviewSections } from '../../components/dashboard/BusinessOverviewSections';
import { ShipmentProgressCard } from '../../components/dashboard/ShipmentProgressCard';
import {
  AnimatedNumber,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  TrendBadge,
} from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type { PackageItem, TripSummary } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

export const PickerHome: React.FC = () => {
  const { user } = useAuth();
  const { t, ts } = useLanguage();
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [pRes, tRes] = await Promise.all([
        apiRequest<{ packages: PackageItem[] }>('/packages'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
      ]);
      setPackages(pRes.packages);
      setTrips(tRes.trips);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load picker workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  if (loading && packages.length === 0) {
    return <LoadingState label={t('Loading Package Picker Portal...')} />;
  }

  const firstName = user?.full_name?.split(' ')[0] || user?.username || 'Picker';
  const activeTrip = trips.find((tr) => tr.trip.status === 'Ongoing') || trips[0];

  const activePackages = packages.filter(
    (p) => p.status !== 'Delivered' && p.status !== 'Cancelled'
  );
  const readyForDelivery = packages.filter((p) => p.status === 'Ready for delivery');
  const deliveredCount = packages.filter((p) => p.status === 'Delivered').length;
  const featuredPackage = activePackages[0] || packages[0];

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-[1fr_auto]">
      <div className="order-1 min-w-0 sm:order-1 sm:col-span-1">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6C72FF]/30 bg-[#3A36DB]/15 px-3 py-1 text-xs font-semibold text-dash-primaryText">
          {t('Package Picker Portal')}
        </span>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.02em] text-dash-text sm:text-[28px]">
          {t('Hello, {name}', { name: firstName })}
        </h1>
        <p className="mt-1 text-[13px] text-dash-muted">
          {t('Collect in Dubai, manage transit & confirm Ethiopia deliveries.')}
        </p>
      </div>

      {activeTrip && (
        <Link
          to={`/trips?id=${activeTrip.trip.id}`}
          className="dash-card order-4 flex min-w-0 items-center gap-3 rounded-[14px] px-4 py-3 transition-all duration-200 hover:border-[#6C72FF]/45 hover:bg-dash-surfaceAlt sm:order-2 sm:col-span-1 sm:self-end"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#3A36DB] to-[#6C72FF] text-white">
            <Plane className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-dash-text">
              {activeTrip.trip.trip_code} · {activeTrip.trip.name}
            </div>
            <div className="text-[11px] text-dash-muted">
              {ts(activeTrip.trip.status)}
            </div>
          </div>
        </Link>
      )}

      {error && (
        <div className="order-2 min-w-0 sm:order-3 sm:col-span-2">
          <ErrorBanner message={error} onDismiss={() => setError('')} />
        </div>
      )}

      <div className="order-3 grid min-w-0 grid-cols-2 gap-3.5 sm:order-5 sm:col-span-2 lg:grid-cols-4">
        <Link
          to="/packages?new=1"
          className="group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-indigo-500/40 bg-gradient-to-br from-indigo-500/15 via-dash-surface to-violet-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/75 hover:shadow-[0_10px_24px_rgba(99,102,241,0.2)]"
        >
          <div>
            <div className="text-sm font-semibold leading-tight text-dash-text sm:text-base">
              {t('Collect Package')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('New Dubai pickup')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-[#3A36DB] to-[#7C3AED] text-white shadow-[0_4px_14px_rgba(58,54,219,0.4)] transition group-hover:scale-105">
              <PackagePlus className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/packages?deliver=1"
          className="dash-card group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-dash-surface to-teal-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400/70 hover:shadow-[0_10px_24px_rgba(16,185,129,0.18)]"
        >
          <div>
            <div className="text-sm font-semibold leading-tight text-dash-text sm:text-base">
              {t('Mark Delivered')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('Confirm handoff')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-[0_4px_12px_rgba(16,185,129,0.35)] transition group-hover:scale-105">
              <PackageCheck className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/expenses?new=1"
          className="dash-card group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-fuchsia-500/35 bg-gradient-to-br from-fuchsia-500/12 via-dash-surface to-rose-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-fuchsia-400/70 hover:shadow-[0_10px_24px_rgba(217,70,239,0.18)]"
        >
          <div>
            <div className="text-sm font-semibold leading-tight text-dash-text sm:text-base">
              {t('Log Trip Expense')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('Travel & receipts')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-fuchsia-500 to-rose-500 text-white shadow-[0_4px_12px_rgba(217,70,239,0.35)] transition group-hover:scale-105">
              <Receipt className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/packages?active=1"
          className="dash-card group flex min-h-[100px] flex-col justify-between rounded-[14px] border border-sky-500/35 bg-gradient-to-br from-sky-500/12 via-dash-surface to-cyan-500/10 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-400/70 hover:shadow-[0_10px_24px_rgba(14,165,233,0.18)]"
        >
          <div>
            <div className="text-sm font-semibold leading-tight text-dash-text sm:text-base">
              {t('My Active Packages')}
            </div>
            <div className="mt-0.5 text-[12px] text-dash-muted">{t('Pending pickups')}</div>
          </div>
          <div className="mt-2 flex justify-end">
            <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-[0_4px_12px_rgba(14,165,233,0.35)] transition group-hover:scale-105">
              <ClipboardList className="h-4 w-4" />
            </div>
          </div>
        </Link>
      </div>

      <div className="order-5 grid min-w-0 grid-cols-2 gap-3 sm:order-4 sm:col-span-2 sm:grid-cols-3 sm:gap-4">
        <Card className="border-t-2 border-t-sky-400 bg-gradient-to-br from-sky-500/8 to-dash-surface p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-2xl font-bold tracking-[-0.03em] text-sky-400 sm:text-[30px]">
              <AnimatedNumber value={activePackages.length} />
            </div>
            <TrendBadge value={t('Live')} direction="up" className="hidden sm:inline-flex" />
          </div>
          <div className="mt-1.5 truncate text-xs font-medium text-dash-muted">{t('In Transit')}</div>
        </Card>
        <Card className="border-t-2 border-t-fuchsia-400 border-[#CB3CFF]/30 bg-gradient-to-br from-[#CB3CFF]/10 to-dash-surface p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-2xl font-bold tracking-[-0.03em] text-dash-accentText sm:text-[30px]">
              <AnimatedNumber value={readyForDelivery.length} />
            </div>
            <TrendBadge value={t('Ready')} direction="up" className="hidden sm:inline-flex" />
          </div>
          <div className="mt-1.5 truncate text-xs font-medium text-dash-muted">
            {t('Ready Delivery')}
          </div>
        </Card>
        <Card className="col-span-2 border-t-2 border-t-emerald-400 bg-gradient-to-br from-emerald-500/8 to-dash-surface p-4 sm:col-span-1 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-2xl font-bold tracking-[-0.03em] text-dash-success sm:text-[30px]">
              <AnimatedNumber value={deliveredCount} />
            </div>
            <TrendBadge value={t('Done')} direction="up" className="hidden sm:inline-flex" />
          </div>
          <div className="mt-1.5 truncate text-xs font-medium text-dash-muted">{t('Delivered')}</div>
        </Card>
      </div>

      {featuredPackage && (
        <div className="order-6 min-w-0 sm:order-7 sm:col-span-2">
          <ShipmentProgressCard
            pkg={featuredPackage}
            title={t('Current Shipment')}
            seeAllTo="/packages"
            actionSlot={
              featuredPackage.status !== 'Delivered' && featuredPackage.status !== 'Cancelled' ? (
                <Link to={`/packages?deliver=${featuredPackage.id}`}>
                  <Button size="sm">
                    <CheckCircle2 className="h-3.5 w-3.5" /> {t('Update')}
                  </Button>
                </Link>
              ) : undefined
            }
          />
        </div>
      )}

      <div className="order-7 min-w-0 sm:order-6 sm:col-span-2">
        <BusinessOverviewSections showFilters />
      </div>

      <div className="order-8 min-w-0 space-y-3 sm:order-8 sm:col-span-2">
        <div className="flex items-center justify-between px-0.5">
          <div>
            <h2 className="text-[17px] font-medium text-dash-text">
              {t('Pending Packages Queue')}
            </h2>
            <p className="text-[13px] text-dash-muted">
              {t('Tap any item to update transit status or deliver')}
            </p>
          </div>
          <Link to="/packages" className="text-xs font-semibold text-dash-primaryText hover:underline">
            {t('See All →')}
          </Link>
        </div>

        <Card className="min-w-0 overflow-hidden">
          {activePackages.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title={t('All caught up!')}
                description={t('No pending pickups or deliveries right now. Tap Collect Package above to add a new shipment.')}
              />
            </div>
          ) : (
            <div className="divide-y divide-dash-divider">
              {activePackages.slice(0, 8).map((p) => (
                <div
                  key={p.id}
                  className="dash-row-hover flex flex-col justify-between gap-3 p-4 transition sm:flex-row sm:items-center sm:px-6"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-dash-border bg-dash-surfaceAlt text-dash-primaryText">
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
                        {p.item_name} — {p.customer_name}
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-dash-muted">
                        {p.collection_location_dubai || t('Dubai')} →{' '}
                        {p.delivery_location_ethiopia || t('Ethiopia')} ·{' '}
                        {formatDate(p.collection_date)} ·{' '}
                        <strong className="text-dash-text">{formatMoney(p.agreed_total_etb)}</strong>
                      </div>
                    </div>
                  </div>

                  <Link to={`/packages?deliver=${p.id}`} className="shrink-0">
                    <Button size="md" className="min-h-[40px] w-full sm:w-auto">
                      <CheckCircle2 className="h-4 w-4" /> {t('Update / Deliver')}
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
