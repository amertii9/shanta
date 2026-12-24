import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { Card, ErrorBanner, LoadingState, StatusBadge } from '../components/ui/Primitives';
import { useLanguage } from '../context/LanguageContext';
import { usePortal } from '../context/PortalContext';
import type { Customer, InventoryItem, PackageItem, Trip } from '../types';
import { formatMoney } from '../utils/format';

export const SearchPage: React.FC = () => {
  const { t } = useLanguage();
  const { activePortal } = usePortal();
  const [params] = useSearchParams();
  const q = params.get('q') || '';
  const [results, setResults] = useState<{
    customers: Customer[];
    packages: PackageItem[];
    products: InventoryItem[];
    trips: Trip[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!q.trim()) {
      setResults({ customers: [], packages: [], products: [], trips: [] });
      return;
    }
    setLoading(true);
    setError('');
    apiRequest<NonNullable<typeof results>>(`/search?q=${encodeURIComponent(q)}`)
      .then(setResults)
      .catch((err) => setError(err instanceof Error ? err.message : t('Search failed')))
      .finally(() => setLoading(false));
  }, [q]);

  if (loading) return <LoadingState label={t('Searching for "{q}"...', { q })} />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
          {t('Global Search Results')}
        </h1>
        <p className="text-[13px] text-dash-muted">
          {t('Matches for')} <strong className="text-dash-text">"{q}"</strong>{' '}
          {t('across customers, packages, products, and trips')}
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {results && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5 sm:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[16px] font-medium text-dash-text">
                  {t('Customers ({count})', { count: results.customers.length })}
                </h2>
                <Link to="/customers" className="text-xs font-semibold text-dash-primaryText hover:underline">
                  {t('View all')}
                </Link>
              </div>
              {results.customers.length === 0 ? (
                <p className="text-sm text-dash-muted">{t('No matching customers.')}</p>
              ) : (
                <div className="space-y-2.5 text-sm">
                  {results.customers.map((c) => (
                    <Link
                      key={c.id}
                      to={`/customers?id=${c.id}`}
                      className="block rounded-xl border border-dash-border/60 bg-dash-input p-3.5 transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
                    >
                      <div className="font-semibold text-dash-text">{c.full_name}</div>
                      <div className="text-xs text-dash-muted">
                        {c.phone_number} · {c.location || c.delivery_address}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </Card>

          <Card className="p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[16px] font-medium text-dash-text">
                {t('Packages ({count})', { count: results.packages.length })}
              </h2>
              <Link to="/packages" className="text-xs font-semibold text-dash-primaryText hover:underline">
                {t('View all')}
              </Link>
            </div>
            {results.packages.length === 0 ? (
              <p className="text-sm text-dash-muted">{t('No matching packages.')}</p>
            ) : (
              <div className="space-y-2.5 text-sm">
                {results.packages.map((p) => (
                  <Link
                    key={p.id}
                    to={`/packages?q=${encodeURIComponent(p.package_code)}`}
                    className="flex items-center justify-between rounded-xl border border-dash-border/60 bg-dash-input p-3.5 transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
                  >
                    <div>
                      <div className="font-mono text-xs font-semibold text-dash-primaryText">
                        {p.package_code}
                      </div>
                      <div className="font-semibold text-dash-text">{p.item_name}</div>
                      <div className="text-xs tabular-nums text-dash-muted">
                        {p.customer_name} · {formatMoney(p.agreed_total_etb)}
                      </div>
                    </div>
                    <StatusBadge status={p.status} />
                  </Link>
                ))}
              </div>
            )}
          </Card>

          {activePortal !== 'package_sender' && (
            <>
              <Card className="p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-[16px] font-medium text-dash-text">
                    {t('Personal Products ({count})', { count: results.products.length })}
                  </h2>
                  <Link to="/inventory" className="text-xs font-semibold text-dash-primaryText hover:underline">
                    {t('View all')}
                  </Link>
                </div>
                {results.products.length === 0 ? (
                  <p className="text-sm text-dash-muted">{t('No matching products.')}</p>
                ) : (
                  <div className="space-y-2.5 text-sm">
                    {results.products.map((pr) => (
                      <Link
                        key={pr.id}
                        to={`/inventory?q=${encodeURIComponent(pr.sku)}`}
                        className="flex items-center justify-between rounded-xl border border-dash-border/60 bg-dash-input p-3.5 transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
                      >
                        <div>
                          <div className="font-mono text-xs font-semibold text-dash-accentText">
                            {pr.sku}
                          </div>
                          <div className="font-semibold text-dash-text">{pr.product_name}</div>
                          <div className="text-xs tabular-nums text-dash-muted">
                            {t('Avail')}: {pr.quantity_available} · {t('Cost')}: {formatMoney(pr.landed_unit_cost_etb)}
                          </div>
                        </div>
                        <StatusBadge status={pr.status} />
                      </Link>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-[16px] font-medium text-dash-text">
                    {t('Trips ({count})', { count: results.trips.length })}
                  </h2>
                  <Link to="/trips" className="text-xs font-semibold text-dash-primaryText hover:underline">
                    {t('View all')}
                  </Link>
                </div>
                {results.trips.length === 0 ? (
                  <p className="text-sm text-dash-muted">{t('No matching trips.')}</p>
                ) : (
                  <div className="space-y-2.5 text-sm">
                    {results.trips.map((t) => (
                      <Link
                        key={t.id}
                        to={`/trips?id=${t.id}`}
                        className="flex items-center justify-between rounded-xl border border-dash-border/60 bg-dash-input p-3.5 transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
                      >
                        <div>
                          <div className="font-mono text-xs font-semibold text-dash-primaryText">
                            {t.trip_code}
                          </div>
                          <div className="font-semibold text-dash-text">{t.name}</div>
                        </div>
                        <StatusBadge status={t.status} />
                      </Link>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  );
};
