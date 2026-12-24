import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronUp,
  CreditCard,
  DollarSign,
  Package,
  Plane,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import {
  AnimatedNumber,
  Card,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  TrendBadge,
} from '../ui/Primitives';
import type { DashboardData, TripSummary } from '../../types';
import { pickLatestTripId } from '../../utils/accounts';
import { formatDate, formatMoney } from '../../utils/format';

const DONUT_COLORS = ['#6C72FF', '#CB3CFF', '#3A36DB', '#14CA74', '#8951FF', '#FF5A65'];

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
}

const GlassTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}> = ({ active, payload, label }) => {
  const { t } = useLanguage();
  if (!active || !payload?.length) return null;
  return (
    <div className="dash-glass rounded-xl border px-3.5 py-2.5 shadow-glass">
      {label && <div className="mb-1.5 text-xs font-semibold text-dash-text">{label}</div>}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-dash-muted">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || '#6C72FF' }}
              />
              {entry.name ? t(entry.name) : ''}
            </span>
            <span className="font-bold tabular-nums text-dash-text">
              {Number(entry.value || 0).toLocaleString()} ETB
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const BusinessOverviewSections: React.FC<{
  showFilters?: boolean;
  defaultShowCharts?: boolean;
  hideChartToggle?: boolean;
}> = ({ showFilters = true, defaultShowCharts = false, hideChartToggle = false }) => {
  const { isLight } = useTheme();
  const { t } = useLanguage();
  const [data, setData] = useState<DashboardData | null>(null);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [selectedTrip, setSelectedTrip] = useState('');
  const tripDefaultAppliedRef = useRef(false);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [timeRange, setTimeRange] = useState<'Year' | 'Month' | 'Week' | 'Day'>('Month');
  const [activityFilter, setActivityFilter] = useState<
    'all' | 'package_service' | 'personal_product'
  >('all');
  const [showMoreCharts, setShowMoreCharts] = useState(defaultShowCharts);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const axisTickColor = isLight ? '#64748B' : '#AEB9E1';
  const gridStrokeColor = isLight ? 'rgba(100, 116, 139, 0.14)' : 'rgba(174, 185, 225, 0.1)';
  const donutStrokeColor = isLight ? '#FFFFFF' : '#0B1739';
  const gaugeTrackColor = isLight ? '#E2E8F0' : '#1A233A';
  const cursorFill = isLight ? 'rgba(58, 54, 219, 0.04)' : 'rgba(255, 255, 255, 0.03)';

  const loadData = async () => {
    setLoading(true);
    setError('');
    let transitioning = false;
    try {
      if (!tripDefaultAppliedRef.current) {
        const tripRes = await apiRequest<{ trips: TripSummary[] }>('/trips');
        setTrips(tripRes.trips);
        tripDefaultAppliedRef.current = true;
        const latestTripId = pickLatestTripId(tripRes.trips);
        if (latestTripId) {
          transitioning = true;
          setSelectedTrip(latestTripId);
          return;
        }
      }

      const params = new URLSearchParams();
      if (selectedTrip) params.set('trip_id', selectedTrip);
      if (selectedMonth) params.set('month', selectedMonth);
      if (selectedYear) params.set('year', selectedYear);
      if (activityFilter !== 'all') params.set('activity', activityFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const [dash, tripRes] = await Promise.all([
        apiRequest<DashboardData>(`/dashboard${qs}`),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
      ]);
      setData(dash);
      setTrips(tripRes.trips);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load financial summary');
    } finally {
      if (!transitioning) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedTrip, selectedMonth, selectedYear, activityFilter]);

  if (loading && !data) return <LoadingState label={t('Loading business metrics...')} />;

  const top = data?.top_kpis;
  const bal = data?.balances;
  const pkg = data?.package_delivery_business;
  const prod = data?.personal_product_business;
  const overall = data?.overall_business;

  const monthlyData = (data?.charts.monthly_series || []).map((m) => ({
    month: m.month,
    Revenue: Number(m.revenue_etb),
    Expenses: Number(m.expense_etb),
    Profit: Number(m.profit_etb),
  }));

  const expenseCategories = data?.charts.expenses_by_category || [];
  const totalCategoryExpenses = expenseCategories.reduce(
    (sum, item) => sum + Number(item.amount_etb || 0),
    0
  );

  const collectedCount = pkg?.packages_collected ?? 0;
  const deliveredCount = pkg?.packages_delivered ?? 0;
  const deliveryRate = collectedCount > 0 ? Math.round((deliveredCount / collectedCount) * 100) : 0;

  const pkgRev = Number(pkg?.total_service_charges_earned || 0);
  const prodRev = Number(prod?.total_sales_revenue || 0);
  const totalMixRev = pkgRev + prodRev;
  const pkgSharePct = totalMixRev > 0 ? Math.round((pkgRev / totalMixRev) * 100) : 0;
  const prodSharePct = totalMixRev > 0 ? 100 - pkgSharePct : 0;

  const revenueNum = Number(top?.total_business_revenue_etb || 0);
  const expensesNum = Number(top?.total_business_expenses_etb || 0);
  const profitNum = Number(top?.net_profit_etb || 0);
  const cashNum = Number(top?.cash_available_etb || 0);
  const receivablesNum = Number(top?.outstanding_customer_payments_etb || 0);
  const marginPct = revenueNum > 0 ? ((profitNum / revenueNum) * 100).toFixed(1) : '0.0';
  const expenseRatioPct = revenueNum > 0 ? ((expensesNum / revenueNum) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-6">
      {showFilters && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Segmented Activity + Timeframe Pills */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 rounded-full border border-dash-border bg-dash-surface p-1 text-xs font-medium">
              {[
                { key: 'all', label: t('All Activity') },
                { key: 'package_service', label: t('Packages') },
                { key: 'personal_product', label: t('Products') },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActivityFilter(tab.key as typeof activityFilter)}
                  className={`rounded-full px-3.5 py-1.5 transition-all duration-200 ${
                    activityFilter === tab.key
                      ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                      : 'text-dash-muted hover:text-dash-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-full border border-dash-border bg-dash-surface p-1 text-xs font-medium">
              {(['Year', 'Month', 'Week', 'Day'] as const).map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setTimeRange(period)}
                  className={`rounded-full px-3 py-1.5 transition-all duration-200 ${
                    timeRange === period
                      ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
                      : 'text-dash-muted hover:text-dash-text'
                  }`}
                >
                  {t(period)}
                </button>
              ))}
            </div>
          </div>

          {/* Pill-Shaped Dropdown Filters */}
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <div className="relative col-span-2 flex min-h-[38px] items-center rounded-full border border-dash-border bg-dash-surface px-3.5 transition hover:border-[#6C72FF]/50 sm:col-span-1">
              <Plane className="mr-2 h-3.5 w-3.5 shrink-0 text-dash-primaryText" />
              <select
                value={selectedTrip}
                onChange={(e) => setSelectedTrip(e.target.value)}
                className="w-full min-w-0 appearance-none border-0 bg-transparent pr-6 text-xs font-medium text-dash-text focus:ring-0 sm:max-w-[180px]"
              >
                <option value="">{t('All Trips')}</option>
                {trips.map((tr) => (
                  <option key={tr.trip.id} value={tr.trip.id}>
                    {tr.trip.trip_code} — {tr.trip.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-dash-muted" />
            </div>

            <div className="relative flex min-h-[38px] items-center rounded-full border border-dash-border bg-dash-surface px-3.5 transition hover:border-[#6C72FF]/50">
              <Calendar className="mr-2 h-3.5 w-3.5 shrink-0 text-dash-muted" />
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full appearance-none border-0 bg-transparent pr-6 text-xs font-medium text-dash-text focus:ring-0"
              >
                <option value="">{t('All Months')}</option>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    {new Date(2026, i, 1).toLocaleString('en-US', { month: 'short' })}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-dash-muted" />
            </div>

            <input
              type="number"
              placeholder={t('Year')}
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="min-h-[38px] w-full rounded-full border border-dash-border bg-dash-surface px-3.5 py-1 text-xs font-medium tabular-nums text-dash-text sm:w-24"
            />
          </div>
        </div>
      )}

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {/* Hero KPI Metric Cards */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <HeroKpiCard
          label={t('Total Revenue')}
          numericValue={revenueNum}
          formatted={formatMoney(top?.total_business_revenue_etb)}
          badge={`${marginPct}%`}
          direction={profitNum >= 0 ? 'up' : 'down'}
          icon={<DollarSign className="h-3.5 w-3.5" />}
        />
        <HeroKpiCard
          label={t('Total Expenses')}
          numericValue={expensesNum}
          formatted={formatMoney(top?.total_business_expenses_etb)}
          badge={`${expenseRatioPct}%`}
          direction={Number(expenseRatioPct) <= 65 ? 'up' : 'down'}
          icon={<CreditCard className="h-3.5 w-3.5" />}
        />
        <HeroKpiCard
          label={t('Net Profit')}
          numericValue={profitNum}
          formatted={formatMoney(top?.net_profit_etb)}
          badge={profitNum >= 0 ? t('Positive') : t('Deficit')}
          direction={profitNum >= 0 ? 'up' : 'down'}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
        />
        <HeroKpiCard
          label={t('Cash Available')}
          numericValue={cashNum}
          formatted={formatMoney(top?.cash_available_etb)}
          subValue={`${t('Outstanding')}: ${formatMoney(receivablesNum)}`}
          badge={`${deliveredCount}/${collectedCount}`}
          direction="up"
          icon={<Wallet className="h-3.5 w-3.5" />}
        />
      </div>

      {/* Row 1: 3-Column Chart Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="min-w-0 p-5 sm:p-6 lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">
                {t('Revenue & Expenses Trend')}
              </h2>
              <p className="text-[13px] text-dash-muted">
                {t('Smooth trajectory across periods (ETB)')}
              </p>
            </div>
            <TrendBadge value={`${marginPct}%`} direction={profitNum >= 0 ? 'up' : 'down'} />
          </div>
          {monthlyData.length ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={monthlyData} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6C72FF" stopOpacity={isLight ? 0.25 : 0.34} />
                      <stop offset="100%" stopColor="#6C72FF" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="dashExpGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#CB3CFF" stopOpacity={isLight ? 0.2 : 0.28} />
                      <stop offset="100%" stopColor="#CB3CFF" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<GlassTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="Revenue"
                    stroke="#6C72FF"
                    strokeWidth={2.5}
                    fill="url(#dashRevGrad)"
                    dot={false}
                    activeDot={{ r: 5, fill: '#6C72FF', stroke: '#FFFFFF', strokeWidth: 2 }}
                    isAnimationActive
                    animationDuration={850}
                  />
                  <Area
                    type="monotone"
                    dataKey="Expenses"
                    stroke="#CB3CFF"
                    strokeWidth={2.5}
                    fill="url(#dashExpGrad)"
                    dot={false}
                    activeDot={{ r: 5, fill: '#CB3CFF', stroke: '#FFFFFF', strokeWidth: 2 }}
                    isAnimationActive
                    animationDuration={950}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center text-xs text-dash-muted">
              {t('No monthly activity recorded yet.')}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-xs font-medium text-dash-muted">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#6C72FF]" /> {t('Revenue')}
            </span>
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#CB3CFF]" /> {t('Expenses')}
            </span>
          </div>
        </Card>

        <Card className="min-w-0 p-5 sm:p-6 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">{t('Expense Breakdown')}</h2>
              <p className="text-[13px] text-dash-muted">{t('Share by category')}</p>
            </div>
            <Link
              to="/expenses"
              className="shrink-0 rounded-full border border-dash-border bg-dash-input px-2.5 py-1 text-[11px] font-semibold text-dash-muted transition hover:border-[#6C72FF]/50 hover:text-dash-text"
            >
              {t('See all →')}
            </Link>
          </div>
          {expenseCategories.length ? (
            <div className="space-y-4">
              <div className="relative mx-auto h-40 w-40">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={expenseCategories.map((x) => ({
                        name: x.category,
                        value: Number(x.amount_etb),
                      }))}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={70}
                      paddingAngle={3}
                      stroke={donutStrokeColor}
                      strokeWidth={2}
                      isAnimationActive
                      animationDuration={800}
                    >
                      {expenseCategories.map((_, idx) => (
                        <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<GlassTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <div className="text-sm font-bold tabular-nums text-dash-text">
                    {Math.round(totalCategoryExpenses).toLocaleString()}
                  </div>
                  <div className="text-[10px] font-medium text-dash-muted">ETB</div>
                </div>
              </div>
              <div className="space-y-2 text-xs">
                {expenseCategories.slice(0, 4).map((cat, idx) => {
                  const pct =
                    totalCategoryExpenses > 0
                      ? Math.round((Number(cat.amount_etb) / totalCategoryExpenses) * 100)
                      : 0;
                  return (
                    <div key={cat.category} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2 text-dash-muted">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                        />
                        <span className="truncate">{cat.category}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-dash-text">
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex h-52 items-center justify-center text-center text-xs text-dash-muted">
              {t('No operating expenses recorded yet.')}
            </div>
          )}
        </Card>

        <Card className="min-w-0 p-5 sm:p-6 lg:col-span-4">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">{t('Revenue vs Expenses')}</h2>
              <p className="text-[13px] text-dash-muted">{t('Monthly comparison (ETB)')}</p>
            </div>
            <span className="shrink-0 rounded-full border border-dash-border bg-dash-input px-2.5 py-1 text-[11px] font-semibold text-dash-muted">
              {t('Monthly')}
            </span>
          </div>
          {monthlyData.length ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData} margin={{ top: 8, right: 4, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<GlassTooltip />} cursor={{ fill: cursorFill }} />
                  <Bar
                    dataKey="Revenue"
                    fill="#3A36DB"
                    radius={[4, 4, 0, 0]}
                    barSize={10}
                    isAnimationActive
                  />
                  <Bar
                    dataKey="Expenses"
                    fill="#CB3CFF"
                    radius={[4, 4, 0, 0]}
                    barSize={10}
                    isAnimationActive
                  />
                  <Bar
                    dataKey="Profit"
                    fill="#14CA74"
                    radius={[4, 4, 0, 0]}
                    barSize={10}
                    isAnimationActive
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center text-xs text-dash-muted">
              {t('No monthly activity recorded yet.')}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-xs font-medium text-dash-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#3A36DB]" /> {t('Revenue')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#CB3CFF]" /> {t('Expenses')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#14CA74]" /> {t('Profit')}
            </span>
          </div>
        </Card>
      </div>

      {/* Multi-stat Summary Strip: Package Operations */}
      <SectionStrip
        icon={<Package className="h-4 w-4" />}
        title={t('Packages & Delivery Operations')}
        stats={[
          { label: t('Collected'), value: String(collectedCount) },
          { label: t('Delivered'), value: String(deliveredCount) },
          { label: t('Earned'), value: formatMoney(pkg?.total_service_charges_earned) },
          { label: t('Received'), value: formatMoney(pkg?.total_customer_payments) },
          { label: t('Profit'), value: formatMoney(pkg?.package_service_profit), highlight: true },
        ]}
      />

      {/* Row 2: Semicircle Gauge + Revenue by Trip Bars */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="min-w-0 p-5 sm:p-6 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">
                {t('Delivery Completion')}
              </h2>
              <p className="text-[13px] text-dash-muted">{t('Fulfillment rate across trips')}</p>
            </div>
            <TrendBadge value={`${deliveryRate}%`} direction="up" />
          </div>
          <DeliveryGauge
            pct={deliveryRate}
            delivered={deliveredCount}
            total={collectedCount}
            trackColor={gaugeTrackColor}
            sublabel={t('{delivered} of {total} Delivered', {
              delivered: deliveredCount,
              total: collectedCount,
            })}
          />
          <div className="mt-3 flex items-center justify-center gap-5 text-xs font-medium text-dash-muted">
            <span className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: gaugeTrackColor }}
              />{' '}
              {t('Total Collected')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#6C72FF]" /> {t('Delivered')}
            </span>
          </div>
        </Card>

        <Card className="min-w-0 p-5 sm:p-6 lg:col-span-8">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">{t('Revenue by Trip')}</h2>
              <p className="text-[13px] text-dash-muted">
                {t('Earned revenue across Dubai ↔ Ethiopia trips')}
              </p>
            </div>
            {top?.active_trip && <StatusBadge status={top.active_trip.status} />}
          </div>
          {data?.charts.revenue_by_trip?.length ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.charts.revenue_by_trip.map((tr) => ({
                    name: tr.trip_code,
                    Revenue: Number(tr.revenue_etb),
                  }))}
                  margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="tripBarGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6C72FF" />
                      <stop offset="100%" stopColor="#3A36DB" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: axisTickColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<GlassTooltip />} cursor={{ fill: cursorFill }} />
                  <Bar
                    dataKey="Revenue"
                    fill="url(#tripBarGrad)"
                    radius={[6, 6, 0, 0]}
                    barSize={24}
                    isAnimationActive
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-56 items-center justify-center text-xs text-dash-muted">
              {t('No trip revenue recorded yet.')}
            </div>
          )}
        </Card>
      </div>

      {/* Multi-stat Summary Strip: Wallets & Multi-Currency */}
      <SectionStrip
        icon={<Wallet className="h-4 w-4" />}
        title={t('Wallets & Multi-Currency')}
        stats={[
          { label: t('Bank ETB'), value: formatMoney(bal?.bank_etb, 'ETB') },
          { label: t('Cash ETB'), value: formatMoney(bal?.cash_etb, 'ETB') },
          { label: t('Cash USD'), value: formatMoney(bal?.cash_usd, 'USD') },
          { label: t('Cash AED'), value: formatMoney(bal?.cash_aed, 'AED') },
        ]}
        action={
          <Link
            to="/finances"
            className="whitespace-nowrap rounded-[8px] border border-dash-border bg-dash-input px-3 py-1.5 text-xs font-semibold text-dash-text transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
          >
            {t('Manage Wallets →')}
          </Link>
        }
      />

      {/* Row 3: Trip Performance Table + Funnel Progress */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dash-divider px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">
                {t('Trip Performance Overview')}
              </h2>
              <p className="text-[13px] text-dash-muted">
                {bal?.fx_rate
                  ? `1 USD = ${bal.fx_rate.usd_to_etb} ETB · 1 USD = ${bal.fx_rate.usd_to_aed} AED`
                  : t('Revenue, expenses & net profit per trip')}
              </p>
            </div>
            <Link to="/trips" className="text-xs font-semibold text-dash-primaryText hover:underline">
              {t('See all →')}
            </Link>
          </div>
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 sm:px-6">{t('Trip')}</th>
                  <th className="whitespace-nowrap px-3 py-3.5">{t('Packages')}</th>
                  <th className="whitespace-nowrap px-3 py-3.5">{t('Expenses')}</th>
                  <th className="whitespace-nowrap px-3 py-3.5">{t('Revenue')}</th>
                  <th className="whitespace-nowrap px-3 py-3.5">{t('Profit')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right sm:px-6">{t('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {trips.slice(0, 6).map((row) => (
                  <tr key={row.trip.id} className="dash-row-hover h-14 transition-colors duration-150">
                    <td className="whitespace-nowrap px-5 py-3 sm:px-6">
                      <Link to={`/trips?id=${row.trip.id}`} className="group flex items-center gap-3">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dash-border bg-dash-surfaceAlt text-[11px] font-bold text-dash-primaryText">
                          {row.trip.trip_code.slice(0, 2)}
                        </div>
                        <div>
                          <div className="font-medium text-dash-text group-hover:text-dash-primaryText">
                            {row.trip.name}
                          </div>
                          <div className="text-[11px] tabular-nums text-dash-muted">
                            {row.trip.trip_code} · {formatDate(row.trip.departure_date)}
                          </div>
                        </div>
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs font-medium tabular-nums text-dash-muted">
                      {row.packages_delivered} / {row.packages_collected}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs font-medium tabular-nums text-dash-muted">
                      {formatMoney(row.total_trip_expenses_etb)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-sm font-semibold tabular-nums text-dash-text">
                      {formatMoney(row.total_trip_revenue_etb)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-sm font-semibold tabular-nums text-dash-success">
                      {formatMoney(row.net_trip_profit_etb)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right sm:px-6">
                      <StatusBadge status={row.trip.status} />
                    </td>
                  </tr>
                ))}
                {trips.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-6 py-10 text-center text-xs text-dash-muted">
                      {t('No trips created yet. Start your first Dubai ↔ Ethiopia trip in Trips.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="min-w-0 p-5 sm:p-6 lg:col-span-5">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-[17px] font-medium text-dash-text">
                {t('Funnel & Business Mix')}
              </h2>
              <p className="text-[13px] text-dash-muted">
                {t('Package service vs personal resale')}
              </p>
            </div>
            <Link to="/reports" className="text-xs font-semibold text-dash-primaryText hover:underline">
              {t('Reports →')}
            </Link>
          </div>

          <div className="space-y-4">
            <ProgressRow
              label={t('Delivery Completion')}
              value={`${deliveredCount}/${collectedCount}`}
              pct={deliveryRate}
              color="from-[#3A36DB] to-[#6C72FF]"
            />
            <ProgressRow
              label={t('Package Service Share')}
              value={formatMoney(pkg?.total_service_charges_earned)}
              pct={pkgSharePct}
              color="from-[#6C72FF] to-[#8951FF]"
            />
            <ProgressRow
              label={t('Personal Resale Share')}
              value={formatMoney(prod?.total_sales_revenue)}
              pct={prodSharePct}
              color="from-[#8951FF] to-[#CB3CFF]"
            />
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-dash-divider pt-5">
            <div className="rounded-xl border border-dash-border/70 bg-dash-input p-3.5">
              <div className="text-[11px] font-medium text-dash-muted">
                {t('Product Gross Profit')}
              </div>
              <div className="mt-1 truncate text-base font-bold tabular-nums text-dash-text">
                {formatMoney(prod?.gross_profit)}
              </div>
            </div>
            <div className="rounded-xl border border-[#6C72FF]/35 bg-[#3A36DB]/12 p-3.5">
              <div className="text-[11px] font-medium text-dash-muted">
                {t('Net Business Profit')}
              </div>
              <div className="mt-1 truncate text-base font-bold tabular-nums text-dash-success">
                {formatMoney(overall?.net_business_profit)}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Expandable Detailed Analytics Section */}
      {!hideChartToggle && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowMoreCharts((v) => !v)}
            className="dash-card flex min-h-[48px] w-full items-center justify-between rounded-[14px] px-5 py-3 text-xs font-semibold text-dash-text transition-all duration-200 hover:border-[#6C72FF]/45 hover:bg-dash-surfaceAlt sm:text-sm"
          >
            <span className="flex items-center gap-2.5">
              <BarChart3 className="h-4 w-4 shrink-0 text-dash-primaryText" />
              <span className="text-left">
                {showMoreCharts
                  ? t('Hide Detailed Statement & Combined Charts')
                  : t('Show Detailed Statement, Assets & Combined Charts')}
              </span>
            </span>
            {showMoreCharts ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-dash-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-dash-muted" />
            )}
          </button>
        </div>
      )}

      {showMoreCharts && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Card className="min-w-0 p-5 sm:p-6">
            <div className="mb-3">
              <h3 className="text-[16px] font-medium text-dash-text">
                {t('Expenses vs Revenue (Combined)')}
              </h3>
              <p className="text-[13px] text-dash-muted">{t('Monthly bar & curve comparison')}</p>
            </div>
            {monthlyData.length ? (
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyData} margin={{ top: 8, right: 4, left: -14, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 10, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: axisTickColor }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<GlassTooltip />} />
                    <Bar dataKey="Expenses" fill="#3A36DB" radius={[6, 6, 0, 0]} barSize={16} />
                    <Line
                      type="monotone"
                      dataKey="Revenue"
                      stroke="#CB3CFF"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#CB3CFF', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                      activeDot={{ r: 5, fill: '#CB3CFF', stroke: '#FFFFFF', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="flex h-48 items-center justify-center text-xs text-dash-muted">
                {t('No monthly data yet.')}
              </div>
            )}
          </Card>

          <Card className="min-w-0 p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between border-b border-dash-divider pb-3">
              <h2 className="text-[16px] font-medium text-dash-text">{t('Package Delivery')}</h2>
              <span className="rounded-full bg-[#3A36DB]/15 px-2.5 py-0.5 text-[11px] font-semibold text-dash-primaryText">
                {t('Service')}
              </span>
            </div>
            <dl className="space-y-2.5 text-xs sm:text-sm">
              <SummaryRow label={t('Packages Collected')} value={String(collectedCount)} />
              <SummaryRow label={t('Packages Delivered')} value={String(deliveredCount)} />
              <SummaryRow
                label={t('Earned Charges')}
                value={formatMoney(pkg?.total_service_charges_earned)}
              />
              <SummaryRow
                label={t('Payments Received')}
                value={formatMoney(pkg?.total_customer_payments)}
              />
              <SummaryRow
                label={t('Outstanding')}
                value={formatMoney(pkg?.outstanding_package_payments)}
              />
              <SummaryRow
                label={t('Package Profit')}
                value={formatMoney(pkg?.package_service_profit)}
                bold
              />
            </dl>
          </Card>

          <Card className="min-w-0 p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between border-b border-dash-divider pb-3">
              <h2 className="text-[16px] font-medium text-dash-text">
                {t('Personal Resale & Overall')}
              </h2>
              <span className="rounded-full bg-[#CB3CFF]/15 px-2.5 py-0.5 text-[11px] font-semibold text-dash-accentText">
                {t('Combined')}
              </span>
            </div>
            <dl className="space-y-2.5 text-xs sm:text-sm">
              <SummaryRow label={t('Sales Revenue')} value={formatMoney(prod?.total_sales_revenue)} />
              <SummaryRow
                label={t('Cost of Goods Sold')}
                value={formatMoney(prod?.cost_of_goods_sold)}
              />
              <SummaryRow label={t('Product Gross Profit')} value={formatMoney(prod?.gross_profit)} />
              <SummaryRow label={t('Total Assets')} value={formatMoney(overall?.total_assets)} />
              <SummaryRow
                label={t('Total Liabilities')}
                value={formatMoney(overall?.total_liabilities)}
              />
              <SummaryRow
                label={t('Net Business Profit')}
                value={formatMoney(overall?.net_business_profit)}
                bold
              />
            </dl>
          </Card>
        </div>
      )}
    </div>
  );
};

const HeroKpiCard: React.FC<{
  label: string;
  numericValue: number;
  formatted: string;
  badge: string;
  direction: 'up' | 'down';
  icon: React.ReactNode;
  subValue?: string;
}> = ({ label, numericValue, formatted, badge, direction, icon, subValue }) => {
  const hasEtb = formatted.includes('ETB');
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[26px] font-bold leading-none tracking-[-0.03em] text-dash-text sm:text-[30px]">
          {Number.isFinite(numericValue) ? (
            <AnimatedNumber
              value={numericValue}
              formatter={(v) =>
                hasEtb
                  ? `${Math.round(v).toLocaleString()} ETB`
                  : Math.round(v).toLocaleString()
              }
            />
          ) : (
            formatted
          )}
        </div>
        <TrendBadge value={badge} direction={direction} />
      </div>
      <div className="mt-3 flex items-center gap-2 text-[13px] font-medium text-dash-muted">
        <span className="text-dash-primaryText">{icon}</span>
        <span>{label}</span>
      </div>
      {subValue && (
        <div className="mt-1 truncate text-[11px] tabular-nums text-dash-muted/85">{subValue}</div>
      )}
    </Card>
  );
};

const SectionStrip: React.FC<{
  icon: React.ReactNode;
  title: string;
  stats: Array<{ label: string; value: string; highlight?: boolean }>;
  action?: React.ReactNode;
}> = ({ icon, title, stats, action }) => (
  <Card className="flex flex-col justify-between gap-4 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
    <div className="flex items-center gap-3">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#3A36DB] to-[#6C72FF] text-white">
        {icon}
      </div>
      <span className="text-[16px] font-medium text-dash-text">{title}</span>
    </div>

    <div className="flex flex-wrap items-center gap-y-2 divide-dash-divider sm:divide-x">
      {stats.map((s) => (
        <div key={s.label} className="flex items-baseline gap-1.5 pr-4 text-xs sm:px-4">
          <span className="text-dash-muted">{s.label}:</span>
          <span
            className={`font-bold tabular-nums ${
              s.highlight ? 'text-dash-success' : 'text-dash-text'
            }`}
          >
            {s.value}
          </span>
        </div>
      ))}
      {action && <div className="sm:pl-4">{action}</div>}
    </div>
  </Card>
);

const DeliveryGauge: React.FC<{
  pct: number;
  delivered: number;
  total: number;
  trackColor: string;
  sublabel: string;
}> = ({ pct, trackColor, sublabel }) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const radius = 64;
  const cx = 80;
  const cy = 78;
  const circumference = Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;
  const angleRad = Math.PI - (clamped / 100) * Math.PI;
  const knobX = cx + radius * Math.cos(angleRad);
  const knobY = cy - radius * Math.sin(angleRad);

  return (
    <div className="flex flex-col items-center justify-center py-3">
      <div className="relative h-32 w-48">
        <svg viewBox="0 0 160 95" className="h-full w-full overflow-visible">
          <defs>
            <linearGradient id="gaugeArcGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#3A36DB" />
              <stop offset="100%" stopColor="#CB3CFF" />
            </linearGradient>
          </defs>
          <path
            d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            stroke={trackColor}
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
            fill="none"
            stroke="url(#gaugeArcGrad)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 800ms cubic-bezier(0.4, 0, 0.2, 1)' }}
          />
          <circle
            cx={knobX}
            cy={knobY}
            r="6"
            fill="#6C72FF"
            stroke="#FFFFFF"
            strokeWidth="2.5"
          />
        </svg>
        <div className="absolute inset-x-0 bottom-1 text-center">
          <div className="text-[28px] font-bold leading-none tracking-[-0.03em] text-dash-text">
            <AnimatedNumber value={clamped} formatter={(v) => `${Math.round(v)}%`} />
          </div>
          <div className="mt-1 text-[12px] font-medium tabular-nums text-dash-muted">{sublabel}</div>
        </div>
      </div>
    </div>
  );
};

const ProgressRow: React.FC<{
  label: string;
  value: string;
  pct: number;
  color?: string;
}> = ({ label, value, pct, color = 'from-[#3A36DB] to-[#6C72FF]' }) => {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-dash-muted">{label}</span>
        <span className="shrink-0 font-semibold tabular-nums text-dash-text">
          {value} <span className="text-dash-muted">({clamped}%)</span>
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-dash-input">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${color} transition-all duration-700 ease-smooth`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
};

const SummaryRow: React.FC<{ label: string; value: string; bold?: boolean }> = ({
  label,
  value,
  bold,
}) => (
  <div
    className={`flex items-center justify-between gap-2 ${
      bold ? 'border-t border-dash-divider pt-2.5 font-semibold text-dash-text' : 'text-dash-muted'
    }`}
  >
    <dt className="truncate">{label}</dt>
    <dd
      className={`shrink-0 tabular-nums ${
        bold ? 'text-dash-success' : 'font-semibold text-dash-text'
      }`}
    >
      {value}
    </dd>
  </div>
);
