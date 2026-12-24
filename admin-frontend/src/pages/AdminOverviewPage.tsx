import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Plane, Receipt, ShoppingBag, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useLanguage } from '@shared/context/LanguageContext';
import { useTheme } from '@shared/context/ThemeContext';
import { apiRequest } from '../api/client';
import { Card, ErrorBanner, LoadingState } from '../components/ui/Primitives';
import type { AdminOverviewResponse } from '../types';
import { formatMoney } from '../utils/format';

export const AdminOverviewPage: React.FC = () => {
  const { isLight } = useTheme();
  const { t } = useLanguage();
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiRequest<AdminOverviewResponse>('/admin/overview')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load overview'))
      .finally(() => setLoading(false));
  }, []);

  if (loading && !data) return <LoadingState label={t('Loading platform overview...')} />;

  const stats = data?.stats;
  const chartData = (data?.user_summaries || []).map((u) => ({
    name: `@${u.username}`,
    Expenses: Number(u.total_expenses_etb),
    Sales: Number(u.total_sales_etb),
  }));

  const axisTickColor = isLight ? '#64748B' : '#AEB9E1';
  const gridStrokeColor = isLight ? 'rgba(100, 116, 139, 0.14)' : 'rgba(174, 185, 225, 0.1)';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Admin Control Overview')}
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Monitor and control all service users, their expenses, trips, and system security')}
          </p>
        </div>
        <Link
          to="/users"
          className="rounded-[8px] bg-[#3A36DB] px-4 py-2.5 text-xs font-semibold text-white transition hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
        >
          {t('Manage Users →')}
        </Link>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          icon={<Users className="h-5 w-5 text-dash-primaryText" />}
          iconBg="bg-[#3A36DB]/15"
          title={t('Service Users (Active)')}
          value={`${stats?.total_users ?? 0} (${stats?.active_users ?? 0})`}
        />
        <Kpi
          icon={<Receipt className="h-5 w-5 text-dash-accentText" />}
          iconBg="bg-[#CB3CFF]/15"
          title={t('Total User Expenses')}
          value={formatMoney(stats?.total_expenses_etb)}
        />
        <Kpi
          icon={<ShoppingBag className="h-5 w-5 text-dash-success" />}
          iconBg="bg-[#05C168]/15"
          title={t('Total Personal Sales')}
          value={formatMoney(stats?.total_sales_etb)}
        />
        <Kpi
          icon={<Plane className="h-5 w-5 text-dash-primaryText" />}
          iconBg="bg-[#6C72FF]/15"
          title={t('Trips / Packages')}
          value={`${stats?.total_trips ?? 0} / ${stats?.total_packages ?? 0}`}
        />
      </div>

      <Card className="p-6">
        <h2 className="mb-4 text-[17px] font-medium text-dash-text">
          {t('Expenses vs Sales by User (ETB)')}
        </h2>
        {chartData.length > 0 ? (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <defs>
                  <linearGradient id="adminExp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#CB3CFF" />
                    <stop offset="100%" stopColor="#8951FF" />
                  </linearGradient>
                  <linearGradient id="adminSales" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6C72FF" />
                    <stop offset="100%" stopColor="#3A36DB" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStrokeColor} vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: axisTickColor }} axisLine={false} tickLine={false} />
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
                  }}
                />
                <Legend formatter={(value) => t(String(value))} wrapperStyle={{ color: axisTickColor }} />
                <Bar dataKey="Expenses" fill="url(#adminExp)" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Sales" fill="url(#adminSales)" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-dash-muted">{t('No user activity yet.')}</p>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-dash-divider px-6 py-4">
          <h2 className="text-[17px] font-medium text-dash-text">
            {t('Controlled Service Users')}
          </h2>
          <Link to="/users" className="text-xs font-semibold text-dash-primaryText hover:underline">
            {t('View All Users →')}
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              <tr>
                <th className="px-6 py-3">{t('User')}</th>
                <th className="px-4 py-3">{t('Role')}</th>
                <th className="px-4 py-3">{t('Status')}</th>
                <th className="px-4 py-3">{t('Trips')}</th>
                <th className="px-4 py-3">{t('Expenses')}</th>
                <th className="px-4 py-3">{t('Packages')}</th>
                <th className="px-6 py-3 text-right">{t('Inspect')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dash-divider">
              {(data?.user_summaries || []).map((u) => (
                <tr key={u.id} className="dash-row-hover h-14 transition">
                  <td className="px-6 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] to-[#8951FF] text-xs font-bold text-white">
                        <Package className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="font-medium text-dash-text">{u.full_name}</div>
                        <div className="text-xs text-dash-muted">@{u.username} · {u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 capitalize text-dash-muted">{u.role}</td>
                  <td className="px-4 py-3.5">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${u.is_active ? 'bg-[#05C168]/15 text-dash-success' : 'bg-[#FF5A65]/15 text-dash-danger'}`}>
                      {u.is_active ? t('Active') : t('Suspended')}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-dash-muted">{u.trips_count}</td>
                  <td className="px-4 py-3.5 font-semibold tabular-nums text-dash-text">
                    {formatMoney(u.total_expenses_etb)} ({u.expenses_count})
                  </td>
                  <td className="px-4 py-3.5 tabular-nums text-dash-muted">{u.packages_count}</td>
                  <td className="px-6 py-3.5 text-right">
                    <Link to={`/expenses?user_id=${u.id}`} className="text-xs font-semibold text-dash-primaryText hover:underline">
                      {t('View Expenses →')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

const Kpi: React.FC<{ icon: React.ReactNode; iconBg: string; title: string; value: string }> = ({
  icon,
  iconBg,
  title,
  value,
}) => (
  <Card className="p-5">
    <div className="flex items-center gap-3.5">
      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs font-medium text-dash-muted">{title}</div>
        <div className="mt-0.5 truncate text-xl font-bold tabular-nums tracking-tight text-dash-text">{value}</div>
      </div>
    </div>
  </Card>
);
