import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, Languages, LogOut, Palette, ShieldCheck, User as UserIcon } from 'lucide-react';
import { apiRequest } from '../api/client';
import { Button, Card, ErrorBanner, LanguageSwitcher, ThemeToggle } from '../components/ui/Primitives';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { usePortal } from '../context/PortalContext';
import { AdminUsersSettingsSection } from '../portals/admin/AdminUsersSettingsSection';
import type { User } from '../types';

export const SettingsPage: React.FC = () => {
  const { user, setCurrentUser, logout } = useAuth();
  const { activePortal, portalLabel } = usePortal();
  const { t } = useLanguage();
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [profileForm, setProfileForm] = useState({
    full_name: user?.full_name || '',
    email: user?.email || '',
    phone_number: user?.phone_number || '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [rateForm, setRateForm] = useState({
    usd_to_etb: user?.default_selling_rates?.usd_to_etb || '',
    aed_to_etb: user?.default_selling_rates?.aed_to_etb || '',
    usd_to_aed: user?.default_selling_rates?.usd_to_aed || '',
  });
  const [savingRates, setSavingRates] = useState(false);
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  useEffect(() => {
    if (user) {
      setProfileForm({
        full_name: user.full_name,
        email: user.email,
        phone_number: user.phone_number || '',
      });
      setRateForm({
        usd_to_etb: user.default_selling_rates?.usd_to_etb || '',
        aed_to_etb: user.default_selling_rates?.aed_to_etb || '',
        usd_to_aed: user.default_selling_rates?.usd_to_aed || '',
      });
    }
  }, [user]);

  const handleSaveSellingRates = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setSavingRates(true);
    try {
      const res = await apiRequest<{ user: User }>('/auth/selling-rates', {
        method: 'PATCH',
        body: JSON.stringify(rateForm),
      });
      setCurrentUser(res.user);
      setMsg(t('Default selling exchange rates saved.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to save default exchange rates'));
    } finally {
      setSavingRates(false);
    }
  };

  const handleClearSellingRates = async () => {
    setError('');
    setMsg('');
    setSavingRates(true);
    try {
      const res = await apiRequest<{ user: User }>('/auth/selling-rates', {
        method: 'PATCH',
        body: JSON.stringify({ usd_to_etb: '0', aed_to_etb: '0', usd_to_aed: '0' }),
      });
      setCurrentUser(res.user);
      setRateForm({ usd_to_etb: '', aed_to_etb: '', usd_to_aed: '' });
      setMsg(t('Default selling exchange rates cleared.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to clear default exchange rates'));
    } finally {
      setSavingRates(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ user: User }>('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      setCurrentUser(res.user);
      setMsg('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Profile update failed');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify(pwForm) });
      setPwForm({ current_password: '', new_password: '' });
      setMsg('Password updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password change failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {user?.role === 'admin' ? t('Admin Settings & User Control') : t('Account Settings')}
          </h1>
          <p className="text-[13px] text-dash-muted">
            {portalLabel}
          </p>
        </div>
        <span className="self-start rounded-full border border-[#6C72FF]/30 bg-[#3A36DB]/15 px-3 py-1 text-xs font-semibold text-dash-primaryText">
          {portalLabel}
        </span>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
      {msg && (
        <div className="rounded-xl border border-dash-success/30 bg-[#05C168]/15 px-4 py-3 text-sm text-dash-success">
          {msg}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Appearance Theme Card */}
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3A36DB]/15 text-dash-primaryText">
              <Palette className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[16px] font-medium text-dash-text">{t('Appearance & Theme')}</div>
              <p className="text-[13px] text-dash-muted">
                {t('Switch between Dashbrd X Dark Mode and Crisp Light Mode across the workspace')}
              </p>
            </div>
          </div>
          <ThemeToggle variant="pill" />
        </Card>

        {/* Language Card */}
        <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#CB3CFF]/15 text-dash-accentText">
              <Languages className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[16px] font-medium text-dash-text">{t('Language')}</div>
              <p className="text-[13px] text-dash-muted">
                {t('Choose your preferred display language across all portals')}
              </p>
            </div>
          </div>
          <LanguageSwitcher />
        </Card>
      </div>

      {/* Optional Default Exchange Rates for Selling Products */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#05C168]/15 text-dash-success">
              <ArrowRightLeft className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-medium text-dash-text">
                {t('Default Exchange Rates for Selling Products (Optional)')}
              </h2>
              <p className="text-[13px] text-dash-muted">
                {t('Optionally set your default USD/AED to ETB conversion rates when selling products. Leave blank to use trip or global FX rates instead.')}
              </p>
            </div>
          </div>
          {(user?.default_selling_rates?.usd_to_etb ||
            user?.default_selling_rates?.aed_to_etb ||
            user?.default_selling_rates?.usd_to_aed) && (
            <span className="rounded-full border border-[#05C168]/30 bg-[#05C168]/15 px-3 py-1 text-xs font-semibold text-dash-success">
              {t('Custom defaults active')}
            </span>
          )}
        </div>

        <form onSubmit={handleSaveSellingRates} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('1 USD = ? ETB (optional)')}
              </label>
              <input
                type="number"
                step="0.0001"
                min="0"
                placeholder={t('e.g. 155')}
                value={rateForm.usd_to_etb}
                onChange={(e) => setRateForm((prev) => ({ ...prev, usd_to_etb: e.target.value }))}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('1 AED = ? ETB (optional)')}
              </label>
              <input
                type="number"
                step="0.0001"
                min="0"
                placeholder={
                  Number(rateForm.usd_to_etb) > 0 && Number(rateForm.usd_to_aed) > 0
                    ? `${t('Auto')}: ${(Number(rateForm.usd_to_etb) / Number(rateForm.usd_to_aed)).toFixed(4)}`
                    : t('e.g. 42.25')
                }
                value={rateForm.aed_to_etb}
                onChange={(e) => setRateForm((prev) => ({ ...prev, aed_to_etb: e.target.value }))}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('1 USD = ? AED (optional)')}
              </label>
              <input
                type="number"
                step="0.0001"
                min="0"
                placeholder={t('e.g. 3.67')}
                value={rateForm.usd_to_aed}
                onChange={(e) => setRateForm((prev) => ({ ...prev, usd_to_aed: e.target.value }))}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" className="min-h-[44px]" disabled={savingRates}>
              {savingRates ? t('Saving...') : t('Save Default Rates')}
            </Button>
            {(rateForm.usd_to_etb || rateForm.aed_to_etb || rateForm.usd_to_aed) && (
              <Button
                type="button"
                variant="secondary"
                className="min-h-[44px]"
                disabled={savingRates}
                onClick={handleClearSellingRates}
              >
                {t('Clear Optional Rates')}
              </Button>
            )}
          </div>
        </form>
      </Card>

      {activePortal === 'admin' && user?.role === 'admin' && (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <div className="text-[16px] font-medium text-dash-text">{t('Admin Control Tools')}</div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <Link
                to="/users"
                className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-dash-text transition hover:border-[#6C72FF]/50"
              >
                {t('Users & Access')}
              </Link>
              <Link
                to="/user-expenses"
                className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-dash-text transition hover:border-[#6C72FF]/50"
              >
                {t('User Expenses')}
              </Link>
              <Link
                to="/user-trips"
                className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-dash-text transition hover:border-[#6C72FF]/50"
              >
                {t('User Trips')}
              </Link>
              <Link
                to="/audit-logs"
                className="rounded-[8px] border border-dash-border bg-dash-input px-3 py-2 text-dash-text transition hover:border-[#6C72FF]/50"
              >
                {t('Audit Logs')}
              </Link>
              <Link
                to="/backups"
                className="rounded-[8px] bg-[#3A36DB] px-3 py-2 text-white transition hover:bg-[#4945EC]"
              >
                {t('Backups & Security')}
              </Link>
            </div>
          </Card>
          <AdminUsersSettingsSection />
        </>
      )}

      {(activePortal === 'package_picker' || activePortal === 'package_sender') && (
        <Card className="flex flex-col justify-between gap-3 p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[16px] font-medium text-dash-text">{t('Separate Account Per Role')}</h2>
            <p className="text-[13px] text-dash-muted">
              {t('Note: Picker and Sender roles use separate accounts. If you register as a Picker, open a separate account when you need Sender access.')}
            </p>
          </div>
          <Button variant="secondary" onClick={logout} className="min-h-[44px] shrink-0">
            <LogOut className="h-4 w-4" /> {t('Sign Out & Use Another Account')}
          </Button>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserIcon className="h-5 w-5 text-dash-primaryText" />
              <h2 className="text-[16px] font-medium text-dash-text">{t('Your Profile')}</h2>
            </div>
            <span className="rounded-full border border-dash-border bg-dash-input px-2.5 py-0.5 text-xs font-semibold capitalize text-dash-primaryText">
              @{user?.username} · {user?.role}
            </span>
          </div>
          <form onSubmit={handleUpdateProfile} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Full Name')}</label>
              <input
                type="text"
                required
                value={profileForm.full_name}
                onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('Email Address')}
              </label>
              <input
                type="email"
                required
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Phone Number')}</label>
              <input
                type="tel"
                value={profileForm.phone_number}
                onChange={(e) => setProfileForm({ ...profileForm, phone_number: e.target.value })}
                placeholder="+251..."
                className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
              />
            </div>
            <Button type="submit" className="min-h-[44px] w-full sm:w-auto" disabled={savingProfile}>
              {savingProfile ? t('Saving...') : t('Save Profile')}
            </Button>
          </form>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-dash-accentText" />
            <h2 className="text-[16px] font-medium text-dash-text">{t('Change Password')}</h2>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              required
              placeholder="Current Password"
              value={pwForm.current_password}
              onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
              className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder={t('Minimum 8 characters')}
              value={pwForm.new_password}
              onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
              className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <Button type="submit" className="min-h-[44px] w-full sm:w-auto">
              {t('Update Password')}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
};
