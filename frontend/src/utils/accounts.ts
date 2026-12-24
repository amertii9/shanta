import type { BankAccount, CashAccount, Currency, TripSummary } from '../types';

export interface AccountSelection {
  account_type: '' | 'cash' | 'bank';
  account_id: string;
  payment_method: string;
}

/**
 * Picks the natural matching wallet/bank account for a currency & payment method
 * so financial records automatically update balances and cash flow.
 */
export function findPreferredAccount(
  currency: Currency,
  paymentMethod: string,
  cashes: CashAccount[],
  banks: BankAccount[]
): AccountSelection {
  const prefersBank =
    currency === 'ETB' &&
    (paymentMethod === 'Bank Transfer' || paymentMethod === 'Telebirr') &&
    banks.length > 0;

  if (prefersBank) {
    return {
      account_type: 'bank',
      account_id: banks[0].id,
      payment_method: paymentMethod || 'Bank Transfer',
    };
  }

  const cashMatch = cashes.find((c) => c.currency === currency);
  if (cashMatch) {
    return {
      account_type: 'cash',
      account_id: cashMatch.id,
      payment_method: paymentMethod || 'Cash',
    };
  }

  if (currency === 'ETB' && banks.length > 0) {
    return {
      account_type: 'bank',
      account_id: banks[0].id,
      payment_method: 'Bank Transfer',
    };
  }

  return {
    account_type: '',
    account_id: '',
    payment_method: paymentMethod || 'Cash',
  };
}

/**
 * Selects the currently Ongoing trip first, otherwise Planning or most recent trip.
 */
export function pickDefaultTripId(trips: TripSummary[]): string {
  const ongoing = trips.find((t) => t.trip.status === 'Ongoing');
  if (ongoing) return ongoing.trip.id;
  const planning = trips.find((t) => t.trip.status === 'Planning');
  if (planning) return planning.trip.id;
  return trips[0]?.trip.id || '';
}

/**
 * Selects the latest trip by departure date (falling back to creation time).
 */
export function pickLatestTripId(trips: TripSummary[]): string {
  if (trips.length === 0) return '';
  const toTimestamp = (value?: string) => {
    if (!value) return 0;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  const sorted = [...trips].sort((a, b) => {
    const depDiff = toTimestamp(b.trip.departure_date) - toTimestamp(a.trip.departure_date);
    if (depDiff !== 0) return depDiff;
    return toTimestamp(b.trip.created_at) - toTimestamp(a.trip.created_at);
  });
  return sorted[0]?.trip.id || '';
}

export function getTripLabel(trips: TripSummary[], tripId?: string): string {
  if (!tripId) return 'General';
  const found = trips.find((t) => t.trip.id === tripId);
  return found ? found.trip.trip_code : 'Trip';
}
