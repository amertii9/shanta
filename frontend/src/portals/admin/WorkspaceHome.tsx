import React from 'react';
import { Link } from 'react-router-dom';
import { PackagePlus, Plane, Receipt, ShoppingBag } from 'lucide-react';
import { BusinessOverviewSections } from '../../components/dashboard/BusinessOverviewSections';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

export const WorkspaceHome: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const firstName = user?.full_name?.split(' ')[0] || user?.username || 'User';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-dash-muted">
            {t('Welcome back,')} <span className="font-semibold text-dash-text">{firstName}</span>
          </div>
          <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Business Dashboard')}
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Dubai ↔ Ethiopia operations, finances, trips, packages & personal inventory.')}
          </p>
        </div>

        <Link
          to="/reports"
          className="inline-flex min-h-[40px] items-center gap-2 rounded-[8px] bg-[#3A36DB] px-4 py-2 text-xs font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
        >
          {t('+ Create Report')}
        </Link>
      </div>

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

      <BusinessOverviewSections showFilters />
    </div>
  );
};
