import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { apiRequest, apiUrl, getToken } from '../api/client';
import { Button, Card, ErrorBanner, LoadingState } from '../components/ui/Primitives';
import { useLanguage } from '../context/LanguageContext';
import type { Customer, TripSummary } from '../types';

const REPORT_TYPES = [
  { key: 'trip-financial', label: '1. Trip Financial Report' },
  { key: 'expenses', label: '2. Expense Report' },
  { key: 'customer-packages', label: '3. Customer Package Report' },
  { key: 'customer-statement', label: '4. Customer Statement' },
  { key: 'outstanding-payments', label: '5. Outstanding Payment Report' },
  { key: 'product-purchases', label: '6. Product Purchase Report' },
  { key: 'inventory', label: '7. Inventory Report' },
  { key: 'sales', label: '8. Sales Report' },
  { key: 'profit-and-loss', label: '9. Profit & Loss Report' },
  { key: 'cash-flow', label: '10. Cash Flow Report' },
];

interface ReportTable {
  key: string;
  title: string;
  subtitle: string;
  headers: string[];
  rows: string[][];
  summary: Array<{ label: string; value: string }>;
}

export const ReportsPage: React.FC = () => {
  const { t } = useLanguage();
  const [reportType, setReportType] = useState('profit-and-loss');
  const [tripId, setTripId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [report, setReport] = useState<ReportTable | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiRequest<{ trips: TripSummary[] }>('/trips'),
      apiRequest<{ customers: Customer[] }>('/customers'),
    ])
      .then(([tRes, cRes]) => {
        setTrips(tRes.trips);
        setCustomers(cRes.customers);
        if (cRes.customers[0]) setCustomerId(cRes.customers[0].id);
      })
      .catch(() => {});
  }, []);

  const buildQuery = (format: 'json' | 'pdf' | 'xlsx') => {
    const qs = new URLSearchParams({ format });
    if (tripId) qs.set('trip_id', tripId);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    if (reportType === 'customer-statement' && customerId) {
      qs.set('customer_id', customerId);
    }
    return qs.toString();
  };

  const loadPreview = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ report: ReportTable }>(
        `/reports/${reportType}?${buildQuery('json')}`
      );
      setReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to generate report'));
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (reportType === 'customer-statement' && !customerId) return;
    loadPreview();
  }, [reportType, tripId, customerId, from, to]);

  const downloadFile = async (format: 'pdf' | 'xlsx') => {
    try {
      const token = getToken();
      const res = await fetch(apiUrl(`/reports/${reportType}?${buildQuery(format)}`), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(t('Download failed'));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportType}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Export failed'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Financial & Operational Reports')}
          </h1>
          <p className="text-[13px] text-dash-muted">
            {t('Preview and export any report to PDF or Excel (.xlsx) filtered by date or trip')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => downloadFile('pdf')}>
            <FileText className="h-4 w-4 text-dash-danger" /> {t('Export PDF')}
          </Button>
          <Button onClick={() => downloadFile('xlsx')}>
            <FileSpreadsheet className="h-4 w-4" /> {t('Export Excel')}
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={reportType}
            onChange={(e) => setReportType(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-sm font-medium text-dash-text"
          >
            {REPORT_TYPES.map((rt) => (
              <option key={rt.key} value={rt.key}>
                {t(rt.label)}
              </option>
            ))}
          </select>

          <select
            value={tripId}
            onChange={(e) => setTripId(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
          >
            <option value="">{t('All Trips')}</option>
            {trips.map((tItem) => (
              <option key={tItem.trip.id} value={tItem.trip.id}>
                {tItem.trip.trip_code} — {tItem.trip.name}
              </option>
            ))}
          </select>

          {reportType === 'customer-statement' ? (
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
            >
              <option value="">{t('Select Customer...')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} ({c.phone_number})
                </option>
              ))}
            </select>
          ) : (
            <div className="hidden lg:block" />
          )}

          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
          />
        </div>
      </Card>

      {loading ? (
        <LoadingState label={t('Building report...')} />
      ) : report ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dash-divider bg-gradient-to-r from-[#3A36DB]/30 via-dash-surface to-[#CB3CFF]/20 px-6 py-4 text-dash-text">
            <div>
              <h2 className="text-[17px] font-semibold text-dash-text">{report.title}</h2>
              <p className="text-[13px] text-dash-muted">{report.subtitle}</p>
            </div>
            <Download className="h-5 w-5 text-dash-primaryText" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  {report.headers.map((h) => (
                    <th key={h} className="px-5 py-3.5">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {report.rows.map((row, idx) => (
                  <tr key={idx} className="h-14 transition dash-row-hover">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-5 py-3 text-dash-text">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
                {report.rows.length === 0 && (
                  <tr>
                    <td
                      colSpan={report.headers.length}
                      className="px-5 py-10 text-center text-dash-muted"
                    >
                      {t('No records matching selected filters.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {report.summary.length > 0 && (
            <div className="grid gap-3 border-t border-dash-divider bg-dash-input p-5 sm:grid-cols-3">
              {report.summary.map((s) => (
                <div
                  key={s.label}
                  className="rounded-xl border border-dash-border bg-dash-surface px-4 py-3"
                >
                  <div className="text-xs text-dash-muted">{s.label}</div>
                  <div className="mt-1 text-base font-bold tabular-nums text-dash-primaryText">
                    {s.value}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
};
