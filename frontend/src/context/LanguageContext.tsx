import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  translate,
  translateExpenseType,
  translateStatus,
  type Language,
} from '../i18n';

interface LanguageContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  ts: (status: string) => string;
  tx: (expenseType: string) => string;
}

const STORAGE_KEY = 'shanta_sira_lang';

function getInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === 'en' || stored === 'am' || stored === 'om') return stored;
  return 'en';
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(getInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'en' || e.newValue === 'am' || e.newValue === 'om')) {
        setLangState(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setLang = (next: Language) => setLangState(next);
  const t = (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
  const ts = (status: string) => translateStatus(lang, status);
  const tx = (expenseType: string) => translateExpenseType(lang, expenseType);

  return (
    <LanguageContext.Provider value={{ lang, setLang, t, ts, tx }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used inside LanguageProvider');
  }
  return ctx;
}
