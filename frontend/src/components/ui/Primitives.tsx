import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDownRight, ArrowUpRight, Loader2, Moon, Sun, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { LANGUAGE_META, type Language } from '../../i18n';

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div
    className={`dash-card rounded-[14px] transition-all duration-200 ease-smooth hover:border-[#6C72FF]/50 hover:shadow-[0_10px_28px_rgba(99,102,241,0.14)] ${className}`}
  >
    {children}
  </div>
);

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'gold' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  onPointerDown,
  ...props
}) => {
  const [tapAnimating, setTapAnimating] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const triggerTap = () => {
    if (props.disabled) return;
    setTapAnimating(false);
    window.requestAnimationFrame(() => {
      setTapAnimating(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setTapAnimating(false), 460);
    });
  };

  const base =
    'group relative overflow-hidden inline-flex items-center justify-center gap-2 rounded-[8px] font-semibold text-center transition-all duration-200 ease-smooth disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:scale-100 disabled:hover:shadow-none';
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
  };
  const variants = {
    primary:
      'bg-gradient-to-r from-[#3A36DB] via-[#5850EC] to-[#8B5CF6] text-white hover:brightness-110 hover:-translate-y-0.5 hover:scale-[1.02] hover:shadow-[0_8px_24px_rgba(99,102,241,0.45)] active:brightness-105 active:shadow-[0_6px_20px_rgba(58,54,219,0.45)]',
    secondary:
      'border border-dash-border bg-dash-input text-dash-text hover:-translate-y-0.5 hover:border-[#6C72FF]/60 hover:bg-gradient-to-r hover:from-dash-surfaceAlt hover:to-[#6C72FF]/10 hover:shadow-[0_4px_14px_rgba(108,114,255,0.18)] active:border-[#6C72FF]/60 active:bg-dash-surfaceAlt active:shadow-[0_4px_14px_rgba(108,114,255,0.2)]',
    gold:
      'bg-gradient-to-r from-[#6366F1] via-[#A855F7] to-[#EC4899] text-white hover:-translate-y-0.5 hover:scale-[1.02] hover:shadow-[0_8px_24px_rgba(168,85,247,0.45)] active:shadow-[0_6px_20px_rgba(137,81,255,0.42)]',
    danger:
      'border border-dash-danger/40 bg-gradient-to-r from-rose-500/15 to-red-500/15 text-dash-danger hover:-translate-y-0.5 hover:border-dash-danger/70 hover:from-rose-500/25 hover:to-red-500/25 hover:shadow-[0_4px_14px_rgba(255,90,101,0.28)] active:border-dash-danger/60 active:bg-dash-danger/25',
    ghost:
      'dash-ghost-hover text-dash-muted hover:scale-105 hover:text-dash-text active:bg-dash-surfaceAlt active:text-dash-text',
  };
  const hasShine = variant === 'primary' || variant === 'gold';
  return (
    <button
      onPointerDown={(e) => {
        triggerTap();
        onPointerDown?.(e);
      }}
      className={`${base} ${sizes[size]} ${variants[variant]} ${
        tapAnimating ? 'dash-tap-pop' : ''
      } ${className}`}
      {...props}
    >
      {hasShine && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full ${
            tapAnimating ? 'dash-sheen-active' : ''
          }`}
        />
      )}
      {children}
    </button>
  );
};

export const BrandLogo: React.FC<{
  size?: 'sm' | 'lg';
  className?: string;
}> = ({ size = 'sm', className = '' }) => {
  const { isLight } = useTheme();
  const src = isLight ? '/logo1.jpg' : '/logo2.jpg';
  const dimensions = size === 'lg' ? 'h-16 w-16 rounded-2xl' : 'h-10 w-10 rounded-lg';
  return (
    <img
      src={src}
      alt="Shanta logo"
      className={`shrink-0 object-contain ${dimensions} ${className}`}
    />
  );
};

export const LanguageSwitcher: React.FC<{
  compact?: boolean;
  className?: string;
}> = ({ compact = false, className = '' }) => {
  const { lang, setLang } = useLanguage();
  const options: Language[] = ['en', 'am', 'om'];

  return (
    <div
      role="group"
      aria-label="Language selector"
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border border-dash-border bg-dash-surface p-0.5 text-xs font-semibold ${className}`}
    >
      {options.map((code) => {
        const active = lang === code;
        const meta = LANGUAGE_META[code];
        return (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            title={meta.nativeName}
            className={`rounded-full transition-all duration-200 hover:scale-[1.05] active:scale-95 ${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
            } ${
              active
                ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/45'
                : 'text-dash-muted hover:bg-dash-surfaceAlt/60 hover:text-dash-text'
            }`}
          >
            {meta.code}
          </button>
        );
      })}
    </div>
  );
};

