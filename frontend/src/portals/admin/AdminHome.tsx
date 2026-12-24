import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PackagePlus, Plane, Receipt, ShoppingBag, Users } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../api/client';
import { BusinessOverviewSections } from '../../components/dashboard/BusinessOverviewSections';
import { Card, ErrorBanner, LoadingState, TrendBadge } from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import type { AdminOverviewResponse } from '../../types';
import { formatMoney } from '../../utils/format';

export const AdminHome: React.FC = () => {
  const { user } = useAuth();
  const { isLight } = useTheme();
  const { t } = useLanguage();
  const firstName = user?.full_name?.split(' ')[0] || user?.username || 'Admin';
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState('');

  useEffect(() => {
    setOverviewLoading(true);
    apiRequest<AdminOverviewResponse>('/admin/overview')
      .then(setOverview)
      .catch((err) =>
        setOverviewError(err instanceof Error ? err.message : 'Failed to load platform overview')
      )
      .finally(() => setOverviewLoading(false));
  }, []);

  const stats = overview?.stats;
  const chartData = (overview?.user_summaries || []).map((u) => ({
    name: `@${u.username}`,
    Expenses: Number(u.total_expenses_etb),
    Sales: Number(u.total_sales_etb),
  }));

  const axisTickColor = isLight ? '#64748B' : '#AEB9E1';
  const gridStrokeColor = isLight ? 'rgba(100, 116, 139, 0.14)' : 'rgba(174, 185, 225, 0.1)';
  const cursorFill = isLight ? 'rgba(58, 54, 219, 0.04)' : 'rgba(255, 255, 255, 0.03)';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-dash-muted">
            {t('Welcome back,')} <span className="font-semibold text-dash-text">{firstName}</span>
          </div>
          <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Admin Control Dashboard')}
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Dubai ↔ Ethiopia operations, finances, trips & platform-wide user governance.')}
          </p>
        </div>
        <Link
          to="/users"
          className="inline-flex min-h-[40px] items-center rounded-[8px] bg-[#3A36DB] px-4 py-2 text-xs font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
        >
          {t('Manage Users →')}
        </Link>
      </div>

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Link
          to="/expenses?new=1"
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#3A36DB] px-4 py-3 text-center text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
        >
          <Receipt className="h-4 w-4 shrink-0" />
          <span>{t('+ New Expense')}</span>
        </Link>
        <Link
          to="/trips"
          className="dash-card flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] px-4 py-3 text-center text-sm font-semibold text-dash-text transition-all duration-200 hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
        >
          <Plane className="h-4 w-4 shrink-0 text-dash-primaryText" />
          <span>{t('Manage Trips')}</span>
        </Link>
        <Link
          to="/packages?new=1"
          className="dash-card flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] px-4 py-3 text-center text-sm font-semibold text-dash-text transition-all duration-200 hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
        >
          <PackagePlus className="h-4 w-4 shrink-0 text-dash-accentText" />
          <span>{t('+ Collect Package')}</span>
        </Link>
        <Link
          to="/sales"
          className="dash-card flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] px-4 py-3 text-center text-sm font-semibold text-dash-text transition-all duration-200 hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
        >
          <ShoppingBag className="h-4 w-4 shrink-0 text-dash-success" />
          <span>{t('Record Sale')}</span>
        </Link>
      </div>

      {/* Platform & User Control Strip */}
      <div className="space-y-5">
        {overviewError && (
          <ErrorBanner message={overviewError} onDismiss={() => setOverviewError('')} />
        )}

        {overviewLoading && !overview ? (
          <LoadingState label={t('Loading platform overview...')} />
        ) : (
          <>
            <Card className="flex flex-col justify-between gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#3A36DB] to-[#6C72FF] text-white">
                  <Users className="h-4 w-4" />
                </div>
                <span className="text-[16px] font-medium text-dash-text">
                  {t('Platform & Users')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-y-2 divide-dash-divider text-xs sm:divide-x">
                <span className="pr-4 sm:px-4">
                  <span className="text-dash-muted">{t('Users:')} </span>
                  <strong className="tabular-nums text-dash-text">
                    {stats?.total_users ?? 0} ({stats?.active_users ?? 0})
                  </strong>
                </span>
                <span className="pr-4 sm:px-4">
                  <span className="text-dash-muted">{t('User Expenses:')} </span>
                  <strong className="tabular-nums text-dash-accentText">
                    {formatMoney(stats?.total_expenses_etb)}
                  </strong>
                </span>
                <span className="pr-4 sm:px-4">
                  <span className="text-dash-muted">{t('User Sales:')} </span>
                  <strong className="tabular-nums text-dash-success">
                    {formatMoney(stats?.total_sales_etb)}
                  </strong>
                </span>
                <span className="sm:pl-4">
                  <span className="text-dash-muted">{t('Trips / Pkgs:')} </span>
                  <strong className="tabular-nums text-dash-text">
                    {stats?.total_trips ?? 0} / {stats?.total_packages ?? 0}
                  </strong>
                </span>
              </div>
            </Card>

            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[17px] font-medium text-dash-text">
                      {t('Expenses vs Sales by User (ETB)')}
                    </h3>
                    <p className="text-[13px] text-dash-muted">
                      {t('Per-account activity comparison')}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3 text-xs font-semibold text-dash-primaryText">
                    <Link to="/user-expenses" className="hover:underline">
                      {t('Expenses →')}
                    </Link>
                    <Link to="/user-trips" className="hover:underline">
                      {t('Trips →')}
                    </Link>
                  </div>
                </div>
                {chartData.length > 0 ? (
                  <div className="h-60">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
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
                        <Tooltip
                          contentStyle={{
                            backgroundColor: isLight
                              ? 'rgba(255, 255, 255, 0.96)'
                              : 'rgba(11, 23, 57, 0.92)',
                            border: isLight
                              ? '1px solid rgba(15,23,42,0.1)'
                              : '1px solid rgba(255,255,255,0.14)',
                            borderRadius: '10px',
                            color: isLight ? '#0F172A' : '#FFFFFF',
                            fontSize: '12px',
                          }}
                          itemStyle={{
                            color: isLight ? '#0F172A' : '#FFFFFF',
                            fontWeight: 600,
                          }}
                          labelStyle={{
                            color: axisTickColor,
                            fontWeight: 600,
                            marginBottom: '4px',
                          }}
                          cursor={{ fill: cursorFill }}
                        />
                        <Legend
                          formatter={(value) => t(String(value))}
                          wrapperStyle={{ fontSize: '12px', color: axisTickColor }}
                        />
                        <Bar dataKey="Expenses" fill="#CB3CFF" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="Sales" fill="#6C72FF" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="py-10 text-center text-sm text-dash-muted">
                    {t('No user activity yet.')}
                  </p>
                )}
              </Card>

              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-dash-divider px-5 py-4 sm:px-6">
                  <div>
                    <h3 className="text-[17px] font-medium text-dash-text">
                      {t('Controlled Service Users')}
                    </h3>
                    <p className="text-[13px] text-dash-muted">
                      {t('Active accounts and spend totals')}
                    </p>
                  </div>
                  <Link
                    to="/users"
                    className="shrink-0 text-xs font-semibold text-dash-primaryText hover:underline"
                  >
                    {t('See all →')}
                  </Link>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-sm">
                    <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                      <tr>
                        <th className="px-5 py-3 sm:px-6">{t('User')}</th>
                        <th className="px-3 py-3">{t('Status')}</th>
                        <th className="px-3 py-3">{t('Trips')}</th>
                        <th className="px-3 py-3">{t('Packages')}</th>
                        <th className="px-3 py-3">{t('Expenses')}</th>
                        <th className="px-5 py-3 text-right sm:px-6">{t('Inspect')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dash-divider">
                      {(overview?.user_summaries || []).map((u) => (
                        <tr key={u.id} className="dash-row-hover h-14 transition">
                          <td className="px-5 py-3 sm:px-6">
                            <div className="flex items-center gap-3">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] to-[#8951FF] text-xs font-bold text-white">
                                {(u.full_name || u.username || 'U').slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-medium text-dash-text">{u.full_name}</div>
                                <div className="text-[11px] text-dash-muted">
                                  @{u.username} · {u.role}
                                  {u.email ? ` · ${u.email}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <TrendBadge
                              value={u.is_active ? t('Active') : t('Suspended')}
                              direction={u.is_active ? 'up' : 'down'}
                            />
                          </td>
                          <td className="px-3 py-3 tabular-nums text-dash-muted">
                            {u.trips_count}
                          </td>
                          <td className="px-3 py-3 tabular-nums text-dash-muted">
                            {u.packages_count}
                          </td>
                          <td className="px-3 py-3 font-semibold tabular-nums text-dash-text">
                            {formatMoney(u.total_expenses_etb)} ({u.expenses_count})
                          </td>
                          <td className="px-5 py-3 text-right sm:px-6">
                            <Link
                              to={`/user-expenses?user_id=${u.id}`}
                              className="text-xs font-semibold text-dash-primaryText hover:underline"
                            >
                              {t('View →')}
                            </Link>
                          </td>
                        </tr>
                      ))}
                      {(overview?.user_summaries || []).length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-6 py-8 text-center text-sm text-dash-muted">
                            {t('No service user accounts yet.')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </>
        )}
      </div>

      <BusinessOverviewSections showFilters />
    </div>
  );
};
