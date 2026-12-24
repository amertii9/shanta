import React, { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { Card, EmptyState, ErrorBanner, LoadingState } from '../../components/ui/Primitives';
import { useLanguage } from '../../context/LanguageContext';
import type { CustomerPayment, DashboardData, PackageItem } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

export const SenderPaymentsPage: React.FC = () => {
  const { t, ts } = useLanguage();
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [dash, setDash] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    Promise.all([
      apiRequest<{ payments: CustomerPayment[] }>('/payments'),
      apiRequest<{ packages: PackageItem[] }>('/packages'),
      apiRequest<DashboardData>('/dashboard'),
    ])
      .then(([payRes, pkgRes, dRes]) => {
        setPayments(payRes.payments);
        setPackages(pkgRes.packages);
        setDash(dRes);
      })
      .catch((err) => setError(err instanceof Error ? err.message : t('Failed to load payment summary')))
      .finally(() => setLoading(false));
  }, []);

  if (loading && !dash) return <LoadingState label={t('Loading payment summary...')} />;

  const totalCharges = packages
    .filter((p) => p.status !== 'Cancelled')
    .reduce((acc, p) => acc + Number(p.agreed_total_etb || 0), 0);
  const totalPaid = payments.reduce((acc, p) => acc + Number(p.amount_etb || 0), 0);
  const remaining = Math.max(0, totalCharges - totalPaid);
  const fx = dash?.balances?.fx_rate;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
          {t('Payment & Balance Summary')}
        </h1>
        <p className="text-[13px] text-dash-muted">
          {t('Clear view of shipment charges, payments & remaining balance across ETB · USD · AED')}
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-5 sm:p-6">
          <div className="text-xs font-medium text-dash-muted">{t('Total Package Charges')}</div>
          <div className="mt-1.5 text-[28px] font-bold tabular-nums tracking-[-0.03em] text-dash-text">
            {formatMoney(totalCharges)}
          </div>
          {fx && Number(fx.usd_to_etb) > 0 && (
            <div className="mt-1 text-xs tabular-nums text-dash-muted">
              ≈ ${(totalCharges / Number(fx.usd_to_etb)).toFixed(2)} USD
            </div>
          )}
        </Card>
        <Card className="p-5 sm:p-6">
          <div className="text-xs font-medium text-dash-muted">{t('Total Paid')}</div>
          <div className="mt-1.5 text-[28px] font-bold tabular-nums tracking-[-0.03em] text-dash-success">
            {formatMoney(totalPaid)}
          </div>
          <div className="mt-1 text-xs tabular-nums text-dash-muted">
            {t('{count} payment receipts', { count: payments.length })}
          </div>
        </Card>
        <Card className="border-[#CB3CFF]/30 bg-[#CB3CFF]/5 p-5 sm:p-6">
          <div className="text-xs font-medium text-dash-muted">{t('Remaining Balance')}</div>
          <div className="mt-1.5 text-[28px] font-bold tabular-nums tracking-[-0.03em] text-dash-danger">
            {formatMoney(remaining)}
          </div>
          {fx && Number(fx.aed_to_etb) > 0 && (
            <div className="mt-1 text-xs tabular-nums text-dash-muted">
              ≈ {(remaining / Number(fx.aed_to_etb)).toFixed(2)} AED
            </div>
          )}
        </Card>
      </div>

      <Card className="min-w-0 overflow-hidden">
        <div className="flex items-center gap-2.5 border-b border-dash-divider px-5 py-4 sm:px-6">
          <CreditCard className="h-5 w-5 text-dash-primaryText" />
          <h2 className="text-[16px] font-medium text-dash-text">{t('Payment Receipts History')}</h2>
        </div>

        {payments.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={t('No payments recorded yet')}
              description={t('Installment, Telebirr, bank transfer, or delivery cash receipts will appear here.')}
            />
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3.5 sm:px-6">{t('Date')}</th>
                  <th className="whitespace-nowrap px-4 py-3.5">{t('Method')}</th>
                  <th className="whitespace-nowrap px-4 py-3.5">{t('Reference')}</th>
                  <th className="whitespace-nowrap px-4 py-3.5">{t('Original')}</th>
                  <th className="whitespace-nowrap px-5 py-3.5 text-right sm:px-6">{t('ETB Value')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {payments.map((pay) => (
                  <tr key={pay.id} className="h-14 transition dash-row-hover">
                    <td className="whitespace-nowrap px-5 py-3 tabular-nums text-dash-muted sm:px-6">
                      {formatDate(pay.payment_date)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-dash-text">
                      {ts(pay.payment_method)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-dash-muted">
                      {pay.reference_number || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-dash-muted">
                      {formatMoney(pay.original_amount, pay.original_currency)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right font-semibold tabular-nums text-dash-success sm:px-6">
                      {formatMoney(pay.amount_etb)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
