import type { Currency, ExchangeRate, SellingExchangeRates } from '../types';

export interface ActiveRateSet {
  usdToEtb: number;
  usdToAed: number;
  aedToEtb: number;
}

export function resolveActiveRates(rates: ExchangeRate[], tripId?: string): ActiveRateSet {
  const tripRate = tripId ? rates.find((r) => r.trip_id === tripId) : undefined;
  const globalRate = rates.find((r) => !r.trip_id) || rates[0];
  const chosen = tripRate || globalRate;

  const usdToEtb = chosen && Number(chosen.usd_to_etb) > 0 ? Number(chosen.usd_to_etb) : 0;
  const usdToAed = chosen && Number(chosen.usd_to_aed) > 0 ? Number(chosen.usd_to_aed) : 0;
  const aedToEtb =
    chosen && Number(chosen.aed_to_etb) > 0
      ? Number(chosen.aed_to_etb)
      : usdToEtb > 0 && usdToAed > 0
        ? usdToEtb / usdToAed
        : 0;

  return { usdToEtb, usdToAed, aedToEtb };
}

/**
 * Applies an explicitly entered currency-pair exchange rate onto an ActiveRateSet
 * so live currency calculations always reflect the rate typed by the user.
 */
export function applyPairRateOverride(
  baseRates: ActiveRateSet,
  sourceCurrency: Currency,
  targetCurrency: Currency,
  enteredRate: number
): ActiveRateSet {
  if (!Number.isFinite(enteredRate) || enteredRate <= 0 || sourceCurrency === targetCurrency) {
    return baseRates;
  }
  const pair = new Set<Currency>([sourceCurrency, targetCurrency]);
  if (pair.has('ETB') && pair.has('USD')) {
    const aedToEtb = baseRates.usdToAed > 0 ? enteredRate / baseRates.usdToAed : baseRates.aedToEtb;
    return { ...baseRates, usdToEtb: enteredRate, aedToEtb };
  }
  if (pair.has('ETB') && pair.has('AED')) {
    const usdToEtb = baseRates.usdToAed > 0 ? enteredRate * baseRates.usdToAed : baseRates.usdToEtb;
    return { ...baseRates, aedToEtb: enteredRate, usdToEtb };
  }
  // USD <-> AED
  const aedToEtb = baseRates.usdToEtb > 0 ? baseRates.usdToEtb / enteredRate : baseRates.aedToEtb;
  return { ...baseRates, usdToAed: enteredRate, aedToEtb };
}

/**
 * Resolves the exchange rate set for selling products: applies the user's optional
 * Settings defaults first (derived AED->ETB if needed), falling back to trip/global FX rates.
 */
export function resolveSellingRates(
  userSellingRates: SellingExchangeRates | undefined,
  rates: ExchangeRate[],
  tripId?: string
): ActiveRateSet {
  const base = resolveActiveRates(rates, tripId);
  const customUsdToEtb =
    userSellingRates?.usd_to_etb && Number(userSellingRates.usd_to_etb) > 0
      ? Number(userSellingRates.usd_to_etb)
      : undefined;
  const customUsdToAed =
    userSellingRates?.usd_to_aed && Number(userSellingRates.usd_to_aed) > 0
      ? Number(userSellingRates.usd_to_aed)
      : undefined;
  const customAedToEtb =
    userSellingRates?.aed_to_etb && Number(userSellingRates.aed_to_etb) > 0
      ? Number(userSellingRates.aed_to_etb)
      : customUsdToEtb && customUsdToAed
        ? customUsdToEtb / customUsdToAed
        : undefined;

  return {
    usdToEtb: customUsdToEtb ?? base.usdToEtb,
    usdToAed: customUsdToAed ?? base.usdToAed,
    aedToEtb: customAedToEtb ?? base.aedToEtb,
  };
}

export function formatRateInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return Number(value.toFixed(4)).toString();
}

export function getPairRateMeta(
  sourceCurrency: Currency,
  targetCurrency: Currency,
  activeRates: ActiveRateSet
): { defaultRate: number; label: string } {
  if (sourceCurrency === targetCurrency) {
    return {
      defaultRate: 1,
      label: `Exchange Rate (1 ${sourceCurrency} = 1 ${targetCurrency})`,
    };
  }
  const pair = new Set<Currency>([sourceCurrency, targetCurrency]);
  if (pair.has('ETB') && pair.has('USD')) {
    return {
      defaultRate: activeRates.usdToEtb,
      label: 'Exchange Rate (1 USD = ? ETB)',
    };
  }
  if (pair.has('ETB') && pair.has('AED')) {
    return {
      defaultRate: activeRates.aedToEtb,
      label: 'Exchange Rate (1 AED = ? ETB)',
    };
  }
  return {
    defaultRate: activeRates.usdToAed,
    label: 'Exchange Rate (1 USD = ? AED)',
  };
}

