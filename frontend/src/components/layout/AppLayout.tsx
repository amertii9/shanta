import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  Calendar,
  ChevronRight,
  CreditCard,
  Database,
  FileBarChart2,
  Headphones,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plane,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  StickyNote,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { usePortal } from '../../context/PortalContext';
import type { PackageItem } from '../../types';
import { BrandLogo, LanguageSwitcher, ThemeToggle } from '../ui/Primitives';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  chevron?: boolean;
  iconColor?: string;
}

const OPERATIONS_NAV: NavItem[] = [
  { to: '/trips', label: 'Trips', icon: Plane, chevron: true, iconColor: 'text-sky-400' },
  { to: '/packages', label: 'Packages', icon: Package, chevron: true, iconColor: 'text-indigo-400' },
  { to: '/customers', label: 'Customers', icon: Users, iconColor: 'text-violet-400' },
  { to: '/notes', label: 'Order Notes', icon: StickyNote, iconColor: 'text-amber-400' },
  { to: '/inventory', label: 'Inventory', icon: Boxes, iconColor: 'text-teal-400' },
];

const FINANCIAL_NAV: NavItem[] = [
  { to: '/finances', label: 'Finances', icon: Wallet, chevron: true, iconColor: 'text-emerald-400' },
  { to: '/sales', label: 'Sales', icon: ShoppingBag, iconColor: 'text-fuchsia-400' },
  { to: '/expenses', label: 'Expenses', icon: Receipt, iconColor: 'text-rose-400' },
];

const ADMIN_CONTROL_NAV: NavItem[] = [
  { to: '/users', label: 'Users & Access', icon: UserCheck, chevron: true, iconColor: 'text-cyan-400' },
  { to: '/user-expenses', label: 'User Expenses', icon: Receipt, iconColor: 'text-rose-400' },
  { to: '/user-trips', label: 'User Trips', icon: Plane, iconColor: 'text-sky-400' },
  { to: '/audit-logs', label: 'Audit Logs', icon: Activity, iconColor: 'text-amber-400' },
  { to: '/backups', label: 'Backups & Security', icon: Database, iconColor: 'text-emerald-400' },
  { to: '/settings', label: 'Settings', icon: Settings, iconColor: 'text-indigo-400' },
];

