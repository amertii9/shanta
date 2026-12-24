import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, Landmark, Pencil, Plus, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { apiRequest } from '../api/client';
import { Button, Card, ConfirmDialog, ErrorBanner, LoadingState, Modal } from '../components/ui/Primitives';
import { useLanguage } from '../context/LanguageContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  CurrencyExchangeTransaction,
  ExchangeRate,
  FinancialTransaction,
  TripSummary,
} from '../types';
import { getTripLabel, pickDefaultTripId } from '../utils/accounts';
import {
  applyPairRateOverride,
  computeTargetAmountFromRate,
  computeThreeCurrencyBreakdown,
  formatRateInput,
  getPairRateMeta,
  resolveActiveRates,
} from '../utils/currency';
import { formatDate, formatMoney } from '../utils/format';

export const FinancesPage: React.FC = () => {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [rates, setRates] = useState<ExchangeRate[]>([]);
  const [exchanges, setExchanges] = useState<CurrencyExchangeTransaction[]>([]);
  const [ledger, setLedger] = useState<FinancialTransaction[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');

  // Modals
  const [bankModal, setBankModal] = useState(false);
  const [editBank, setEditBank] = useState<BankAccount | null>(null);
  const [deleteBank, setDeleteBank] = useState<BankAccount | null>(null);
  const [saving, setSaving] = useState(false);
  const [cashAdjustModal, setCashAdjustModal] = useState<CashAccount | null>(null);
  const [rateModal, setRateModal] = useState(false);
  const [exchangeModal, setExchangeModal] = useState(false);

  // Forms
  const [bankForm, setBankForm] = useState({
    account_name: '',
    bank_name: '',
    account_number: '',
    starting_balance: '0',
    notes: '',
  });
  const [cashForm, setCashForm] = useState({
    amount: '',
    direction: 'deposit',
    exchange_rate: '',
    trip_id: '',
    notes: '',
  });
  const [rateForm, setRateForm] = useState({
    trip_id: '',
    usd_to_etb: '',
    usd_to_aed: '',
    notes: '',
  });
  const [exForm, setExForm] = useState({
    trip_id: '',
    date: new Date().toISOString().slice(0, 10),
    source_account_type: 'bank' as 'bank' | 'cash',
    source_account_id: '',
    source_amount: '',
    target_account_type: 'cash' as 'bank' | 'cash',
    target_account_id: '',
    target_amount: '',
    exchange_rate: '',
    fee_amount: '0',
    notes: '',
  });

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [bRes, cRes, rRes, exRes, lRes, tRes] = await Promise.all([
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
        apiRequest<{ exchange_rates: ExchangeRate[] }>('/exchange-rates'),
        apiRequest<{ exchanges: CurrencyExchangeTransaction[] }>('/currency-exchanges'),
        apiRequest<{ transactions: FinancialTransaction[] }>('/financial-transactions'),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
      ]);
      setBanks(bRes.bank_accounts);
      setCashes(cRes.cash_accounts);
      setRates(rRes.exchange_rates);
      setExchanges(exRes.exchanges);
      setLedger(lRes.transactions);
      setTrips(tRes.trips);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load financial accounts'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const getAccountCurrency = (
    typ: 'bank' | 'cash',
    accountId: string,
    bankList = banks,
    cashList = cashes
  ): Currency => {
    if (typ === 'bank') {
      return bankList.find((b) => b.id === accountId)?.currency || 'ETB';
    }
    return cashList.find((c) => c.id === accountId)?.currency || 'USD';
  };

  const openExchangeModal = (defaultTripId?: string) => {
    setModalError('');
    const tripId = defaultTripId ?? (exForm.trip_id || pickDefaultTripId(trips));
    const srcType: 'bank' | 'cash' = banks[0] ? 'bank' : 'cash';
    const srcId = banks[0]?.id || cashes[0]?.id || '';
    const tgtType: 'bank' | 'cash' = 'cash';
    const tgtId = cashes.find((c) => c.currency === 'USD')?.id || cashes[0]?.id || '';
    const srcCur = getAccountCurrency(srcType, srcId);
    const tgtCur = getAccountCurrency(tgtType, tgtId);
    const userConfiguredRates = rates.filter((r) => r.notes !== 'Initial default exchange rates');
    const active = resolveActiveRates(userConfiguredRates, tripId);
    const { defaultRate } = getPairRateMeta(srcCur, tgtCur, active);

    setExForm({
      trip_id: tripId,
      date: new Date().toISOString().slice(0, 10),
      source_account_type: srcType,
      source_account_id: srcId,
      source_amount: '',
      target_account_type: tgtType,
      target_account_id: tgtId,
      target_amount: '',
      exchange_rate: formatRateInput(defaultRate),
      fee_amount: '0',
      notes: '',
    });
    setExchangeModal(true);
  };

  useEffect(() => {
    if (loading) return;
    const qTrip = searchParams.get('trip_id') || '';
    if (searchParams.get('exchange') === '1') {
      openExchangeModal(qTrip || pickDefaultTripId(trips));
      searchParams.delete('exchange');
      setSearchParams(searchParams, { replace: true });
    } else if (searchParams.get('rate') === '1') {
      setModalError('');
      setRateForm((prev) => ({ ...prev, trip_id: qTrip || prev.trip_id }));
      setRateModal(true);
      searchParams.delete('rate');
      setSearchParams(searchParams, { replace: true });
    }
  }, [loading, searchParams]);

  const handleSaveBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      if (editBank) {
        await apiRequest(`/bank-accounts/${editBank.id}`, {
          method: 'PATCH',
          body: JSON.stringify(bankForm),
        });
      } else {
        await apiRequest('/bank-accounts', { method: 'POST', body: JSON.stringify(bankForm) });
      }
      setBankModal(false);
      setEditBank(null);
      setBankForm({ account_name: '', bank_name: '', account_number: '', starting_balance: '0', notes: '' });
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to save bank account'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBank = async () => {
    if (!deleteBank) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/bank-accounts/${deleteBank.id}`, { method: 'DELETE' });
      setDeleteBank(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to delete bank account'));
      setDeleteBank(null);
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cashAdjustModal) return;
    setModalError('');
    try {
      await apiRequest(`/cash-accounts/${cashAdjustModal.id}/adjust`, {
        method: 'POST',
        body: JSON.stringify(cashForm),
      });
      setCashAdjustModal(null);
      setCashForm({ amount: '', direction: 'deposit', exchange_rate: '', trip_id: '', notes: '' });
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to adjust cash balance'));
    }
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    try {
      await apiRequest('/exchange-rates', { method: 'POST', body: JSON.stringify(rateForm) });
      setRateModal(false);
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to save exchange rate'));
    }
  };

  const handleCreateExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (
      exForm.source_account_id === exForm.target_account_id &&
      exForm.source_account_type === exForm.target_account_type
    ) {
      setModalError(t('Source and target accounts must be different.'));
      return;
    }
    try {
      await apiRequest('/currency-exchanges', { method: 'POST', body: JSON.stringify(exForm) });
      setExchangeModal(false);
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to record currency exchange'));
    }
  };

  if (loading && cashes.length === 0) return <LoadingState label={t('Loading finances...')} />;

  const sourceAccounts = exForm.source_account_type === 'bank' ? banks : cashes;
  const targetAccounts = exForm.target_account_type === 'bank' ? banks : cashes;

  const sourceCurrency = getAccountCurrency(exForm.source_account_type, exForm.source_account_id);
  const targetCurrency = getAccountCurrency(exForm.target_account_type, exForm.target_account_id);
  const userConfiguredRates = rates.filter((r) => r.notes !== 'Initial default exchange rates');
  const baseExchangeRates = resolveActiveRates(userConfiguredRates, exForm.trip_id);
  const activeExchangeRates = applyPairRateOverride(
    baseExchangeRates,
    sourceCurrency,
    targetCurrency,
    Number(exForm.exchange_rate)
  );
  const pairRateMeta = getPairRateMeta(sourceCurrency, targetCurrency, activeExchangeRates);

  const updateExchangeAccountsOrTrip = (patch: Partial<typeof exForm>) => {
    setExForm((prev) => {
      const next = { ...prev, ...patch };
      const nextSrcCur = getAccountCurrency(next.source_account_type, next.source_account_id);
      const nextTgtCur = getAccountCurrency(next.target_account_type, next.target_account_id);
      const nextActive = resolveActiveRates(userConfiguredRates, next.trip_id);
      const { defaultRate } = getPairRateMeta(nextSrcCur, nextTgtCur, nextActive);
      const nextRateStr = formatRateInput(defaultRate);
      const computedTarget = computeTargetAmountFromRate(
        nextSrcCur,
        nextTgtCur,
        Number(next.source_amount),
        Number(nextRateStr)
      );
      return {
        ...next,
        exchange_rate: nextRateStr,
        target_amount: computedTarget !== null ? computedTarget.toFixed(2) : '',
      };
    });
  };

  const handleSourceAmountChange = (val: string) => {
    setExForm((prev) => {
      const rateNum = Number(prev.exchange_rate);
      const computedTarget = computeTargetAmountFromRate(
        sourceCurrency,
        targetCurrency,
        Number(val),
        rateNum
      );
      return {
        ...prev,
        source_amount: val,
        target_amount: computedTarget !== null ? computedTarget.toFixed(2) : '',
      };
    });
  };

  const handleExchangeRateChange = (val: string) => {
    setExForm((prev) => {
      const computedTarget = computeTargetAmountFromRate(
        sourceCurrency,
        targetCurrency,
        Number(prev.source_amount),
        Number(val)
      );
      return {
        ...prev,
        exchange_rate: val,
        target_amount:
          Number(prev.source_amount) > 0
            ? computedTarget !== null
              ? computedTarget.toFixed(2)
              : ''
            : prev.target_amount,
      };
    });
  };

  const breakdown = computeThreeCurrencyBreakdown(
    sourceCurrency,
    targetCurrency,
    Number(exForm.source_amount),
    Number(exForm.target_amount),
    activeExchangeRates
  );

  const computedEffectiveRate =
    Number(exForm.source_amount) > 0 && Number(exForm.target_amount) > 0
      ? (Number(exForm.source_amount) / Number(exForm.target_amount)).toFixed(4)
      : '—';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Finances & Multi-Currency')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Manage Ethiopian bank accounts, ETB/USD/AED cash wallets, trip exchange rates, and currency transfers')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setModalError('');
              setEditBank(null);
              setBankForm({ account_name: '', bank_name: '', account_number: '', starting_balance: '0', notes: '' });
              setBankModal(true);
            }}
          >
            <Landmark className="h-4 w-4" /> {t('Add Bank Account')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setModalError('');
              setRateModal(true);
            }}
          >
            <RefreshCw className="h-4 w-4" /> {t('Update FX Rate')}
          </Button>
          <Button
            onClick={() => openExchangeModal()}
          >
            <ArrowRightLeft className="h-4 w-4" /> {t('Currency Exchange')}
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {/* Cash Wallets */}
      <div className="grid gap-4 md:grid-cols-3">
        {cashes.map((ca) => {
          const walletAccent =
            ca.currency === 'ETB'
              ? {
                  card: 'border-t-2 border-t-emerald-400 bg-gradient-to-br from-emerald-500/10 to-dash-surface',
                  label: 'text-emerald-400',
                  iconBg: 'bg-emerald-500/15 text-emerald-400',
                }
              : ca.currency === 'USD'
                ? {
                    card: 'border-t-2 border-t-sky-400 bg-gradient-to-br from-sky-500/10 to-dash-surface',
                    label: 'text-sky-400',
                    iconBg: 'bg-sky-500/15 text-sky-400',
                  }
                : {
                    card: 'border-t-2 border-t-amber-400 bg-gradient-to-br from-amber-500/10 to-dash-surface',
                    label: 'text-amber-400',
                    iconBg: 'bg-amber-500/15 text-amber-400',
                  };
          return (
            <Card key={ca.id} className={`p-5 ${walletAccent.card}`}>
              <div className="flex items-start justify-between">
                <div>
                  <span className={`text-xs font-bold ${walletAccent.label}`}>
                    {t('{cur} CASH WALLET', { cur: ca.currency })}
                  </span>
                  <h3 className="font-semibold text-dash-text">{ca.name}</h3>
                </div>
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${walletAccent.iconBg}`}>
                  <Wallet className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-bold text-dash-text">
                {formatMoney(ca.current_balance, ca.currency)}
              </div>
              <div className="mt-4">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setModalError('');
                    setCashForm({
                      amount: '',
                      direction: 'deposit',
                      exchange_rate: '',
                      trip_id: pickDefaultTripId(trips),
                      notes: '',
                    });
                    setCashAdjustModal(ca);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> {t('Record Deposit / Withdraw')}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Bank Accounts & FX Rates */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 font-semibold text-dash-text">{t('Ethiopian Bank Accounts (ETB)')}</h2>
          {banks.length === 0 ? (
            <p className="text-sm text-dash-muted">{t('No bank accounts added yet.')}</p>
          ) : (
            <div className="space-y-3">
              {banks.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dash-border bg-dash-input p-3.5">
                  <div>
                    <div className="font-bold text-dash-text">{b.account_name}</div>
                    <div className="text-xs text-dash-muted">
                      {b.bank_name} {b.account_number ? `· ${b.account_number}` : ''}
                    </div>
                    {b.notes && <div className="mt-0.5 text-[11px] text-dash-muted">{b.notes}</div>}
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="font-bold text-dash-primaryText">{formatMoney(b.current_balance, 'ETB')}</div>
                      <div className="text-[11px] text-dash-muted">
                        {t('Start')}: {formatMoney(b.starting_balance, 'ETB')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setModalError('');
                          setEditBank(b);
                          setBankForm({
                            account_name: b.account_name,
                            bank_name: b.bank_name,
                            account_number: b.account_number || '',
                            starting_balance: b.starting_balance,
                            notes: b.notes || '',
                          });
                          setBankModal(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        title={t('Delete Bank Account')}
                        onClick={() => setDeleteBank(b)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 font-semibold text-dash-text">{t('Active & Trip Exchange Rates')}</h2>
          <p className="mb-3 text-xs text-dash-muted">
            {t('Updating rates only applies to future transactions. Historical transactions keep their original rate.')}
          </p>
          <div className="space-y-2.5">
            {rates.slice(0, 6).map((r) => {
              const tripName = r.trip_id
                ? trips.find((tItem) => tItem.trip.id === r.trip_id)?.trip.trip_code || t('Trip Rate')
                : t('Global Default');
              return (
                <div key={r.id} className="flex items-center justify-between rounded-xl border border-dash-divider px-3.5 py-2.5 text-sm">
                  <div>
                    <span className="font-semibold text-dash-text">{tripName}</span>
                    <div className="text-xs text-dash-muted">{formatDate(r.effective_date)}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div>1 USD = <strong>{r.usd_to_etb} ETB</strong></div>
                    <div className="text-dash-muted">1 USD = {r.usd_to_aed} AED · 1 AED = {r.aed_to_etb} ETB</div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Currency Exchange History */}
      <Card className="p-5">
        <h2 className="mb-3 font-semibold text-dash-text">{t('Currency Exchange Transfers')}</h2>
        {exchanges.length === 0 ? (
          <p className="text-sm text-dash-muted">{t('No currency exchange transfers recorded yet.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="py-2 pr-4">{t('Date')}</th>
                  <th className="py-2 pr-4">{t('From')}</th>
                  <th className="py-2 pr-4">{t('To')}</th>
                  <th className="py-2 pr-4">{t('Rate')}</th>
                  <th className="py-2 pr-4">{t('Birr & 3rd Currency')}</th>
                  <th className="py-2 pr-4">{t('Fee (Expense)')}</th>
                  <th className="py-2">{t('Notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {exchanges.map((ex) => {
                  const baseRowRates = resolveActiveRates(rates, ex.trip_id);
                  const rowRates = applyPairRateOverride(
                    baseRowRates,
                    ex.source_currency,
                    ex.target_currency,
                    Number(ex.exchange_rate || ex.effective_exchange_rate)
                  );
                  const rowBreakdown = computeThreeCurrencyBreakdown(
                    ex.source_currency,
                    ex.target_currency,
                    Number(ex.source_amount),
                    Number(ex.target_amount),
                    rowRates
                  );
                  return (
                    <tr key={ex.id}>
                      <td className="py-2.5 pr-4">
                        <div>{formatDate(ex.date)}</div>
                        {ex.trip_id && <div className="text-[11px] font-semibold text-dash-accentText">{t(getTripLabel(trips, ex.trip_id))}</div>}
                      </td>
                      <td className="py-2.5 pr-4">
                        {ex.source_account_name} ({formatMoney(ex.source_amount, ex.source_currency)})
                      </td>
                      <td className="py-2.5 pr-4 font-semibold text-dash-primaryText">
                        {ex.target_account_name} ({formatMoney(ex.target_amount, ex.target_currency)})
                      </td>
                      <td className="py-2.5 pr-4">{ex.exchange_rate || ex.effective_exchange_rate}</td>
                      <td className="py-2.5 pr-4 text-xs">
                        <div className="font-semibold text-dash-text">
                          {rowBreakdown.etb !== null ? formatMoney(rowBreakdown.etb.toFixed(2), 'ETB') : '—'}
                        </div>
                        <div className="text-dash-muted">
                          {rowBreakdown.thirdAmount !== null
                            ? `${rowBreakdown.thirdCurrency}: ${formatMoney(rowBreakdown.thirdAmount.toFixed(2), rowBreakdown.thirdCurrency)}`
                            : '—'}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-dash-danger">
                        {formatMoney(ex.fee_amount, ex.fee_currency)}
                      </td>
                      <td className="py-2.5 text-dash-muted">{ex.notes || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Financial Ledger Preview */}
      <Card className="p-5">
        <h2 className="mb-3 font-semibold text-dash-text">{t('Financial Ledger (Recent Entries)')}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              <tr>
                <th className="py-2 pr-3">{t('Date')}</th>
                <th className="py-2 pr-3">{t('Type')}</th>
                <th className="py-2 pr-3">{t('Debit')}</th>
                <th className="py-2 pr-3">{t('Credit')}</th>
                <th className="py-2 pr-3">{t('Original')}</th>
                <th className="py-2 pr-3">{t('Rate')}</th>
                <th className="py-2">{t('ETB Equivalent')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dash-divider">
              {ledger.slice(0, 25).map((tx) => (
                <tr key={tx.id}>
                  <td className="py-2 pr-3">{formatDate(tx.occurred_at)}</td>
                  <td className="py-2 pr-3 font-medium capitalize">{t(tx.transaction_type.replace('_', ' '))}</td>
                  <td className="py-2 pr-3 text-dash-muted">{tx.debit_account}</td>
                  <td className="py-2 pr-3 text-dash-muted">{tx.credit_account}</td>
                  <td className="py-2 pr-3">{formatMoney(tx.original_amount, tx.original_currency)}</td>
                  <td className="py-2 pr-3">{tx.exchange_rate}</td>
                  <td className="py-2 font-semibold">{formatMoney(tx.amount_etb)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modals */}
      <Modal
        open={bankModal}
        onClose={() => {
          setBankModal(false);
          setEditBank(null);
        }}
        title={editBank ? `${t('Edit Bank Account')} — ${editBank.account_name}` : t('Add Ethiopian Bank Account')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleSaveBank} className="space-y-4">
          <input
            required
            placeholder={t('Account Label (e.g. CBE Main)')}
            value={bankForm.account_name}
            onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })}
            className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
          />
          <input
            required
            placeholder={t('Bank Name (e.g. Commercial Bank of Ethiopia)')}
            value={bankForm.bank_name}
            onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
            className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
          />
          <input
            placeholder={t('Account Number')}
            value={bankForm.account_number}
            onChange={(e) => setBankForm({ ...bankForm, account_number: e.target.value })}
            className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
          />
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Starting Balance (ETB)')}</label>
              <input
                type="number"
                step="0.01"
                value={bankForm.starting_balance}
                onChange={(e) => setBankForm({ ...bankForm, starting_balance: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <input
              placeholder={t('Notes (optional)')}
              value={bankForm.notes}
              onChange={(e) => setBankForm({ ...bankForm, notes: e.target.value })}
              className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
            />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setBankModal(false);
                setEditBank(null);
              }}
            >
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t('Saving...') : editBank ? t('Save Changes') : t('Save Account')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(cashAdjustModal)}
        onClose={() => setCashAdjustModal(null)}
        title={`${t('Adjust')} ${cashAdjustModal?.name || ''}`}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleAdjustCash} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <select
              value={cashForm.direction}
              onChange={(e) => setCashForm({ ...cashForm, direction: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="deposit">{t('Deposit (+)')}</option>
              <option value="withdraw">{t('Withdraw (-)')}</option>
            </select>
            <input
              type="number"
              step="0.01"
              required
              placeholder={`${t('Amount')} (${cashAdjustModal?.currency})`}
              value={cashForm.amount}
              onChange={(e) => setCashForm({ ...cashForm, amount: e.target.value })}
              className="rounded-xl border border-dash-border px-3 py-2 text-sm"
            />
          </div>
          <input
            placeholder={t('Notes (e.g. Initial cash on hand)')}
            value={cashForm.notes}
            onChange={(e) => setCashForm({ ...cashForm, notes: e.target.value })}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCashAdjustModal(null)}>{t('Cancel')}</Button>
            <Button type="submit">{t('Update Balance')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={rateModal} onClose={() => setRateModal(false)} title={t('Update Exchange Rates')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleSaveRate} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Scope (Global or Trip)')}</label>
            <select
              value={rateForm.trip_id}
              onChange={(e) => setRateForm({ ...rateForm, trip_id: e.target.value })}
              className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
            >
              <option value="">{t('Global Default')}</option>
              {trips.map((tItem) => (
                <option key={tItem.trip.id} value={tItem.trip.id}>
                  {tItem.trip.trip_code} — {tItem.trip.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">1 USD = ? ETB</label>
              <input
                type="number"
                step="0.0001"
                required
                placeholder={t('e.g. 155')}
                value={rateForm.usd_to_etb}
                onChange={(e) => setRateForm({ ...rateForm, usd_to_etb: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">1 USD = ? AED</label>
              <input
                type="number"
                step="0.0001"
                required
                placeholder={t('e.g. 3.67')}
                value={rateForm.usd_to_aed}
                onChange={(e) => setRateForm({ ...rateForm, usd_to_aed: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRateModal(false)}>{t('Cancel')}</Button>
            <Button type="submit">{t('Save Rates')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={exchangeModal} onClose={() => setExchangeModal(false)} title={t('Record Currency Exchange')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleCreateExchange} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip (optional)')}</label>
              <select
                value={exForm.trip_id}
                onChange={(e) => updateExchangeAccountsOrTrip({ trip_id: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('No specific trip (Global Rate)')}</option>
                {trips.map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Date')}</label>
              <input
                type="date"
                value={exForm.date}
                onChange={(e) => setExForm({ ...exForm, date: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Source Type')}</label>
              <select
                value={exForm.source_account_type}
                onChange={(e) => {
                  const typ = e.target.value as 'bank' | 'cash';
                  const first = typ === 'bank' ? banks[0]?.id : cashes[0]?.id;
                  updateExchangeAccountsOrTrip({
                    source_account_type: typ,
                    source_account_id: first || '',
                  });
                }}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="bank">{t('Bank Account')}</option>
                <option value="cash">{t('Cash Wallet')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Source Account')}</label>
              <select
                required
                value={exForm.source_account_id}
                onChange={(e) =>
                  updateExchangeAccountsOrTrip({ source_account_id: e.target.value })
                }
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                {sourceAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {'account_name' in a ? a.account_name : a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Target Type')}</label>
              <select
                value={exForm.target_account_type}
                onChange={(e) => {
                  const typ = e.target.value as 'bank' | 'cash';
                  const first = typ === 'bank' ? banks[0]?.id : cashes[0]?.id;
                  updateExchangeAccountsOrTrip({
                    target_account_type: typ,
                    target_account_id: first || '',
                  });
                }}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="cash">{t('Cash Wallet')}</option>
                <option value="bank">{t('Bank Account')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Target Account')}</label>
              <select
                required
                value={exForm.target_account_id}
                onChange={(e) =>
                  updateExchangeAccountsOrTrip({ target_account_id: e.target.value })
                }
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              >
                {targetAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {'account_name' in a ? a.account_name : a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('Amount')} ({sourceCurrency})
              </label>
              <input
                type="number"
                step="0.01"
                required
                placeholder={t('Enter amount in {cur}', { cur: sourceCurrency })}
                value={exForm.source_amount}
                onChange={(e) => handleSourceAmountChange(e.target.value)}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {pairRateMeta.label}
              </label>
              <input
                type="number"
                step="0.0001"
                required
                placeholder={formatRateInput(pairRateMeta.defaultRate) || t('Enter exchange rate')}
                value={exForm.exchange_rate}
                onChange={(e) => handleExchangeRateChange(e.target.value)}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('Amount Received ({cur}) — Auto-Calculated', { cur: targetCurrency })}
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={exForm.target_amount}
                onChange={(e) => setExForm({ ...exForm, target_amount: e.target.value })}
                className="w-full rounded-2xl border border-dash-border bg-dash-input px-3 py-2 text-sm font-bold text-dash-text"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">
                {t('Bank / Exchange Fee ({cur})', { cur: sourceCurrency })}
              </label>
              <input
                type="number"
                step="0.01"
                value={exForm.fee_amount}
                onChange={(e) => setExForm({ ...exForm, fee_amount: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Notes')}</label>
              <input
                placeholder={t('e.g. CBE USD travel allocation')}
                value={exForm.notes}
                onChange={(e) => setExForm({ ...exForm, notes: e.target.value })}
                className="w-full rounded-2xl border border-dash-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Automatic Birr & Third Currency Breakdown */}
          <div className="space-y-2 rounded-2xl border border-[#6C72FF]/35 bg-gradient-to-br from-[#3A36DB]/10 via-dash-input to-[#CB3CFF]/10 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wide text-dash-primaryText">
                {t('Automatic Currency Calculation')}
              </span>
              <span className="text-dash-muted">
                {activeExchangeRates.usdToEtb > 0 ||
                activeExchangeRates.aedToEtb > 0 ||
                activeExchangeRates.usdToAed > 0
                  ? [
                      activeExchangeRates.usdToEtb > 0
                        ? `1 USD = ${formatRateInput(activeExchangeRates.usdToEtb)} ETB`
                        : '',
                      activeExchangeRates.aedToEtb > 0
                        ? `1 AED = ${formatRateInput(activeExchangeRates.aedToEtb)} ETB`
                        : '',
                      activeExchangeRates.usdToAed > 0
                        ? `1 USD = ${formatRateInput(activeExchangeRates.usdToAed)} AED`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : t('Enter exchange rate above to calculate ETB')}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                <div className="text-[11px] font-semibold text-emerald-400">{t('Amount in Birr (ETB)')}</div>
                <div className="mt-0.5 text-sm font-extrabold text-dash-text">
                  {breakdown.etb !== null ? formatMoney(breakdown.etb.toFixed(2), 'ETB') : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2">
                <div className="text-[11px] font-semibold text-sky-400">
                  {t('Target ({cur})', { cur: targetCurrency })}
                </div>
                <div className="mt-0.5 text-sm font-extrabold text-dash-text">
                  {exForm.target_amount
                    ? formatMoney(Number(exForm.target_amount).toFixed(2), targetCurrency)
                    : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/10 px-3 py-2">
                <div className="text-[11px] font-semibold text-fuchsia-400">
                  {t('Third Currency ({cur})', { cur: breakdown.thirdCurrency })}
                </div>
                <div className="mt-0.5 text-sm font-extrabold text-dash-text">
                  {breakdown.thirdAmount !== null
                    ? formatMoney(breakdown.thirdAmount.toFixed(2), breakdown.thirdCurrency)
                    : '—'}
                </div>
              </div>
            </div>
            <div className="text-[11px] text-dash-muted">
              {t('Effective Ratio')}: <strong>{computedEffectiveRate}</strong> · {t('Principal is recorded as a transfer (only fees count as expense).')}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setExchangeModal(false)}>{t('Cancel')}</Button>
            <Button type="submit">{t('Record Exchange')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteBank)}
        title={t('Delete Bank Account')}
        message={t('Delete "{name}" ({bank})? Only bank accounts without active linked trips, expenses, currency exchanges, purchases, payments, or sales can be deleted.', {
          name: deleteBank?.account_name || '',
          bank: deleteBank?.bank_name || '',
        })}
        confirmLabel={t('Delete Bank Account')}
        onConfirm={handleDeleteBank}
        onCancel={() => setDeleteBank(null)}
        loading={saving}
      />
    </div>
  );
};