export function computeTargetAmountFromRate(
  sourceCurrency: Currency,
  targetCurrency: Currency,
  sourceAmount: number,
  rate: number
): number | null {
  if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) return null;
  if (!Number.isFinite(rate) || rate <= 0) return null;

  if (sourceCurrency === targetCurrency) return sourceAmount;
  if (sourceCurrency === 'ETB' && (targetCurrency === 'USD' || targetCurrency === 'AED')) {
    return sourceAmount / rate;
  }
  if ((sourceCurrency === 'USD' || sourceCurrency === 'AED') && targetCurrency === 'ETB') {
    return sourceAmount * rate;
  }
  if (sourceCurrency === 'USD' && targetCurrency === 'AED') {
    return sourceAmount * rate;
  }
  if (sourceCurrency === 'AED' && targetCurrency === 'USD') {
    return sourceAmount / rate;
  }
  return null;
}

export interface ThreeCurrencyBreakdown {
  etb: number | null;
  usd: number | null;
  aed: number | null;
  thirdCurrency: Currency;
  thirdAmount: number | null;
}

export function computeThreeCurrencyBreakdown(
  sourceCurrency: Currency,
  targetCurrency: Currency,
  sourceAmount: number,
  targetAmount: number,
  activeRates: ActiveRateSet
): ThreeCurrencyBreakdown {
  const allCurrencies: Currency[] = ['ETB', 'USD', 'AED'];
  const thirdCurrency: Currency =
    sourceCurrency !== targetCurrency
      ? (allCurrencies.find((c) => c !== sourceCurrency && c !== targetCurrency) as Currency)
      : sourceCurrency === 'ETB'
      ? 'USD'
      : 'ETB';

  const hasSource = Number.isFinite(sourceAmount) && sourceAmount > 0;
  const hasTarget = Number.isFinite(targetAmount) && targetAmount > 0;

  if (!hasSource && !hasTarget) {
    return { etb: null, usd: null, aed: null, thirdCurrency, thirdAmount: null };
  }

  const safeDiv = (a: number | null, b: number): number | null =>
    a !== null && Number.isFinite(b) && b > 0 ? a / b : null;
  const safeMul = (a: number | null, b: number): number | null =>
    a !== null && Number.isFinite(b) && b > 0 ? a * b : null;

  let etb: number | null = null;
  let usd: number | null = null;
  let aed: number | null = null;

  if (sourceCurrency === 'ETB' && targetCurrency === 'USD') {
    etb = hasSource ? sourceAmount : safeMul(hasTarget ? targetAmount : null, activeRates.usdToEtb);
    usd = hasTarget ? targetAmount : safeDiv(etb, activeRates.usdToEtb);
    aed = safeMul(usd, activeRates.usdToAed);
  } else if (sourceCurrency === 'USD' && targetCurrency === 'ETB') {
    usd = hasSource ? sourceAmount : safeDiv(hasTarget ? targetAmount : null, activeRates.usdToEtb);
    etb = hasTarget ? targetAmount : safeMul(usd, activeRates.usdToEtb);
    aed = safeMul(usd, activeRates.usdToAed);
  } else if (sourceCurrency === 'ETB' && targetCurrency === 'AED') {
    etb = hasSource ? sourceAmount : safeMul(hasTarget ? targetAmount : null, activeRates.aedToEtb);
    aed = hasTarget ? targetAmount : safeDiv(etb, activeRates.aedToEtb);
    usd = safeDiv(aed, activeRates.usdToAed);
  } else if (sourceCurrency === 'AED' && targetCurrency === 'ETB') {
    aed = hasSource ? sourceAmount : safeDiv(hasTarget ? targetAmount : null, activeRates.aedToEtb);
    etb = hasTarget ? targetAmount : safeMul(aed, activeRates.aedToEtb);
    usd = safeDiv(aed, activeRates.usdToAed);
  } else if (sourceCurrency === 'USD' && targetCurrency === 'AED') {
    usd = hasSource ? sourceAmount : safeDiv(hasTarget ? targetAmount : null, activeRates.usdToAed);
    aed = hasTarget ? targetAmount : safeMul(usd, activeRates.usdToAed);
    etb = safeMul(usd, activeRates.usdToEtb);
  } else if (sourceCurrency === 'AED' && targetCurrency === 'USD') {
    aed = hasSource ? sourceAmount : safeMul(hasTarget ? targetAmount : null, activeRates.usdToAed);
    usd = hasTarget ? targetAmount : safeDiv(aed, activeRates.usdToAed);
    etb = safeMul(usd, activeRates.usdToEtb);
  } else if (sourceCurrency === 'ETB') {
    etb = hasSource ? sourceAmount : targetAmount;
    usd = safeDiv(etb, activeRates.usdToEtb);
    aed = safeMul(usd, activeRates.usdToAed);
  } else if (sourceCurrency === 'USD') {
    usd = hasSource ? sourceAmount : targetAmount;
    etb = safeMul(usd, activeRates.usdToEtb);
    aed = safeMul(usd, activeRates.usdToAed);
  } else {
    aed = hasSource ? sourceAmount : targetAmount;
    usd = safeDiv(aed, activeRates.usdToAed);
    etb = safeMul(usd, activeRates.usdToEtb);
  }

  const map: Record<Currency, number | null> = { ETB: etb, USD: usd, AED: aed };
  return {
    etb,
    usd,
    aed,
    thirdCurrency,
    thirdAmount: map[thirdCurrency],
  };
}
