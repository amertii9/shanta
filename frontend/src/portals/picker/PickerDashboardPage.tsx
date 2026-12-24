import React from 'react';
import { Link } from 'react-router-dom';
import { FileBarChart2, PackagePlus, Receipt } from 'lucide-react';
import { BusinessOverviewSections } from '../../components/dashboard/BusinessOverviewSections';
import { useLanguage } from '../../context/LanguageContext';

export const PickerDashboardPage: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#6C72FF]/30 bg-[#3A36DB]/15 px-3 py-1 text-xs font-semibold text-dash-primaryText">
            {t('Package Picker Analytics')}
          </span>
          <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Analytics Dashboard')}
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Track expenses, profit, revenue, delivery funnel, wallets, and trip charts in one view.')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Link
            to="/packages?new=1"
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[8px] bg-[#3A36DB] px-4 py-2 text-xs font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#4945EC] hover:shadow-[0_4px_14px_rgba(58,54,219,0.4)]"
          >
            <PackagePlus className="h-4 w-4" /> {t('+ Collect Package')}
          </Link>
          <Link
            to="/expenses?new=1"
            className="dash-card inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[8px] px-4 py-2 text-xs font-semibold text-dash-text transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
          >
            <Receipt className="h-4 w-4 text-dash-accentText" /> {t('+ Log Expense')}
          </Link>
          <Link
            to="/reports"
            className="dash-card inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[8px] px-4 py-2 text-xs font-semibold text-dash-text transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
          >
            <FileBarChart2 className="h-4 w-4 text-dash-primaryText" /> {t('Reports')}
          </Link>
        </div>
      </div>

      <BusinessOverviewSections showFilters defaultShowCharts hideChartToggle />
    </div>
  );
};
