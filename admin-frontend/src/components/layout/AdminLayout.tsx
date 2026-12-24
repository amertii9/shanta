import React, { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  ChevronRight,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  Plane,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '@shared/context/LanguageContext';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { LanguageSwitcher, ThemeToggle } from '../ui/Primitives';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/users', label: 'Users & Access', icon: Users },
  { to: '/expenses', label: 'User Expenses', icon: Receipt },
  { to: '/trips', label: 'User Trips', icon: Plane },
  { to: '/audit-logs', label: 'Audit Logs', icon: Activity },
  { to: '/backups', label: 'Backups & Security', icon: Database },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const AdminLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { admin, logout } = useAdminAuth();
  const { t } = useLanguage();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  const initials =
    admin?.full_name
      ?.split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase() || 'AD';

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-dash-divider bg-dash-surface px-4 py-4 text-dash-text lg:rounded-none lg:border-0 lg:py-5">
      <div className="mb-5 flex items-center justify-between px-1">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-gradient-to-br from-[#3A36DB] to-[#6C72FF] text-white shadow-[0_4px_12px_rgba(58,54,219,0.4)]">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-dash-text">
              {t('Shanta Sira')}
            </div>
            <div className="text-[11px] font-medium text-dash-muted">{t('Admin Control Center')}</div>
          </div>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-dash-muted hover:bg-dash-surfaceAlt lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto py-1">
        {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `group flex items-center justify-between gap-3 rounded-[8px] border px-3 py-2.5 text-[14px] transition-all duration-200 ${
                isActive
                  ? 'border-dash-border bg-dash-surfaceAlt font-medium text-dash-text'
                  : 'border-transparent font-normal text-dash-muted hover:border-dash-border/60 hover:bg-dash-input hover:text-dash-text'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 ${
                      isActive ? 'text-dash-primaryText' : 'text-dash-muted group-hover:text-dash-text'
                    }`}
                  />
                  <span className="truncate">{t(label)}</span>
                </span>
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-dash-primaryText' : 'text-dash-muted/50'
                  }`}
                />
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-3 space-y-2 border-t border-dash-divider pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
            {t('Language')}
          </span>
          <LanguageSwitcher compact />
        </div>
        <ThemeToggle variant="pill" className="grid w-full grid-cols-2" />
      </div>

      <div className="mt-3 border-t border-dash-divider pt-3">
        <div className="flex items-center justify-between gap-2 rounded-[10px] border border-dash-border/70 bg-dash-input px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] to-[#CB3CFF] text-xs font-bold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-dash-text">{admin?.full_name}</div>
              <div className="text-[11px] font-medium text-dash-primaryText">{t('Administrator')}</div>
            </div>
          </div>
          <button
            onClick={logout}
            title={t('Sign out')}
            className="rounded-lg p-1.5 text-dash-muted transition hover:bg-dash-danger/15 hover:text-dash-danger"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[100dvh] w-full max-w-full overflow-x-clip bg-dash-canvas text-dash-text">
      <aside className="hidden w-[256px] shrink-0 border-r border-dash-divider bg-dash-surface lg:block">
        <div className="sticky top-0 h-[100dvh]">{sidebar}</div>
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex h-[100dvh] lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-lg"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex h-full w-[min(19.5rem,86vw)] shrink-0 p-2.5 sm:p-3">
            <div className="h-full min-h-0 w-full">{sidebar}</div>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-dash-divider bg-dash-canvas/90 px-4 pb-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-[8px] border border-dash-border bg-dash-surface p-2 text-dash-text lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="rounded-full border border-dash-border bg-dash-surface px-3 py-1 text-xs font-semibold text-dash-primaryText">
              {t('Admin Portal')}
            </span>
            <span className="hidden text-xs font-medium text-dash-muted sm:inline">
              {t('User governance, trips & expenses oversight, audit logs & backups')}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <a
              href={window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? 'http://localhost:5173/' : 'https://shantaa.vercel.app/'}
              target="_blank"
              rel="noreferrer"
              className="hidden whitespace-nowrap rounded-[8px] border border-dash-border bg-dash-surface px-3.5 py-2 text-xs font-semibold text-dash-text transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt sm:inline-block"
            >
              {t('Open User Portal →')}
            </a>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
};
