import React from 'react';
import { Link } from 'react-router-dom';
import { Check, Package, Truck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { Card, StatusBadge } from '../ui/Primitives';
import type { PackageItem } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

const STEPS = ['Dubai', 'Transit', 'Ethiopia', 'Delivered'] as const;

function getStepIndex(status: string): number {
  switch (status) {
    case 'Collected in Dubai':
      return 0;
    case 'In transit':
      return 1;
    case 'Arrived in Ethiopia':
    case 'Ready for delivery':
      return 2;
    case 'Delivered':
      return 3;
    default:
      return 0;
  }
}

export const ShipmentProgressCard: React.FC<{
  pkg: PackageItem;
  title?: string;
  seeAllTo?: string;
  actionSlot?: React.ReactNode;
}> = ({ pkg, title, seeAllTo = '/packages', actionSlot }) => {
  const { t } = useLanguage();
  const activeStep = getStepIndex(pkg.status);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[16px] font-medium text-dash-text">{title || t('Current Shipment')}</h2>
        <Link
          to={seeAllTo}
          className="text-xs font-semibold text-dash-primaryText transition hover:text-dash-text"
        >
          {t('See All →')}
        </Link>
      </div>

      <Card className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dash-border bg-dash-surfaceAlt text-dash-primaryText">
              <Package className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate font-mono text-xs font-semibold text-dash-text sm:text-sm">
                ID: {pkg.package_code}
              </div>
              <div className="truncate text-[13px] text-dash-muted">
                {pkg.item_name} — {pkg.customer_name}
              </div>
            </div>
          </div>
          <StatusBadge status={pkg.status} />
        </div>

        {/* Horizontal Dotted Progress Tracker */}
        <div className="mt-5 px-1">
          <div className="flex items-center">
            {STEPS.map((label, idx) => {
              const done = idx <= activeStep;
              const current = idx === activeStep;
              return (
                <React.Fragment key={label}>
                  <div className="flex flex-col items-center">
                    <div
                      className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition ${
                        current
                          ? 'bg-[#3A36DB] text-white ring-4 ring-[#6C72FF]/25'
                          : done
                          ? 'bg-[#6C72FF] text-white'
                          : 'border border-dash-border bg-dash-input text-dash-muted'
                      }`}
                    >
                      {current && idx < 3 ? (
                        <Truck className="h-3 w-3" />
                      ) : done ? (
                        <Check className="h-3 w-3 stroke-[2.5]" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-dash-muted/50" />
                      )}
                    </div>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <div
                      className={`mx-1.5 flex-1 border-t-2 border-dotted ${
                        idx < activeStep ? 'border-[#6C72FF]' : 'border-dash-border'
                      }`}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-dash-muted">
            {STEPS.map((label, idx) => (
              <span key={label} className={idx <= activeStep ? 'text-dash-text' : ''}>
                {t(label)}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-dash-divider pt-4">
          <div>
            <div className="text-[11px] tabular-nums text-dash-muted">
              {formatDate(pkg.collection_date)}
            </div>
            <div className="text-xs font-semibold text-dash-text">
              {pkg.collection_location_dubai || t('Dubai')} →{' '}
              {pkg.delivery_location_ethiopia || t('Ethiopia')}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-[11px] text-dash-muted">{t('Agreed Fee')}</div>
              <div className="text-sm font-bold tabular-nums text-dash-text">
                {formatMoney(pkg.agreed_total_etb)}
              </div>
            </div>
            {actionSlot}
          </div>
        </div>
      </Card>
    </div>
  );
};