const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/dashboard': 'Analytics Dashboard',
  '/trips': 'Trips',
  '/finances': 'Finances & Wallets',
  '/packages': 'Packages',
  '/customers': 'Customers',
  '/notes': 'Order Notes',
  '/inventory': 'Inventory',
  '/sales': 'Sales',
  '/expenses': 'Expenses',
  '/reports': 'Reports',
  '/search': 'Global Search',
  '/payments': 'Payments Summary',
  '/support': 'Contact / Support',
  '/users': 'Users & Access',
  '/user-expenses': 'User Expenses',
  '/user-trips': 'User Trips',
  '/audit-logs': 'Audit Logs',
  '/backups': 'Backups & Security',
  '/settings': 'Settings',
};

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingApprovals, setPendingApprovals] = useState<PackageItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    home: true,
    operations: true,
    financial: true,
    analytics: true,
  });

  const { user, logout } = useAuth();
  const { activePortal, portalLabel } = usePortal();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const loadApprovals = async () => {
      if (!user) return;
      try {
        const res = await apiRequest<{ packages: PackageItem[]; count: number }>(
          '/packages/pending-approvals'
        );
        if (active) setPendingApprovals(res.packages || []);
      } catch {
        // Ignore transient notification fetch errors
      }
    };
    loadApprovals();
    const onUpdated = () => loadApprovals();
    window.addEventListener('shanta:packages-updated', onUpdated);
    window.addEventListener('focus', onUpdated);
    const timer = window.setInterval(loadApprovals, 25000);
    return () => {
      active = false;
      window.removeEventListener('shanta:packages-updated', onUpdated);
      window.removeEventListener('focus', onUpdated);
      window.clearInterval(timer);
    };
  }, [user?.id, location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileOpen && !notifOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen, notifOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pageTitle = t(PAGE_TITLES[location.pathname] || 'Dashboard');

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderNavLink = ({ to, label, icon: Icon, chevron, iconColor }: NavItem) => (
    <NavLink
      key={to}
      to={to}
      end={to === '/'}
      onClick={() => setMobileOpen(false)}
      className={({ isActive }) =>
        `group flex min-h-[40px] items-center justify-between gap-2.5 rounded-[10px] border px-3 py-2 text-[14px] transition-all duration-200 ease-smooth ${
          isActive
            ? 'border-[#6C72FF]/45 bg-gradient-to-r from-[#3A36DB]/18 via-[#6C72FF]/12 to-[#CB3CFF]/12 font-semibold text-dash-text shadow-[0_2px_12px_rgba(99,102,241,0.14)]'
            : 'border-transparent font-normal text-dash-muted hover:border-dash-border/70 hover:bg-dash-input hover:text-dash-text'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <span className="flex min-w-0 items-center gap-3">
            <Icon
              className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                iconColor || (isActive ? 'text-dash-primaryText' : 'text-dash-muted group-hover:text-dash-text')
              }`}
            />
            <span className="truncate">{t(label)}</span>
          </span>
          {chevron && (
            <ChevronRight
              className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                isActive
                  ? 'translate-x-0.5 text-dash-primaryText'
                  : 'text-dash-muted/60 group-hover:translate-x-0.5 group-hover:text-dash-muted'
              }`}
            />
          )}
        </>
      )}
    </NavLink>
  );

  const renderGroupSection = (key: string, title: string, items: React.ReactNode) => {
    const isOpen = openGroups[key] ?? true;
    return (
      <div className="pt-3">
        <button
          type="button"
          onClick={() => toggleGroup(key)}
          className="flex w-full items-center justify-between px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-dash-muted/75 transition hover:text-dash-text"
        >
          <span>{t(title)}</span>
          <ChevronRight
            className={`h-3.5 w-3.5 transition-transform duration-200 ease-smooth ${
              isOpen ? 'rotate-90 text-dash-primaryText' : ''
            }`}
          />
        </button>
        <div
          className={`grid transition-all duration-200 ease-smooth ${
            isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
        >
          <div className="space-y-0.5 overflow-hidden">{items}</div>
        </div>
      </div>
    );
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setMobileOpen(false);
    navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const initials =
    user?.full_name
      ?.split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase() || 'US';

  const quickCtaTo =
    activePortal === 'package_picker' || activePortal === 'package_sender'
      ? '/packages?new=1'
      : '/reports';

  const headerCtaLabel =
    activePortal === 'package_picker'
      ? t('+ Collect package')
      : activePortal === 'package_sender'
      ? t('+ Request pickup')
      : t('+ Create report');

  const mobileTabThird =
    activePortal === 'package_picker'
      ? { to: '/dashboard', label: t('Analytics'), icon: BarChart3 }
      : activePortal === 'package_sender'
      ? { to: '/payments', label: t('Payments'), icon: CreditCard }
      : { to: '/trips', label: t('Trips'), icon: Plane };

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-dash-divider bg-dash-surface px-4 py-4 text-dash-text lg:rounded-none lg:border-0 lg:py-5">
      {/* Top Brand Logo */}
      <div className="mb-5 flex items-center justify-between px-1">
        <Link to="/" onClick={() => setMobileOpen(false)} className="flex items-center gap-3">
          <BrandLogo size="sm" />
          <div className="min-w-0">
            <div className="truncate text-[20px] font-semibold leading-tight tracking-[-0.02em] text-dash-text">
              {t('Shanta')}
            </div>
            <div className="truncate text-[11px] font-medium text-dash-muted">{portalLabel}</div>
          </div>
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-[8px] p-1.5 text-dash-muted transition hover:bg-dash-surfaceAlt hover:text-dash-text lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Search Input */}
      <form onSubmit={handleSearch} className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
        <input
          ref={searchInputRef}
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('Search for...')}
          className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2 pl-9 pr-11 text-[13px] text-dash-text focus:border-[#6C72FF] focus:outline-none"
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-dash-border bg-dash-surfaceAlt px-1.5 py-0.5 text-[10px] font-semibold text-dash-muted">
          ⌘K
        </span>
      </form>

      {/* Grouped Vertical Navigation with Accordion */}
      <nav className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {renderGroupSection(
          'home',
          'Overview',
          <>
            {renderNavLink({
              to: '/',
              label:
                activePortal === 'package_picker'
                  ? 'Picker Home'
                  : activePortal === 'package_sender'
                  ? 'Sender Home'
                  : 'Dashboard',
              icon: LayoutDashboard,
              chevron: true,
              iconColor: 'text-[#6C72FF]',
            })}
            {activePortal === 'package_picker' &&
              renderNavLink({ to: '/dashboard', label: 'Analytics', icon: BarChart3, iconColor: 'text-cyan-400' })}
          </>
        )}

        {renderGroupSection(
          'operations',
          'Operations',
          activePortal === 'package_sender' ? (
            <>
              {renderNavLink({ to: '/packages', label: 'Packages', icon: Package, chevron: true, iconColor: 'text-indigo-400' })}
              {renderNavLink({ to: '/customers', label: 'Customers', icon: Users, iconColor: 'text-violet-400' })}
              {renderNavLink({ to: '/notes', label: 'Order Notes', icon: StickyNote, iconColor: 'text-amber-400' })}
              {renderNavLink({ to: '/inventory', label: 'Inventory', icon: Boxes, iconColor: 'text-teal-400' })}
            </>
          ) : (
            OPERATIONS_NAV.map(renderNavLink)
          )
        )}

        {renderGroupSection(
          'financial',
          'Financial',
          activePortal === 'package_sender' ? (
            <>
              {renderNavLink({ to: '/sales', label: 'Sales', icon: ShoppingBag, iconColor: 'text-fuchsia-400' })}
              {renderNavLink({ to: '/payments', label: 'Payments Summary', icon: CreditCard, iconColor: 'text-emerald-400' })}
              {renderNavLink({ to: '/support', label: 'Contact / Support', icon: Headphones, iconColor: 'text-sky-400' })}
            </>
          ) : (
            <>{FINANCIAL_NAV.map(renderNavLink)}</>
          )
        )}

        {renderGroupSection(
          'analytics',
          activePortal === 'admin'
            ? 'Administration'
            : activePortal === 'package_sender'
            ? 'Account'
            : 'Analytics',
          <>
            {activePortal !== 'package_sender' &&
              renderNavLink({ to: '/reports', label: 'Reports', icon: FileBarChart2, chevron: true, iconColor: 'text-cyan-400' })}
            {activePortal === 'admin' && ADMIN_CONTROL_NAV.map(renderNavLink)}
            {activePortal !== 'admin' &&
              renderNavLink({ to: '/settings', label: 'Settings', icon: Settings, iconColor: 'text-indigo-400' })}
          </>
        )}
      </nav>

      {/* Sidebar Language & Theme Controls */}
      <div className="mt-3 space-y-2 border-t border-dash-divider pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
            {t('Language')}
          </span>
          <LanguageSwitcher compact />
        </div>
        <ThemeToggle variant="pill" className="grid w-full grid-cols-2" />
      </div>

      {/* Bottom Pinned User Profile Block */}
      <div className="mt-3 border-t border-dash-divider pt-3">
        <div className="flex items-center justify-between gap-2 rounded-[10px] border border-dash-border/70 bg-dash-input px-3 py-2.5">
          <Link
            to="/settings"
            onClick={() => setMobileOpen(false)}
            className="group flex min-w-0 flex-1 items-center gap-2.5"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] to-[#CB3CFF] text-xs font-bold text-white">
              {initials}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[13px] font-semibold text-dash-text group-hover:text-dash-primaryText">
                {user?.full_name || user?.username}
              </div>
              <div className="truncate text-[11px] font-medium text-dash-primaryText">
                {t('Account settings')}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={logout}
            title={t('Sign out')}
            className="rounded-[8px] p-1.5 text-dash-muted transition duration-200 hover:bg-dash-danger/15 hover:text-dash-danger"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[100dvh] w-full max-w-full overflow-x-clip bg-dash-canvas text-dash-text">
      {/* Fixed Left Sidebar */}
      <aside className="hidden w-[256px] shrink-0 border-r border-dash-divider bg-dash-surface lg:block">
        <div className="sticky top-0 h-[100dvh]">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex h-[100dvh] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t('Navigation menu')}
        >
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-lg"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 flex h-full w-[min(19.5rem,86vw)] shrink-0 p-2.5 sm:p-3">
            <div className="h-full min-h-0 w-full">{sidebarContent}</div>
          </div>
        </div>
      )}

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-dash-canvas">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-30 flex flex-col gap-2.5 border-b border-dash-divider bg-dash-surface/95 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-md lg:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <button
                onClick={() => setMobileOpen(true)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-dash-border bg-dash-input text-dash-text"
                aria-label={t('Open menu')}
              >
                <Menu className="h-4 w-4" />
              </button>
              <Link to="/" className="flex min-w-0 items-center gap-2">
                <BrandLogo size="sm" />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold leading-tight tracking-[-0.02em] text-dash-text">
                    {t('Shanta')}
                  </div>
                  <div className="truncate text-[11px] font-medium text-dash-muted">
                    {pageTitle}
                  </div>
                </div>
              </Link>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                title={t('Notifications')}
                aria-label={t('Notifications')}
                className="relative flex h-9 w-9 items-center justify-center rounded-[8px] border border-dash-border bg-dash-input text-dash-muted hover:text-dash-text"
              >
                <Bell className="h-4 w-4" />
                {pendingApprovals.length > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#6C72FF] ring-2 ring-dash-input" />
                )}
              </button>
              <button
                onClick={logout}
                title={t('Sign out')}
                className="flex h-9 items-center gap-1 rounded-[8px] border border-dash-border bg-dash-input pl-1 pr-2 text-xs font-semibold text-dash-text"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] to-[#CB3CFF] text-[11px] font-bold text-white">
                  {initials}
                </span>
                <LogOut className="h-3.5 w-3.5 text-dash-muted" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSearch} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activePortal === 'package_sender'
                    ? t('Search tracking ID or item...')
                    : t('Search packages, trips, customers...')
                }
                className="h-10 w-full rounded-[8px] border border-dash-border bg-dash-input pl-9 pr-3 text-sm text-dash-text"
              />
            </div>
            <button
              type="submit"
              aria-label="Search"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[#3A36DB] text-white transition active:scale-95"
            >
              <Search className="h-4 w-4" />
            </button>
          </form>
        </header>

        {/* Desktop Top Header Bar */}
        <header className="sticky top-0 z-20 hidden items-center justify-between gap-4 border-b border-dash-divider bg-dash-canvas/90 px-8 py-4 backdrop-blur-md lg:flex">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[13px] font-medium text-dash-muted">
              <Link to="/" className="transition hover:text-dash-text">
                {t('Dashboard')}
              </Link>
              {location.pathname !== '/' && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-dash-muted/60" />
                  <span className="truncate text-dash-text">{pageTitle}</span>
                </>
              )}
            </div>
            <h2 className="mt-0.5 truncate text-[24px] font-semibold leading-tight tracking-[-0.02em] text-dash-text">
              {pageTitle}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-full border border-[#6C72FF]/25 bg-gradient-to-r from-emerald-500/10 via-sky-500/10 to-violet-500/10 px-3.5 py-1.5 text-xs font-semibold text-dash-text">
              <Calendar className="h-3.5 w-3.5 text-cyan-400" />
              <span className="tabular-nums">
                <span className="text-emerald-400">ETB</span> · <span className="text-sky-400">USD</span> ·{' '}
                <span className="text-amber-400">AED</span>
              </span>
            </div>

            <Link
              to={quickCtaTo}
              className="group relative inline-flex items-center gap-2 overflow-hidden whitespace-nowrap rounded-[8px] bg-gradient-to-r from-[#3A36DB] via-[#5850EC] to-[#8B5CF6] px-4 py-2 text-[13px] font-semibold text-white transition-all duration-200 ease-smooth hover:-translate-y-0.5 hover:scale-[1.02] hover:brightness-110 hover:shadow-[0_8px_24px_rgba(99,102,241,0.45)] active:translate-y-0 active:scale-[0.98]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full"
              />
              {headerCtaLabel}
            </Link>

            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              title={t('Notifications')}
              aria-label={t('Notifications')}
              className="relative flex h-9 w-9 items-center justify-center rounded-[8px] border border-dash-border bg-dash-surface text-dash-muted transition-all duration-200 hover:-translate-y-0.5 hover:border-[#6C72FF]/50 hover:text-dash-text hover:shadow-[0_4px_12px_rgba(108,114,255,0.2)]"
            >
              <Bell className="h-4 w-4" />
              <span
                className={`absolute right-2 top-2 h-2 w-2 rounded-full ${
                  pendingApprovals.length > 0
                    ? 'bg-[#6C72FF] ring-2 ring-dash-surface'
                    : 'bg-[#3A36DB]/60'
                }`}
              />
            </button>

            <Link
              to="/settings"
              title={user?.full_name || t('Account settings')}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] to-[#CB3CFF] text-xs font-bold text-white ring-2 ring-dash-border transition hover:ring-[#6C72FF]"
            >
              {initials}
            </Link>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="min-w-0 flex-1 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-8 lg:py-7">
          {children}
        </main>
      </div>

      {/* Header Notification Bell Popover */}
      {notifOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-950/65 backdrop-blur-md"
            onClick={() => setNotifOpen(false)}
          />
          <div className="dash-glass fixed right-4 top-[max(4rem,calc(env(safe-area-inset-top)+3.25rem))] z-50 w-[min(22rem,calc(100vw-2rem))] overscroll-contain rounded-[14px] border p-4 shadow-glass lg:right-8 lg:top-20">
            <div className="mb-3 flex items-center justify-between border-b border-dash-divider pb-2.5">
              <span className="text-sm font-semibold text-dash-text">{t('Notifications')}</span>
              {pendingApprovals.length > 0 ? (
                <span className="rounded-full bg-[#3A36DB]/15 px-2.5 py-0.5 text-[11px] font-semibold text-dash-primaryText">
                  {t('{count} confirm receipt', { count: pendingApprovals.length })}
                </span>
              ) : (
                <span className="text-[11px] font-medium text-dash-muted">{t('All caught up')}</span>
              )}
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="py-4 text-center text-xs text-dash-muted">
                {t('No delivered packages awaiting your receipt confirmation right now.')}
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {pendingApprovals.map((pkg) => (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      navigate('/packages');
                    }}
                    className="flex w-full items-start gap-2.5 rounded-xl border border-dash-border bg-dash-input p-2.5 text-left transition hover:border-[#6C72FF]/50 hover:bg-dash-surfaceAlt"
                  >
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#3A36DB] text-white">
                      <Package className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-dash-text">
                        {t('Package delivered — confirm you received it')}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-dash-muted">
                        {pkg.package_code} · {pkg.item_name} ({pkg.weight_kg} kg)
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 border-t border-dash-divider pt-2.5 text-right">
              <Link
                to="/packages"
                onClick={() => setNotifOpen(false)}
                className="text-xs font-semibold text-dash-primaryText hover:underline"
              >
                {t('Open Packages Page →')}
              </Link>
            </div>
          </div>
        </>
      )}

      {/* Mobile Floating Bottom Navigation Bar */}
      {!mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-2.5 bottom-[max(0.625rem,env(safe-area-inset-bottom))] z-40 flex items-center justify-between gap-1 rounded-full border border-dash-border bg-dash-surface/95 px-2 py-1.5 shadow-glass backdrop-blur-md lg:hidden"
        >
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-1 text-[10px] font-semibold transition ${
                isActive ? 'text-dash-text' : 'text-dash-muted'
              }`
            }
          >
            <Home className="h-4 w-4 shrink-0" />
            <span className="w-full truncate text-center">{t('Home')}</span>
          </NavLink>

          <NavLink
            to="/packages"
            className={({ isActive }) =>
              `flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-1 text-[10px] font-semibold transition ${
                isActive ? 'text-dash-text' : 'text-dash-muted'
              }`
            }
          >
            <Package className="h-4 w-4 shrink-0" />
            <span className="w-full truncate text-center">{t('Packages')}</span>
          </NavLink>

          <Link
            to={quickCtaTo}
            aria-label="Quick Action"
            className="flex h-11 w-11 shrink-0 -translate-y-1 items-center justify-center rounded-full bg-gradient-to-br from-[#3A36DB] via-[#6C72FF] to-[#CB3CFF] text-white shadow-[0_4px_16px_rgba(99,102,241,0.55)] ring-4 ring-dash-canvas transition-all duration-200 hover:scale-105 active:scale-90 active:shadow-[0_0_20px_rgba(108,114,255,0.65)]"
          >
            <Plus className="h-5 w-5 stroke-[2.5]" />
          </Link>

          <NavLink
            to={mobileTabThird.to}
            className={({ isActive }) =>
              `flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-1 text-[10px] font-semibold transition ${
                isActive ? 'text-dash-text' : 'text-dash-muted'
              }`
            }
          >
            <mobileTabThird.icon className="h-4 w-4 shrink-0" />
            <span className="w-full truncate text-center">{mobileTabThird.label}</span>
          </NavLink>

          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
            className="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full px-1 py-1 text-[10px] font-semibold text-dash-muted transition-all duration-200 hover:text-dash-text active:scale-90 active:bg-dash-active active:text-dash-text"
          >
            <Menu className="h-4 w-4 shrink-0" />
            <span className="w-full truncate text-center">{t('Menu')}</span>
          </button>
        </nav>
      )}
    </div>
  );
};
