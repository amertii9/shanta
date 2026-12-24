import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CreditCard, FileText, Globe, Package, Pencil, RotateCcw, Search, UserPlus, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
} from '../components/ui/Primitives';
import { useLanguage } from '../context/LanguageContext';
import { usePortal } from '../context/PortalContext';
import type {
  BankAccount,
  CashAccount,
  Currency,
  Customer,
  CustomerPayment,
  PackageItem,
  TripSummary,
} from '../types';
import { findPreferredAccount, pickDefaultTripId } from '../utils/accounts';
import { formatDate, formatMoney } from '../utils/format';

interface WebsiteUserSuggestion {
  id: string;
  username: string;
  full_name: string;
  email: string;
  phone_number?: string;
  role: string;
}

const emptyCustForm = () => ({
  full_name: '',
  phone_number: '',
  alternative_phone_number: '',
  email: '',
  delivery_address: '',
  location: '',
  notes: '',
  sender_account_id: '',
});

const emptyNewWebsiteUser = () => ({
  username: '',
  email: '',
  password: '',
  role: 'package_sender',
});

export const CustomersPage: React.FC = () => {
  const { t, ts } = useLanguage();
  const { activePortal } = usePortal();
  const isSenderPortal = activePortal === 'package_sender';
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [cashes, setCashes] = useState<CashAccount[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [reverseTarget, setReverseTarget] = useState<CustomerPayment | null>(null);
  const [custForm, setCustForm] = useState(emptyCustForm);
  const [websiteUserMode, setWebsiteUserMode] = useState<'none' | 'existing' | 'create'>('none');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSuggestions, setUserSuggestions] = useState<WebsiteUserSuggestion[]>([]);
  const [selectedWebsiteUser, setSelectedWebsiteUser] = useState<WebsiteUserSuggestion | null>(null);
  const [newWebsiteUser, setNewWebsiteUser] = useState(emptyNewWebsiteUser);

  const resetCustomerModal = (customer?: Customer | null) => {
    setModalError('');
    setUserSearchQuery('');
    setUserSuggestions([]);
    setSelectedWebsiteUser(null);
    setNewWebsiteUser(emptyNewWebsiteUser());
    if (customer) {
      setEditingCustomer(customer);
      setCustForm({
        full_name: customer.full_name,
        phone_number: customer.phone_number,
        alternative_phone_number: customer.alternative_phone_number || '',
        email: customer.email || '',
        delivery_address: customer.delivery_address || '',
        location: customer.location || '',
        notes: customer.notes || '',
        sender_account_id: customer.sender_account_id || '',
      });
      setWebsiteUserMode(customer.sender_account_id ? 'existing' : 'none');
    } else {
      setEditingCustomer(null);
      setCustForm(emptyCustForm());
      setWebsiteUserMode('none');
    }
  };

  useEffect(() => {
    if (!createOpen || websiteUserMode !== 'existing') {
      setUserSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ q: userSearchQuery.trim() });
        if (isSenderPortal) {
          qs.set('role', 'package_picker');
        }
        const res = await apiRequest<{ senders: WebsiteUserSuggestion[] }>(
          `/packages/sender-suggestions?${qs.toString()}`,
        );
        const list = res.senders || [];
        setUserSuggestions(list);
        if (custForm.sender_account_id) {
          const found = list.find((u) => u.id === custForm.sender_account_id);
          if (found) setSelectedWebsiteUser(found);
        }
      } catch {
        setUserSuggestions([]);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [createOpen, websiteUserMode, userSearchQuery, isSenderPortal]);

  const [statement, setStatement] = useState<{
    customer: Customer;
    packages: PackageItem[];
    payments: CustomerPayment[];
  } | null>(null);

  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [payPackages, setPayPackages] = useState<PackageItem[]>([]);
  const [payForm, setPayForm] = useState({
    trip_id: '',
    amount: '',
    currency: 'ETB' as Currency,
    exchange_rate: '',
    payment_date: new Date().toISOString().slice(0, 10),
    payment_method: 'Cash',
    payment_timing: 'before_delivery',
    account_type: '',
    account_id: '',
    package_ids: [] as string[],
    reference_number: '',
    notes: '',
  });

  const loadCustomers = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = search ? `?q=${encodeURIComponent(search)}` : '';
      const [cRes, tRes, bRes, caRes] = await Promise.all([
        apiRequest<{ customers: Customer[] }>(`/customers${qs}`),
        apiRequest<{ trips: TripSummary[] }>('/trips'),
        apiRequest<{ bank_accounts: BankAccount[] }>('/bank-accounts'),
        apiRequest<{ cash_accounts: CashAccount[] }>('/cash-accounts'),
      ]);
      setCustomers(cRes.customers);
      setTrips(tRes.trips);
      setBanks(bRes.bank_accounts);
      setCashes(caRes.cash_accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load customers'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [search]);

  useEffect(() => {
    const qId = searchParams.get('id');
    if (qId) {
      openStatement(qId);
    }
  }, [searchParams]);

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setStatusMessage('');
    try {
      const payload: Record<string, unknown> = {
        full_name: custForm.full_name,
        phone_number: custForm.phone_number,
        alternative_phone_number: custForm.alternative_phone_number,
        email: custForm.email,
        delivery_address: custForm.delivery_address,
        location: custForm.location,
        notes: custForm.notes,
        sender_account_id: websiteUserMode === 'existing' ? custForm.sender_account_id : '',
        clear_website_user: websiteUserMode === 'none' && Boolean(editingCustomer?.sender_account_id),
      };

      if (!isSenderPortal && websiteUserMode === 'create') {
        const userEmail = (newWebsiteUser.email || custForm.email).trim();
        if (!newWebsiteUser.username.trim() || newWebsiteUser.username.trim().length < 3) {
          setModalError(t('Website username must be at least 3 characters.'));
          return;
        }
        if (!userEmail) {
          setModalError(t('Email is required to create a website user account.'));
          return;
        }
        if (newWebsiteUser.password.length < 8) {
          setModalError(t('Website user password must be at least 8 characters.'));
          return;
        }
        payload.email = userEmail;
        payload.website_user = {
          username: newWebsiteUser.username.trim(),
          email: userEmail,
          password: newWebsiteUser.password,
          role: newWebsiteUser.role,
        };
      }

      if (editingCustomer) {
        const res = await apiRequest<{ website_user?: { username: string } }>(`/customers/${editingCustomer.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        if (res.website_user) {
          setStatusMessage(t('Customer updated and website user "@{username}" created.', { username: res.website_user.username }));
        }
      } else {
        const res = await apiRequest<{ website_user?: { username: string } }>('/customers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (res.website_user) {
          setStatusMessage(t('Customer added and website user "@{username}" created.', { username: res.website_user.username }));
        }
      }
      setCreateOpen(false);
      resetCustomerModal(null);
      await loadCustomers();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to save customer'));
    }
  };

  const handleReversePayment = async () => {
    if (!reverseTarget) return;
    try {
      await apiRequest(`/payments/${reverseTarget.id}`, { method: 'DELETE' });
      const custId = reverseTarget.customer_id;
      setReverseTarget(null);
      await loadCustomers();
      await openStatement(custId);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to reverse payment'));
    }
  };

  const openStatement = async (id: string) => {
    try {
      const res = await apiRequest<{
        customer: Customer;
        packages: PackageItem[];
        payments: CustomerPayment[];
      }>(`/customers/${id}/statement`);
      setStatement(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load customer statement'));
    }
  };

  const openPaymentModal = async (c: Customer) => {
    setModalError('');
    setPayCustomer(c);
    const pref = findPreferredAccount('ETB', 'Cash', cashes, banks);
    let pkgs: PackageItem[] = [];
    try {
      const res = await apiRequest<{ packages: PackageItem[] }>(`/packages?customer_id=${c.id}`);
      pkgs = res.packages;
      setPayPackages(pkgs);
    } catch {
      setPayPackages([]);
    }
    const inferredTrip = pkgs[0]?.trip_id || pickDefaultTripId(trips);
    const outstanding = Number(c.outstanding_balance_etb || 0);
    setPayForm({
      ...payForm,
      trip_id: inferredTrip,
      currency: 'ETB',
      amount: outstanding > 0 ? outstanding.toFixed(2) : '',
      payment_timing: outstanding > 0 ? 'after_delivery' : 'before_delivery',
      account_type: pref.account_type,
      account_id: pref.account_id,
      payment_method: pref.payment_method,
      package_ids: [],
    });
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCustomer) return;
    setModalError('');
    try {
      await apiRequest('/payments', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: payCustomer.id,
          ...payForm,
        }),
      });
      setPayCustomer(null);
      setPayForm({ ...payForm, amount: '', package_ids: [], reference_number: '', notes: '' });
      await loadCustomers();
      if (statement && statement.customer.id === payCustomer.id) {
        await openStatement(payCustomer.id);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to record payment'));
    }
  };

  const accountOptions = [
    ...cashes
      .filter((c) => c.currency === payForm.currency)
      .map((c) => ({ key: `cash:${c.id}`, label: `${c.name} (${c.currency})` })),
    ...(payForm.currency === 'ETB'
      ? banks.map((b) => ({ key: `bank:${b.id}`, label: `${b.account_name} (ETB)` }))
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-dash-text">{t('Customers & Statements')}</h1>
          <p className="text-sm text-dash-muted">
            {t('Manage customer profiles, partial/installment payments, deposits, and full financial statements')}
          </p>
        </div>
        <Button
          onClick={() => {
            resetCustomerModal(null);
            setCreateOpen(true);
          }}
        >
          <UserPlus className="h-4 w-4" /> {t('Add Customer')}
        </Button>
      </div>

      {statusMessage && (
        <div className="flex items-center justify-between rounded-xl border border-[#14CA74]/30 bg-[#05C168]/15 px-4 py-2.5 text-sm font-medium text-dash-success">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage('')} className="text-dash-success hover:text-dash-success">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <Card className="p-4">
        <input
          placeholder={t('Search customer by name or phone...')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-md rounded-xl border border-dash-border px-3 py-2 text-sm"
        />
      </Card>

      {loading ? (
        <LoadingState label={t('Loading customers...')} />
      ) : customers.length === 0 ? (
        <EmptyState
          title={t('No customers yet')}
          description={t('Add a customer here or directly from the Package Collection form.')}
          action={<Button onClick={() => setCreateOpen(true)}>{t('Add Customer')}</Button>}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('Customer')}</th>
                  <th className="px-4 py-3">{t('Packages')}</th>
                  <th className="px-4 py-3">{t('Earned Charges')}</th>
                  <th className="px-4 py-3">{t('Collected Paid')}</th>
                  <th className="px-4 py-3">{t('Outstanding')}</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {customers.map((c) => (
                  <tr key={c.id} className="h-14 transition dash-row-hover">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-dash-text">
                        <span>{c.full_name}</span>
                        {c.sender_account_id && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#6C72FF]/30 bg-[#3A36DB]/15 px-2 py-0.5 text-[11px] font-medium text-dash-primaryText">
                            <Globe className="h-3 w-3" />{' '}
                            {isSenderPortal ? t('Package Picker') : t('Website User')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-dash-muted">
                        {c.phone_number}
                        {c.email ? ` · ${c.email}` : ''}
                        {` · ${c.location || c.delivery_address || '—'}`}
                      </div>
                    </td>
                    <td className="px-4 py-3">{c.package_count ?? 0} ({c.delivered_count ?? 0} {t('delivered')})</td>
                    <td className="px-4 py-3 font-medium">{formatMoney(c.total_amount_owed_etb)}</td>
                    <td className="px-4 py-3 text-dash-primaryText font-medium">
                      {formatMoney(c.total_amount_paid_etb)}
                      {Number(c.advance_deposit_etb) > 0 && (
                        <div className="text-[11px] text-dash-warning">
                          {t('Deposit')}: {formatMoney(c.advance_deposit_etb)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-dash-danger">
                      {formatMoney(c.outstanding_balance_etb)}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          resetCustomerModal(c);
                          setCreateOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => openStatement(c.id)}>
                        <FileText className="h-3.5 w-3.5" /> {t('Statement')}
                      </Button>
                      <Button size="sm" onClick={() => openPaymentModal(c)}>
                        <CreditCard className="h-3.5 w-3.5" /> {t('Pay')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Create / Edit Customer Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          resetCustomerModal(null);
        }}
        title={editingCustomer ? t('Edit Customer') : t('New Customer')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleSaveCustomer} className="space-y-3">
          <input required placeholder={`${t('Full Name')} *`} value={custForm.full_name} onChange={(e) => setCustForm({ ...custForm, full_name: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input required placeholder={`${t('Phone Number')} *`} value={custForm.phone_number} onChange={(e) => setCustForm({ ...custForm, phone_number: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            <input placeholder={t('Alternative Phone')} value={custForm.alternative_phone_number} onChange={(e) => setCustForm({ ...custForm, alternative_phone_number: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          </div>
          <input
            type="email"
            placeholder={t('Email Address (optional)')}
            value={custForm.email}
            onChange={(e) => {
              const email = e.target.value;
              setCustForm({ ...custForm, email });
              if (websiteUserMode === 'create' && !newWebsiteUser.email) {
                setNewWebsiteUser((prev) => ({ ...prev, email }));
              }
            }}
            className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input placeholder={t('Delivery Address')} value={custForm.delivery_address} onChange={(e) => setCustForm({ ...custForm, delivery_address: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            <input placeholder={t('Location / City')} value={custForm.location} onChange={(e) => setCustForm({ ...custForm, location: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          </div>
          <textarea rows={2} placeholder={t('Notes')} value={custForm.notes} onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />

          <div className="rounded-xl border border-dash-border bg-dash-input p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-dash-muted">
                <Globe className="h-3.5 w-3.5 text-dash-primaryText" />
                {isSenderPortal
                  ? t('Package Picker Account (Optional)')
                  : t('Website User Account (Optional)')}
              </div>
              {custForm.sender_account_id && websiteUserMode === 'existing' && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedWebsiteUser(null);
                    setCustForm({ ...custForm, sender_account_id: '' });
                    setWebsiteUserMode('none');
                  }}
                  className="text-xs font-medium text-dash-danger hover:underline"
                >
                  {isSenderPortal ? t('Unlink picker') : t('Unlink user')}
                </button>
              )}
            </div>

            <div
              className={`grid grid-cols-1 gap-1.5 rounded-lg border border-dash-border bg-dash-input p-1 text-xs font-medium ${
                isSenderPortal ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
              }`}
            >
              <button
                type="button"
                onClick={() => setWebsiteUserMode('none')}
                className={`rounded-md px-2 py-1.5 transition ${websiteUserMode === 'none' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'}`}
              >
                {t('None')}
              </button>
              <button
                type="button"
                onClick={() => setWebsiteUserMode('existing')}
                className={`rounded-md px-2 py-1.5 transition ${websiteUserMode === 'existing' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'}`}
              >
                {t('Link Existing')}
              </button>
              {!isSenderPortal && (
                <button
                  type="button"
                  onClick={() => {
                    setWebsiteUserMode('create');
                    setNewWebsiteUser((prev) => ({
                      ...prev,
                      email: prev.email || custForm.email,
                    }));
                  }}
                  className={`rounded-md px-2 py-1.5 transition ${websiteUserMode === 'create' ? 'bg-dash-active text-dash-primaryText ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'}`}
                >
                  {t('+ Add Website User')}
                </button>
              )}
            </div>

            {websiteUserMode === 'none' && (
              <p className="text-xs text-dash-muted">
                {isSenderPortal
                  ? t('Save customer details only without linking a package picker account.')
                  : t('Save customer details only (automatically links if phone or email already matches a registered user).')}
              </p>
            )}

            {websiteUserMode === 'existing' && (
              <div className="space-y-2">
                {custForm.sender_account_id && (
                  <div className="flex items-center justify-between rounded-lg border border-[#6C72FF]/30 bg-[#3A36DB]/15 px-3 py-2 text-xs text-dash-text">
                    <span>
                      {t('Linked to:')}{' '}
                      <strong>
                        {selectedWebsiteUser
                          ? `${selectedWebsiteUser.full_name} (@${selectedWebsiteUser.username})`
                          : `${t('Account')} #${custForm.sender_account_id.slice(-6)}`}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWebsiteUser(null);
                        setCustForm({ ...custForm, sender_account_id: '' });
                      }}
                      className="font-semibold text-dash-primaryText hover:underline"
                    >
                      {t('Change')}
                    </button>
                  </div>
                )}
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-dash-muted" />
                  <input
                    placeholder={
                      isSenderPortal
                        ? t('Search package picker by name, @username, phone, or email...')
                        : t('Search registered user by name, @username, phone, or email...')
                    }
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    className="w-full rounded-lg border border-dash-border bg-dash-input pl-8 pr-3 py-2 text-xs"
                  />
                </div>
                {userSuggestions.length > 0 ? (
                  <div className="max-h-36 overflow-y-auto rounded-lg border border-dash-border bg-dash-input divide-y divide-dash-divider">
                    {userSuggestions.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setSelectedWebsiteUser(u);
                          setCustForm((prev) => ({
                            ...prev,
                            sender_account_id: u.id,
                            full_name: prev.full_name || u.full_name,
                            phone_number: prev.phone_number || u.phone_number || '',
                            email: prev.email || u.email || '',
                          }));
                          setUserSearchQuery('');
                        }}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs transition hover:bg-dash-surfaceAlt"
                      >
                        <div>
                          <div className="font-semibold text-dash-text">
                            {u.full_name} <span className="text-dash-muted">@{u.username}</span>
                          </div>
                          <div className="text-[11px] text-dash-muted">
                            {u.phone_number || u.email} · {ts(u.role)}
                          </div>
                        </div>
                        <span className="font-semibold text-dash-primaryText">{t('Select')}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-dash-muted">
                    {isSenderPortal
                      ? t('No matching package picker accounts found.')
                      : t('No matching user accounts found.')}
                  </p>
                )}
              </div>
            )}

            {!isSenderPortal && websiteUserMode === 'create' && (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    placeholder={t('Username (min 3 chars) *')}
                    value={newWebsiteUser.username}
                    onChange={(e) => setNewWebsiteUser({ ...newWebsiteUser, username: e.target.value })}
                    className="w-full rounded-lg border border-dash-border bg-dash-input px-3 py-2 text-xs"
                  />
                  <select
                    value={newWebsiteUser.role}
                    onChange={(e) => setNewWebsiteUser({ ...newWebsiteUser, role: e.target.value })}
                    className="w-full rounded-lg border border-dash-border bg-dash-input px-3 py-2 text-xs"
                  >
                    <option value="package_sender">{t('Package Sender Portal')}</option>
                    <option value="package_picker">{t('Package Picker Portal')}</option>
                    <option value="user">{t('Standard Business User')}</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    type="email"
                    placeholder={t('Login Email *')}
                    value={newWebsiteUser.email}
                    onChange={(e) => setNewWebsiteUser({ ...newWebsiteUser, email: e.target.value })}
                    className="w-full rounded-lg border border-dash-border bg-dash-input px-3 py-2 text-xs"
                  />
                  <input
                    required
                    type="password"
                    minLength={8}
                    placeholder={t('Password (min 8 chars) *')}
                    value={newWebsiteUser.password}
                    onChange={(e) => setNewWebsiteUser({ ...newWebsiteUser, password: e.target.value })}
                    className="w-full rounded-lg border border-dash-border bg-dash-input px-3 py-2 text-xs"
                  />
                </div>
                <p className="text-[11px] text-dash-muted">
                  {t('Creates a new website login linked to this customer. They can sign in using username, email, or phone number.')}
                </p>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit">{websiteUserMode === 'create' ? t('Save Customer & Create User') : t('Save Customer')}</Button>
          </div>
        </form>
      </Modal>

      {/* Customer Statement Modal */}
      <Modal
        open={Boolean(statement)}
        onClose={() => {
          setStatement(null);
          if (searchParams.get('id')) {
            searchParams.delete('id');
            setSearchParams(searchParams, { replace: true });
          }
        }}
        title={`${t('Customer Statement')} — ${statement?.customer.full_name || ''}`}
        maxWidth="max-w-3xl"
      >
        {statement && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => openPaymentModal(statement.customer)}>
                <CreditCard className="h-3.5 w-3.5" /> {t('Record Payment')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate(`/packages?q=${encodeURIComponent(statement.customer.phone_number)}`)}
              >
                <Package className="h-3.5 w-3.5" /> {t('View Packages')}
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Earned Charges')}</div>
                <div className="font-bold">{formatMoney(statement.customer.total_amount_owed_etb)}</div>
              </div>
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Collected Cash')}</div>
                <div className="font-bold text-dash-primaryText">{formatMoney(statement.customer.total_amount_paid_etb)}</div>
              </div>
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Advance Deposit')}</div>
                <div className="font-bold text-dash-warning">{formatMoney(statement.customer.advance_deposit_etb)}</div>
              </div>
              <div className="rounded-xl bg-dash-input p-3">
                <div className="text-xs text-dash-muted">{t('Outstanding')}</div>
                <div className="font-bold text-dash-danger">{formatMoney(statement.customer.outstanding_balance_etb)}</div>
              </div>
            </div>

            <div>
              <h4 className="mb-2 font-semibold text-dash-text">{t('Packages')}</h4>
              <div className="space-y-2">
                {statement.packages.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-xl border border-dash-divider px-3 py-2">
                    <div>
                      <span className="font-semibold text-dash-accentText">{p.package_code}</span> · {p.item_name}
                      <div className="text-xs text-dash-muted">{formatDate(p.collection_date)}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={p.status} />
                      <span className="font-semibold">{formatMoney(p.agreed_total_etb)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="mb-2 font-semibold text-dash-text">{t('Payments')}</h4>
              {statement.payments.length === 0 ? (
                <p className="text-xs text-dash-muted">{t('No payments recorded yet.')}</p>
              ) : (
                <div className="space-y-2">
                  {statement.payments.map((pay) => (
                    <div key={pay.id} className="flex items-center justify-between rounded-xl border border-dash-divider px-3 py-2">
                      <div>
                        <span className="font-medium">{ts(pay.payment_method)}</span> ({t(pay.payment_timing)})
                        <div className="text-xs text-dash-muted">
                          {formatDate(pay.payment_date)} · {formatMoney(pay.original_amount, pay.original_currency)}
                          {pay.reference_number ? ` · ${t('Ref')}: ${pay.reference_number}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-dash-primaryText">{formatMoney(pay.amount_etb)}</span>
                        <button
                          type="button"
                          title={t('Reverse payment')}
                          onClick={() => setReverseTarget(pay)}
                          className="rounded-lg p-1 text-dash-muted hover:bg-[#FF5A65]/15 hover:text-dash-danger"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payCustomer)}
        onClose={() => setPayCustomer(null)}
        title={`${t('Record Payment')} — ${payCustomer?.full_name || ''}`}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleCreatePayment} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Trip')}</label>
              <select
                value={payForm.trip_id}
                onChange={(e) => setPayForm({ ...payForm, trip_id: e.target.value })}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('General / No specific trip')}</option>
                {trips.map((tItem) => (
                  <option key={tItem.trip.id} value={tItem.trip.id}>{tItem.trip.trip_code} — {tItem.trip.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Amount *')}</label>
              <input type="number" step="0.01" required value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Currency')}</label>
              <select
                value={payForm.currency}
                onChange={(e) => {
                  const cur = e.target.value as Currency;
                  const pref = findPreferredAccount(cur, payForm.payment_method, cashes, banks);
                  setPayForm({ ...payForm, currency: cur, account_type: pref.account_type, account_id: pref.account_id });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="ETB">ETB</option>
                <option value="USD">USD</option>
                <option value="AED">AED</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Payment Date *')}</label>
              <input type="date" required value={payForm.payment_date} onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Payment Method')}</label>
              <select
                value={payForm.payment_method}
                onChange={(e) => {
                  const pm = e.target.value;
                  const pref = findPreferredAccount(payForm.currency, pm, cashes, banks);
                  setPayForm({ ...payForm, payment_method: pm, account_type: pref.account_type, account_id: pref.account_id });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="Cash">{t('Cash')}</option>
                <option value="Bank Transfer">{t('Bank Transfer')}</option>
                <option value="Telebirr">{t('Telebirr')}</option>
                <option value="Other">{t('Other')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Payment Timing')}</label>
              <select value={payForm.payment_timing} onChange={(e) => setPayForm({ ...payForm, payment_timing: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm">
                <option value="before_delivery">{t('Before Delivery (Deposit)')}</option>
                <option value="during_delivery">{t('During Delivery')}</option>
                <option value="after_delivery">{t('After Delivery (Balance)')}</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Deposit Into Wallet/Bank')}</label>
              <select
                value={payForm.account_id ? `${payForm.account_type}:${payForm.account_id}` : ''}
                onChange={(e) => {
                  if (!e.target.value) {
                    setPayForm({ ...payForm, account_type: '', account_id: '' });
                    return;
                  }
                  const [acctType, id] = e.target.value.split(':');
                  setPayForm({ ...payForm, account_type: acctType, account_id: id });
                }}
                className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm"
              >
                <option value="">{t('Record only (do not adjust wallet)')}</option>
                {accountOptions.map((o) => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>
          {payPackages.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Related Packages (optional)')}</label>
              <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-dash-border p-2 text-xs">
                {payPackages.map((p) => (
                  <label key={p.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={payForm.package_ids.includes(p.id)}
                      onChange={() =>
                        setPayForm((prev) => ({
                          ...prev,
                          package_ids: prev.package_ids.includes(p.id)
                            ? prev.package_ids.filter((x) => x !== p.id)
                            : [...prev.package_ids, p.id],
                        }))
                      }
                    />
                    <span>{p.package_code} — {p.item_name} ({formatMoney(p.agreed_total_etb)})</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <input placeholder={t('Reference Number')} value={payForm.reference_number} onChange={(e) => setPayForm({ ...payForm, reference_number: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          <input placeholder={t('Notes (optional)')} value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} className="w-full rounded-xl border border-dash-border px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPayCustomer(null)}>{t('Cancel')}</Button>
            <Button type="submit">{t('Save Payment')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(reverseTarget)}
        title={t('Reverse Customer Payment')}
        message={t('Reverse payment of {amount}? This creates a compensating ledger entry and restores the wallet balance if linked.', {
          amount: formatMoney(reverseTarget?.amount_etb),
        })}
        confirmLabel={t('Reverse Payment')}
        onConfirm={handleReversePayment}
        onCancel={() => setReverseTarget(null)}
      />
    </div>
  );
};
