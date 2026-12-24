import React, { useState } from 'react';
import { Lock, User as UserIcon } from 'lucide-react';
import { useAuth } from '@shared/context/AuthContext';
import { useLanguage } from '@shared/context/LanguageContext';
import { BrandLogo, Button, ErrorBanner, LanguageSwitcher, ThemeToggle } from '@shared/components/ui/Primitives';

export const AdminLoginPage: React.FC = () => {
  const { login } = useAuth();
  const { t } = useLanguage();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-x-clip bg-dash-canvas px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-[#3A36DB]/20 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 h-96 w-96 rounded-full bg-[#CB3CFF]/15 blur-[120px]" />

      <div className="relative z-20 mb-4 flex w-full max-w-md flex-wrap items-center justify-end gap-2 sm:fixed sm:right-4 sm:top-4 sm:mb-0 sm:w-auto">
        <LanguageSwitcher />
        <ThemeToggle variant="pill" />
      </div>

      <div className="relative w-full max-w-md rounded-2xl border border-dash-border bg-dash-surface p-6 shadow-glass sm:p-8">
        <div className="mb-8 text-center">
          <BrandLogo size="lg" className="mx-auto mb-3" />
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Shanta Sira')} <span className="text-dash-primaryText">· {t('Administrator')}</span>
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Administrator Control Center · Restricted Access')}
          </p>
        </div>

        {error && (
          <div className="mb-4">
            <ErrorBanner message={error} onDismiss={() => setError('')} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              {t('Admin Username, Email, or Phone')}
            </label>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2.5 pl-10 pr-3 text-sm text-dash-text"
                placeholder="admin"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              {t('Password')}
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2.5 pl-10 pr-3 text-sm text-dash-text"
                placeholder={t('Enter admin password')}
              />
            </div>
          </div>

          <Button type="submit" className="min-h-[48px] w-full text-sm" disabled={submitting}>
            {submitting ? t('Verifying Admin...') : t('Sign In to Admin Portal')}
          </Button>
        </form>
      </div>
    </div>
  );
};
