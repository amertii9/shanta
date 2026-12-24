import { AM_TRANSLATIONS } from './am';
import { OM_TRANSLATIONS } from './om';
import type { TranslationKey } from './am-types';

export type Language = 'en' | 'am' | 'om';
export type { TranslationKey };

export const LANGUAGE_META: Record<Language, { code: string; nativeName: string; englishName: string }> = {
  en: { code: 'EN', nativeName: 'English', englishName: 'English' },
  am: { code: 'አማ', nativeName: 'አማርኛ', englishName: 'Amharic' },
  om: { code: 'OM', nativeName: 'Afaan Oromoo', englishName: 'Afaan Oromo' },
};

const DICTIONARIES: Record<Exclude<Language, 'en'>, Record<TranslationKey, string>> = {
  am: AM_TRANSLATIONS,
  om: OM_TRANSLATIONS,
};

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`
  );
}

export function translate(
  lang: Language,
  key: string,
  vars?: Record<string, string | number>
): string {
  if (lang === 'en') {
    return interpolate(key, vars);
  }
  const dict = DICTIONARIES[lang] as Record<string, string>;
  const raw = dict[key] ?? key;
  return interpolate(raw, vars);
}

const EXPENSE_TYPE_LABELS: Record<string, TranslationKey> = {
  trip_expense: 'Trip',
  package_service_expense: 'Package Service Share',
  personal_inventory_expense: 'Personal Resale Share',
  general_business_expense: 'General',
};

export function translateStatus(lang: Language, status: string): string {
  if (!status || lang === 'en') return status;
  const dict = DICTIONARIES[lang] as Record<string, string>;
  return dict[status] ?? status;
}

export function translateExpenseType(lang: Language, expenseType: string): string {
  if (lang === 'en') return expenseType.replace(/_/g, ' ');
  if (expenseType === 'trip_expense') return lang === 'am' ? 'የጉዞ ወጪ' : 'Baasii Imalaa';
  if (expenseType === 'package_service_expense') return lang === 'am' ? 'የፓኬጅ አገልግሎት ወጪ' : 'Baasii Tajaajila Paakeejii';
  if (expenseType === 'personal_inventory_expense') return lang === 'am' ? 'የግል ክምችት ወጪ' : 'Baasii Kuusaa Dhuunfaa';
  if (expenseType === 'general_business_expense') return lang === 'am' ? 'አጠቃላይ የንግድ ወጪ' : 'Baasii Daldalaa Waliigalaa';
  const mappedKey = EXPENSE_TYPE_LABELS[expenseType];
  return mappedKey ? translate(lang, mappedKey) : expenseType.replace(/_/g, ' ');
}
