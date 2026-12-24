import React, { useState } from 'react';
import { Lock, Mail, Package, Phone, Truck, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { BrandLogo, Button, ErrorBanner, LanguageSwitcher, ThemeToggle } from '../components/ui/Primitives';

type SignupPortalRole = 'package_picker' | 'package_sender';

export const LoginPage: React.FC = () => {
  const { login, register } = useAuth();
  const { t } = useLanguage();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [selectedRole, setSelectedRole] = useState<SignupPortalRole>('package_picker');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(username, password);
      } else {
        await register({
          username,
          email,
          phone_number: phoneNumber,
          full_name: fullName,
          password,
          role: selectedRole,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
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
        <div className="mb-6 text-center">
          <BrandLogo size="lg" className="mx-auto mb-3" />
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t('Shanta')}
          </h1>
          <p className="mt-1 text-[13px] text-dash-muted">
            {t('Dubai ↔ Ethiopia · Admin, Package Picker & Sender Portals')}
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-[10px] border border-dash-border bg-dash-input p-1 text-sm font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`min-h-[40px] rounded-[8px] px-2 py-2 transition-all duration-200 ${
              mode === 'login'
                ? 'bg-[#3A36DB] text-white shadow-[0_4px_14px_rgba(58,54,219,0.35)]'
                : 'text-dash-muted hover:text-dash-text'
            }`}
          >
            {t('Sign In')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`min-h-[40px] rounded-[8px] px-2 py-2 transition-all duration-200 ${
              mode === 'register'
                ? 'bg-[#3A36DB] text-white shadow-[0_4px_14px_rgba(58,54,219,0.35)]'
                : 'text-dash-muted hover:text-dash-text'
            }`}
          >
            {t('Create Account')}
          </button>
        </div>

        {error && (
          <div className="mb-4">
            <ErrorBanner message={error} onDismiss={() => setError('')} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                  {t('Choose Account Role (One Role Per Account)')}
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {[
                    {
                      id: 'package_picker' as SignupPortalRole,
                      label: t('Package Picker'),
                      sub: t('Collect in Dubai & deliver'),
                      icon: Truck,
                    },
                    {
                      id: 'package_sender' as SignupPortalRole,
                      label: t('Package Sender'),
                      sub: t('Track & request pickups'),
                      icon: Package,
                    },
                  ].map(({ id, label, sub, icon: Icon }) => {
                    const active = selectedRole === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSelectedRole(id)}
                        className={`flex min-h-[60px] items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-200 ${
                          active
                            ? 'border-[#6C72FF] bg-[#3A36DB]/15 text-dash-text'
                            : 'border-dash-border bg-dash-input text-dash-muted hover:border-[#6C72FF]/40 hover:text-dash-text'
                        }`}
                      >
                        <Icon
                          className={`h-5 w-5 shrink-0 ${
                            active ? 'text-dash-primaryText' : 'text-dash-muted'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold leading-tight text-dash-text">
                            {label}
                          </div>
                          <div className="text-[11px] text-dash-muted">{sub}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 rounded-lg border border-dash-border/70 bg-dash-input px-3 py-2 text-[11px] text-dash-muted">
                  {t('Note: Picker and Sender roles use separate accounts. If you register as a Picker, open a separate account when you need Sender access.')}
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                  {t('Full Name')}
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
                  placeholder={t('Your full name')}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                  {t('Email Address')}
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2.5 pl-10 pr-3 text-sm text-dash-text"
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                  {t('Phone Number (recommended for package linking)')}
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2.5 pl-10 pr-3 text-sm text-dash-text"
                    placeholder="+251 9... or +971 5..."
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              {mode === 'login' ? t('Username, Email, or Phone Number') : t('Username')}
            </label>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dash-muted" />
              <input
                type="text"
                required
                minLength={mode === 'register' ? 3 : 1}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2.5 pl-10 pr-3 text-sm text-dash-text"
                placeholder={
                  mode === 'login' ? t('Username, email, or phone number') : t('Choose a username')
                }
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
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-[8px] border border-dash-border bg-dash-input py-2.5 pl-10 pr-3 text-sm text-dash-text"
                placeholder={mode === 'register' ? t('Minimum 8 characters') : t('Enter your password')}
              />
            </div>
          </div>

          <Button type="submit" className="min-h-[48px] w-full text-sm" disabled={submitting}>
            {submitting
              ? mode === 'login'
                ? t('Signing in...')
                : t('Creating account...')
              : mode === 'login'
              ? t('Sign In')
              : selectedRole === 'package_picker'
              ? t('Create Picker Account')
              : t('Create Sender Account')}
          </Button>
        </form>

        <div className="mt-6 border-t border-dash-divider pt-4 text-center text-xs text-dash-muted">
          {t('Single Unified Portal · Sign in as Admin to control the whole system, or sign in as a User, Picker, or Sender.')}
        </div>
      </div>
    </div>
  );
};