export const ThemeToggle: React.FC<{
  variant?: 'icon' | 'pill';
  className?: string;
}> = ({ variant = 'icon', className = '' }) => {
  const { theme, toggleTheme, setTheme } = useTheme();
  const { t } = useLanguage();
  const isLight = theme === 'light';

  if (variant === 'pill') {
    return (
      <div
        role="group"
        aria-label="Theme mode"
        className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-dash-border bg-dash-input p-1 text-xs font-semibold ${className}`}
      >
        <button
          type="button"
          onClick={() => setTheme('dark')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1 transition-all duration-200 hover:scale-[1.03] active:scale-95 ${
            !isLight
              ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
              : 'text-dash-muted hover:bg-dash-surfaceAlt/60 hover:text-dash-text'
          }`}
        >
          <Moon className="h-3.5 w-3.5 text-[#6C72FF]" />
          <span>{t('Dark')}</span>
        </button>
        <button
          type="button"
          onClick={() => setTheme('light')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1 transition-all duration-200 hover:scale-[1.03] active:scale-95 ${
            isLight
              ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40'
              : 'text-dash-muted hover:bg-dash-surfaceAlt/60 hover:text-dash-text'
          }`}
        >
          <Sun className="h-3.5 w-3.5 text-amber-500" />
          <span>{t('Light')}</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isLight ? t('Switch to Dark Mode') : t('Switch to Light Mode')}
      aria-label={isLight ? t('Switch to Dark Mode') : t('Switch to Light Mode')}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-dash-border bg-dash-surface text-dash-muted transition-all duration-200 hover:-translate-y-0.5 hover:border-[#6C72FF]/50 hover:text-dash-text hover:shadow-[0_4px_12px_rgba(108,114,255,0.2)] active:translate-y-0 ${className}`}
    >
      {isLight ? (
        <Moon className="h-4 w-4 text-dash-primaryText" />
      ) : (
        <Sun className="h-4 w-4 text-amber-400" />
      )}
    </button>
  );
};

export const TrendBadge: React.FC<{
  value: string;
  direction?: 'up' | 'down';
  className?: string;
}> = ({ value, direction = 'up', className = '' }) => {
  const isUp = direction === 'up';
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
        isUp ? 'bg-[#05C168]/15 text-dash-success' : 'bg-[#FF5A65]/15 text-dash-danger'
      } ${className}`}
    >
      <span>{value}</span>
      {isUp ? (
        <ArrowUpRight className="h-3 w-3 shrink-0" />
      ) : (
        <ArrowDownRight className="h-3 w-3 shrink-0" />
      )}
    </span>
  );
};

export const AnimatedNumber: React.FC<{
  value: number;
  formatter?: (val: number) => string;
  duration?: number;
}> = ({ value, formatter = (v) => Math.round(v).toLocaleString(), duration = 550 }) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const startVal = 0;
    const endVal = Number.isFinite(value) ? value : 0;
    if (endVal === 0) {
      setDisplay(0);
      return;
    }
    let rafId = 0;
    const startTime = performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, duration]);

  return <span className="tabular-nums">{formatter(display)}</span>;
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const { ts } = useLanguage();
  const map: Record<string, string> = {
    Planning: 'bg-amber-500/15 text-amber-500 dark:text-amber-300 border-amber-500/30',
    Ongoing: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
    Completed: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
    'Pending Sender Approval': 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
    'Collected in Dubai': 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
    'In transit': 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30',
    'Arrived in Ethiopia': 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300 border-fuchsia-500/30',
    'Ready for delivery': 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30',
    Delivered: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
    Cancelled: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
    'Available in Ethiopia': 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
    'In Dubai': 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30',
    'Partially sold': 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
    'Sold out': 'bg-dash-muted/12 text-dash-muted border-dash-muted/25',
    Paid: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
    Partial: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
    Unpaid: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  };
  const cls = map[status] || 'bg-dash-surfaceAlt text-dash-muted border-dash-border';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
      {ts(status)}
    </span>
  );
};

export const LoadingState: React.FC<{ label?: string }> = ({ label }) => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col items-center justify-center py-16 text-dash-muted">
      <Loader2 className="h-7 w-7 animate-spin text-dash-primaryText" />
      <p className="mt-3 text-sm font-medium">{label || t('Loading...')}</p>
    </div>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="rounded-[14px] border border-dashed border-dash-border bg-dash-input/70 px-6 py-12 text-center">
    <h3 className="text-base font-semibold text-dash-text">{title}</h3>
    <p className="mx-auto mt-1 max-w-md text-sm text-dash-muted">{description}</p>
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

export const ErrorBanner: React.FC<{ message: string; onDismiss?: () => void }> = ({
  message,
  onDismiss,
}) => (
  <div className="flex items-center justify-between gap-3 rounded-xl border border-dash-danger/30 bg-dash-danger/12 px-4 py-3 text-sm text-dash-danger">
    <div className="flex items-center gap-2">
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
    {onDismiss && (
      <button onClick={onDismiss} className="rounded-lg p-1 transition hover:bg-dash-danger/20">
        <X className="h-4 w-4" />
      </button>
    )}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
  error?: string;
  onClearError?: () => void;
}> = ({ open, onClose, title, children, maxWidth = 'max-w-xl', error, onClearError }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/75 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-lg sm:p-4">
      <div
        className={`relative my-auto max-h-[90dvh] w-full ${maxWidth} overflow-y-auto overscroll-contain rounded-2xl border border-dash-border bg-dash-surface p-4 shadow-glass ring-1 ring-[#6C72FF]/25 sm:p-6`}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-1 rounded-t-2xl bg-gradient-to-r from-[#3A36DB] via-[#CB3CFF] to-[#06B6D4]" />
        <div className="mb-4 flex items-center justify-between border-b border-dash-divider pb-3.5">
          <h2 className="text-lg font-semibold text-dash-text">{title}</h2>
          <button
            onClick={onClose}
            className="dash-ghost-hover rounded-lg p-1.5 text-dash-muted transition hover:text-dash-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {error && (
          <div className="mb-4">
            <ErrorBanner message={error} onDismiss={onClearError} />
          </div>
        )}
        {children}
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}> = ({ open, title, message, confirmLabel, onConfirm, onCancel, loading }) => {
  const { t } = useLanguage();
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <p className="text-sm text-dash-muted">{message}</p>
      <div className="mt-6 flex flex-wrap-reverse justify-end gap-2.5 sm:gap-3">
        <Button variant="secondary" onClick={onCancel} disabled={loading}>
          {t('Cancel')}
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={loading}>
          {loading ? t('Processing...') : confirmLabel || t('Confirm')}
        </Button>
      </div>
    </Modal>
  );
};
