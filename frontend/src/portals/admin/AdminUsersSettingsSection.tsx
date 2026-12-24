import React, { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Pencil, Plane, Receipt, RefreshCw, Trash2, UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorBanner,
  LoadingState,
  Modal,
  StatusBadge,
} from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type { Currency, TripStatus } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

interface ManagedUserSummary {
  id: string;
  username: string;
  email: string;
  phone_number?: string;
  full_name: string;
  role: string;
  is_active: boolean;
  has_recovery_password?: boolean;
  created_at: string;
  trips_count: number;
  expenses_count: number;
  total_expenses_etb: string;
  packages_count: number;
  sales_count: number;
}

interface ManagedExpenseRow {
  id: string;
  owner_id: string;
  owner_username: string;
  owner_full_name: string;
  title: string;
  category_group: string;
  category: string;
  original_amount: string;
  original_currency: Currency;
  amount_etb: string;
  date: string;
  nights?: number;
  description?: string;
}

interface ManagedTripRow {
  owner_username: string;
  owner_full_name: string;
  trip: {
    id: string;
    owner_id: string;
    trip_code: string;
    name: string;
    departure_date: string;
    return_date?: string;
    status: TripStatus;
    notes?: string;
  };
  total_trip_expenses_etb: string;
  total_trip_revenue_etb: string;
  net_trip_profit_etb: string;
  packages_collected: number;
}

export const AdminUsersSettingsSection: React.FC = () => {
  const { user: currentAdmin } = useAuth();
  const { t, ts } = useLanguage();
  const [tab, setTab] = useState<'users' | 'expenses' | 'trips'>('users');
  const [users, setUsers] = useState<ManagedUserSummary[]>([]);
  const [expenses, setExpenses] = useState<ManagedExpenseRow[]>([]);
  const [trips, setTrips] = useState<ManagedTripRow[]>([]);
  const [inspectUserId, setInspectUserId] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<ManagedUserSummary | null>(null);
  const [resetUser, setResetUser] = useState<ManagedUserSummary | null>(null);
  const [deleteUser, setDeleteUser] = useState<ManagedUserSummary | null>(null);

  const [editExp, setEditExp] = useState<ManagedExpenseRow | null>(null);
  const [deleteExp, setDeleteExp] = useState<ManagedExpenseRow | null>(null);
  const [editTrip, setEditTrip] = useState<ManagedTripRow | null>(null);
  const [deleteTrip, setDeleteTrip] = useState<ManagedTripRow | null>(null);

  const [createForm, setCreateForm] = useState({
    username: '',
    email: '',
    phone_number: '',
    full_name: '',
    password: '',
    role: 'package_picker',
  });
  const [editForm, setEditForm] = useState({
    username: '',
    full_name: '',
    email: '',
    phone_number: '',
    role: 'package_picker',
    is_active: true,
  });
  const [newPassword, setNewPassword] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [showRecoveryPw, setShowRecoveryPw] = useState(false);
  const [copiedPw, setCopiedPw] = useState(false);
  const [loadingRecovery, setLoadingRecovery] = useState(false);
  const [inlinePasswords, setInlinePasswords] = useState<Record<string, string>>({});
  const [inlineBusyId, setInlineBusyId] = useState('');

  const toggleInlineReveal = async (u: ManagedUserSummary) => {
    if (inlinePasswords[u.id]) {
      setInlinePasswords((prev) => {
        const next = { ...prev };
        delete next[u.id];
        return next;
      });
      return;
    }
    setInlineBusyId(u.id);
    setError('');
    try {
      const res = await apiRequest<{ recovery_password: string }>(`/admin/users/${u.id}/recovery-password`);
      setInlinePasswords((prev) => ({ ...prev, [u.id]: res.recovery_password }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Unable to reveal password'));
    } finally {
      setInlineBusyId('');
    }
  };

  const generateInlinePassword = async (u: ManagedUserSummary) => {
    setInlineBusyId(u.id);
    setError('');
    try {
      const res = await apiRequest<{ recovery_password: string }>(`/admin/users/${u.id}/recovery-password`, {
        method: 'POST',
      });
      setInlinePasswords((prev) => ({ ...prev, [u.id]: res.recovery_password }));
      setMsg(t('Issued viewable recovery password for @{username}.', { username: u.username }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to issue recovery password'));
    } finally {
      setInlineBusyId('');
    }
  };

  const [expForm, setExpForm] = useState({
    title: '',
    category_group: '',
    category: '',
    amount: '',
    currency: 'ETB' as Currency,
    date: '',
    nights: '',
    description: '',
  });
  const [tripForm, setTripForm] = useState({
    name: '',
    departure_date: '',
    return_date: '',
    status: 'Ongoing' as TripStatus,
    notes: '',
  });

  const loadAll = async (selectedUid = inspectUserId) => {
    setLoading(true);
    setError('');
    try {
      const qs = selectedUid ? `?user_id=${selectedUid}` : '';
      const [uRes, eRes, tRes] = await Promise.all([
        apiRequest<{ users: ManagedUserSummary[] }>('/admin/users'),
        apiRequest<{ expenses: ManagedExpenseRow[] }>(`/admin/expenses${qs}`),
        apiRequest<{ trips: ManagedTripRow[] }>(`/admin/trips${qs}`),
      ]);
      setUsers(uRes.users);
      setExpenses(eRes.expenses);
      setTrips(tRes.trips);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load admin user directory'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll(inspectUserId);
  }, [inspectUserId]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await apiRequest('/admin/users', { method: 'POST', body: JSON.stringify(createForm) });
      setCreateOpen(false);
      setCreateForm({ username: '', email: '', phone_number: '', full_name: '', password: '', role: 'package_picker' });
      setMsg(t('New user account created.'));
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to create user'));
    } finally {
      setSaving(false);
    }
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/admin/users/${editUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setEditUser(null);
      setMsg(t('User information updated.'));
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update user'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: ManagedUserSummary) => {
    setError('');
    try {
      await apiRequest(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      setMsg(t('Updated status for @{username}.', { username: u.username }));
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update status'));
    }
  };

  const openRecoveryModal = async (u: ManagedUserSummary) => {
    setModalError('');
    setNewPassword('');
    setRecoveryPassword('');
    setShowRecoveryPw(false);
    setCopiedPw(false);
    setResetUser(u);
    if (u.has_recovery_password) {
      setLoadingRecovery(true);
      try {
        const res = await apiRequest<{ recovery_password: string }>(`/admin/users/${u.id}/recovery-password`);
        setRecoveryPassword(res.recovery_password);
      } catch (err) {
        setModalError(err instanceof Error ? err.message : t('Unable to retrieve recovery password'));
      } finally {
        setLoadingRecovery(false);
      }
    }
  };

  const handleGenerateRecoveryPw = async () => {
    if (!resetUser) return;
    setLoadingRecovery(true);
    setModalError('');
    try {
      const res = await apiRequest<{ recovery_password: string }>(`/admin/users/${resetUser.id}/recovery-password`, {
        method: 'POST',
      });
      setRecoveryPassword(res.recovery_password);
      setShowRecoveryPw(true);
      setMsg(t('Generated recovery password for @{username}.', { username: resetUser.username }));
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to generate recovery password'));
    } finally {
      setLoadingRecovery(false);
    }
  };

  const handleResetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setSaving(true);
    setModalError('');
    try {
      const res = await apiRequest<{ recovery_password?: string }>(`/admin/users/${resetUser.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      });
      setRecoveryPassword(res.recovery_password || newPassword);
      setShowRecoveryPw(true);
      setNewPassword('');
      setMsg(t('Password updated for @{username}.', { username: resetUser.username }));
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to reset password'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUser) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/admin/users/${deleteUser.id}`, { method: 'DELETE' });
      setMsg(t('Removed user @{username} and all their records.', { username: deleteUser.username }));
      setDeleteUser(null);
      if (inspectUserId === deleteUser.id) setInspectUserId('');
      await loadAll('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove user'));
      setDeleteUser(null);
    } finally {
      setSaving(false);
    }
  };

  const handleEditExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editExp) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/admin/expenses/${editExp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: expForm.title,
          category_group: expForm.category_group,
          category: expForm.category,
          amount: expForm.amount,
          currency: expForm.currency,
          date: expForm.date,
          nights: expForm.nights ? Number(expForm.nights) : undefined,
          description: expForm.description,
        }),
      });
      setEditExp(null);
      setMsg(t('User expense updated.'));
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update expense'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteExp) return;
    setSaving(true);
    try {
      await apiRequest(`/admin/expenses/${deleteExp.id}`, { method: 'DELETE' });
      setMsg(t('Removed expense "{title}".', { title: deleteExp.title }));
      setDeleteExp(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove expense'));
      setDeleteExp(null);
    } finally {
      setSaving(false);
    }
  };

  const handleEditTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTrip) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/admin/trips/${editTrip.trip.id}`, {
        method: 'PATCH',
        body: JSON.stringify(tripForm),
      });
      setEditTrip(null);
      setMsg(t('User trip updated.'));
      await loadAll();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update trip'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTrip = async () => {
    if (!deleteTrip) return;
    setSaving(true);
    try {
      await apiRequest(`/admin/trips/${deleteTrip.trip.id}`, { method: 'DELETE' });
      setMsg(t('Removed trip {code}.', { code: deleteTrip.trip.trip_code }));
      setDeleteTrip(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove trip'));
      setDeleteTrip(null);
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.phone_number || '').toLowerCase().includes(q)
    );
  });

  return (
    <Card className="p-4 sm:p-6">
      <div className="mb-4 flex flex-col justify-between gap-3 border-b border-dash-border pb-4 sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3A36DB]/15 px-2.5 py-0.5 text-[11px] font-bold text-dash-primaryText">
            {t('Independent Admin Governance')}
          </span>
          <h2 className="mt-1 text-xl font-extrabold text-dash-text">
            {t('Manage Users & User Information')}
          </h2>
          <p className="text-xs text-dash-muted">
            {t('Add new Pickers/Senders, edit user details, suspend access, or edit & remove their expenses and trips')}
          </p>
        </div>
        <Button
          onClick={() => {
            setModalError('');
            setCreateOpen(true);
          }}
          className="min-h-[48px] w-full sm:w-auto"
        >
          <UserPlus className="h-4 w-4" /> {t('Add New User')}
        </Button>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBanner message={error} onDismiss={() => setError('')} />
        </div>
      )}
      {msg && (
        <div className="mb-4 rounded-2xl border border-[#14CA74]/30 bg-[#05C168]/15 px-4 py-3 text-sm text-dash-success">
          {msg}
        </div>
      )}

      {/* Section Tabs */}
      <div className="mb-4 grid grid-cols-1 gap-1.5 rounded-xl border border-dash-border bg-dash-input p-1 text-xs font-semibold sm:inline-grid sm:grid-cols-3">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
            tab === 'users' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'
          }`}
        >
          <Users className="h-3.5 w-3.5" /> {t('Users')} ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('expenses')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
            tab === 'expenses' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'
          }`}
        >
          <Receipt className="h-3.5 w-3.5" /> {t('User Expenses')} ({expenses.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('trips')}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
            tab === 'trips' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'
          }`}
        >
          <Plane className="h-3.5 w-3.5" /> {t('User Trips')} ({trips.length})
        </button>
      </div>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        {tab === 'users' ? (
          <>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search name, @username, or email...')}
              className="w-full min-w-0 rounded-2xl border border-dash-border bg-dash-input px-3.5 py-2 text-sm sm:min-w-[200px] sm:flex-1"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-2xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
            >
              <option value="all">{t('All Roles')}</option>
              <option value="package_picker">{t('Package Pickers')}</option>
              <option value="package_sender">{t('Package Senders')}</option>
              <option value="user">{t('Standard Users')}</option>
              <option value="admin">{t('Admins')}</option>
            </select>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-dash-muted">{t('Filter User:')}</span>
            <select
              value={inspectUserId}
              onChange={(e) => setInspectUserId(e.target.value)}
              className="rounded-2xl border border-dash-border bg-dash-input px-3 py-2 text-sm"
            >
              <option value="">{t('All Users')}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} (@{u.username} · {ts(u.role)})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <LoadingState label={t('Loading managed accounts...')} />
      ) : tab === 'users' ? (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">{t('User')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Role')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Status')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Password')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Records')}</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dash-divider">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="h-14 transition dash-row-hover">
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="font-bold text-dash-text">{u.full_name}</div>
                    <div className="text-xs text-dash-muted">
                      @{u.username} · {u.email}
                      {u.phone_number ? ` · ${u.phone_number}` : ''}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="rounded-full bg-dash-surfaceAlt px-2.5 py-0.5 text-xs font-semibold text-dash-primaryText">
                      {ts(u.role)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <button
                      type="button"
                      disabled={u.id === currentAdmin?.id}
                      onClick={() => handleToggleActive(u)}
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        u.is_active ? 'bg-[#05C168]/15 text-dash-success' : 'bg-[#FF5A65]/15 text-dash-danger'
                      }`}
                    >
                      {u.is_active ? t('Active') : t('Suspended')}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {inlinePasswords[u.id] ? (
                      <div className="inline-flex items-center gap-1.5 rounded-xl border border-dash-border bg-dash-input px-2.5 py-1">
                        <code className="font-mono text-xs font-bold text-dash-text">{inlinePasswords[u.id]}</code>
                        <button type="button" title={t('Hide')} onClick={() => toggleInlineReveal(u)} className="text-dash-muted hover:text-dash-text">
                          <EyeOff className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" title={t('Copy')} onClick={() => { navigator.clipboard?.writeText(inlinePasswords[u.id]); setMsg(t('Copied password for @{username}', { username: u.username })); }} className="text-dash-primaryText hover:text-dash-text">
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : u.has_recovery_password ? (
                      <button
                        type="button"
                        disabled={inlineBusyId === u.id}
                        onClick={() => toggleInlineReveal(u)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-dash-border bg-dash-input px-2.5 py-1 text-xs font-semibold text-dash-primaryText dash-row-hover"
                      >
                        <Eye className="h-3.5 w-3.5" /> {inlineBusyId === u.id ? t('Loading...') : t('Show Password')}
                      </button>
                    ) : u.id === currentAdmin?.id ? (
                      <span className="text-xs text-dash-muted">{t('Admin Protected')}</span>
                    ) : (
                      <button
                        type="button"
                        disabled={inlineBusyId === u.id}
                        onClick={() => generateInlinePassword(u)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#3A36DB]/15 px-2.5 py-1 text-xs font-bold text-dash-primaryText hover:brightness-95"
                      >
                        <RefreshCw className="h-3 w-3" /> {inlineBusyId === u.id ? t('Issuing...') : t('Issue Recovery PW')}
                      </button>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-dash-muted">
                    {u.trips_count} {t('trips')} · {u.expenses_count} {t('expenses')} · {u.packages_count} {t('pkgs')}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right space-x-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setInspectUserId(u.id);
                        setTab('expenses');
                      }}
                    >
                      <Eye className="h-3.5 w-3.5" /> {t('Inspect')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setModalError('');
                        setEditUser(u);
                        setEditForm({
                          username: u.username,
                          full_name: u.full_name,
                          email: u.email,
                          phone_number: u.phone_number || '',
                          role: u.role,
                          is_active: u.is_active,
                        });
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openRecoveryModal(u)}
                    >
                      <KeyRound className="h-3.5 w-3.5" /> {t('Password')}
                    </Button>
                    {u.id !== currentAdmin?.id && (
                      <Button size="sm" variant="ghost" onClick={() => setDeleteUser(u)}>
                        <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-dash-muted">
                    {t('No users match this filter.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : tab === 'expenses' ? (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">{t('Date')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('User')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Title & Category')}</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">ETB</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dash-divider">
              {expenses.map((e) => (
                <tr key={e.id} className="h-14 transition dash-row-hover">
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-dash-muted">{formatDate(e.date)}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="font-semibold text-dash-text">{e.owner_full_name}</div>
                    <div className="text-xs text-dash-muted">@{e.owner_username}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="font-semibold text-dash-text">{e.title}</div>
                    <div className="text-xs text-dash-muted">{t(e.category_group)} · {e.category}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-dash-text">
                    {formatMoney(e.amount_etb)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right space-x-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setModalError('');
                        setEditExp(e);
                        setExpForm({
                          title: e.title,
                          category_group: e.category_group,
                          category: e.category,
                          amount: e.original_amount,
                          currency: e.original_currency,
                          date: e.date.slice(0, 10),
                          nights: e.nights ? String(e.nights) : '',
                          description: e.description || '',
                        });
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleteExp(e)}>
                      <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                    </Button>
                  </td>
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-dash-muted">
                    {t('No user expenses recorded yet.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
              <tr>
                <th className="whitespace-nowrap px-4 py-3">{t('User')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Trip')}</th>
                <th className="whitespace-nowrap px-4 py-3">{t('Status')}</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">{t('Expenses')}</th>
                <th className="whitespace-nowrap px-4 py-3 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dash-divider">
              {trips.map((row) => (
                <tr key={row.trip.id} className="h-14 transition dash-row-hover">
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="font-semibold text-dash-text">{row.owner_full_name}</div>
                    <div className="text-xs text-dash-muted">@{row.owner_username}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="font-bold text-dash-text">{row.trip.name}</div>
                    <div className="text-xs text-dash-muted">{row.trip.trip_code} · {formatDate(row.trip.departure_date)}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <StatusBadge status={row.trip.status} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-dash-text">
                    {formatMoney(row.total_trip_expenses_etb)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right space-x-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setModalError('');
                        setEditTrip(row);
                        setTripForm({
                          name: row.trip.name,
                          departure_date: row.trip.departure_date.slice(0, 10),
                          return_date: row.trip.return_date ? row.trip.return_date.slice(0, 10) : '',
                          status: row.trip.status,
                          notes: row.trip.notes || '',
                        });
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" /> {t('Edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeleteTrip(row)}>
                      <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                    </Button>
                  </td>
                </tr>
              ))}
              {trips.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-dash-muted">
                    {t('No user trips recorded yet.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modals */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('Add New User')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleCreateUser} className="space-y-3">
          <input required minLength={3} placeholder={`${t('Username')} *`} value={createForm.username} onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input required type="email" placeholder={`${t('Email Address')} *`} value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input type="tel" placeholder={t('Phone Number (for login & package linking)')} value={createForm.phone_number} onChange={(e) => setCreateForm({ ...createForm, phone_number: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input required placeholder={`${t('Full Name')} *`} value={createForm.full_name} onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <select value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm">
            <option value="package_picker">{t('Package Picker (Collect & Deliver)')}</option>
            <option value="package_sender">{t('Package Sender (Track & Shipments)')}</option>
            <option value="user">{t('Standard Business User')}</option>
            <option value="staff">{t('Staff')}</option>
            <option value="admin">{t('Administrator')}</option>
          </select>
          <input required type="password" minLength={8} placeholder={t('Password (min 8 chars) *')} value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Creating...') : t('Create User')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editUser)} onClose={() => setEditUser(null)} title={`${t('Edit User')} — @${editUser?.username || ''}`} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEditUser} className="space-y-3">
          <input required minLength={3} placeholder={`${t('Username')} *`} value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input required placeholder={`${t('Full Name')} *`} value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input required type="email" placeholder={`${t('Email Address')} *`} value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input type="tel" placeholder={t('Phone Number (for login & package linking)')} value={editForm.phone_number} onChange={(e) => setEditForm({ ...editForm, phone_number: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm">
            <option value="package_picker">{t('Package Picker')}</option>
            <option value="package_sender">{t('Package Sender')}</option>
            <option value="user">{t('Standard Business User')}</option>
            <option value="staff">{t('Staff')}</option>
            <option value="admin">{t('Administrator')}</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-dash-text">
            <input type="checkbox" checked={editForm.is_active} onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })} />
            <span>{t('Account Active')}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditUser(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Save Changes')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetUser)} onClose={() => setResetUser(null)} title={`${t('Password & Recovery')} — @${resetUser?.username || ''}`} error={modalError} onClearError={() => setModalError('')}>
        <div className="space-y-4">
          <div className="rounded-2xl border border-dash-border bg-dash-input p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-dash-muted">
                {t('Recovery / Issued Password')}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={loadingRecovery || resetUser?.id === currentAdmin?.id}
                onClick={handleGenerateRecoveryPw}
              >
                <RefreshCw className="h-3.5 w-3.5" /> {t('Generate New')}
              </Button>
            </div>
            {loadingRecovery ? (
              <div className="py-2 text-xs text-dash-muted">{t('Loading recovery password...')}</div>
            ) : recoveryPassword ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dash-border bg-dash-input px-3 py-2">
                <code className="font-mono text-sm font-bold text-dash-text">
                  {showRecoveryPw ? recoveryPassword : '••••••••••••'}
                </code>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowRecoveryPw((v) => !v)}
                  >
                    {showRecoveryPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {showRecoveryPw ? t('Hide') : t('Show')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      navigator.clipboard?.writeText(recoveryPassword);
                      setCopiedPw(true);
                      setTimeout(() => setCopiedPw(false), 1500);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> {copiedPw ? t('Copied!') : t('Copy')}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-dash-muted">
                {resetUser?.id === currentAdmin?.id
                  ? t('Your own admin password is protected by one-way hashing.')
                  : t('This user set their own private password (one-way hashed). Click "Generate New" above or set a custom password below to issue a viewable recovery password.')}
              </p>
            )}
          </div>

          <form onSubmit={handleResetPw} className="space-y-3 border-t border-dash-border pt-3">
            <label className="block text-xs font-bold uppercase tracking-wide text-dash-muted">
              {t('Or Set Custom Password')}
            </label>
            <input required type="password" minLength={8} placeholder={t('New Password (min 8 chars)')} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setResetUser(null)}>{t('Close')}</Button>
              <Button type="submit" disabled={saving}>{t('Save Custom Password')}</Button>
            </div>
          </form>
        </div>
      </Modal>

      <Modal open={Boolean(editExp)} onClose={() => setEditExp(null)} title={t('Edit User Expense')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEditExpense} className="space-y-3">
          <input required placeholder={t('Title')} value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder={t('Category')} value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <input type="number" step="0.01" required placeholder={t('Amount')} value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={expForm.date} onChange={(e) => setExpForm({ ...expForm, date: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <input type="number" min="1" placeholder={t('Hotel Nights (optional)')} value={expForm.nights} onChange={(e) => setExpForm({ ...expForm, nights: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          </div>
          <textarea rows={2} placeholder={t('Description')} value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditExp(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{t('Save Expense')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editTrip)} onClose={() => setEditTrip(null)} title={`${t('Edit User Trip')} — ${editTrip?.trip.trip_code || ''}`} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEditTrip} className="space-y-3">
          <input required placeholder={t('Trip Name')} value={tripForm.name} onChange={(e) => setTripForm({ ...tripForm, name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={tripForm.departure_date} onChange={(e) => setTripForm({ ...tripForm, departure_date: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <select value={tripForm.status} onChange={(e) => setTripForm({ ...tripForm, status: e.target.value as TripStatus })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm">
              <option value="Planning">{t('Planning')}</option>
              <option value="Ongoing">{t('Ongoing')}</option>
              <option value="Completed">{t('Completed')}</option>
            </select>
          </div>
          <textarea rows={2} placeholder={t('Notes')} value={tripForm.notes} onChange={(e) => setTripForm({ ...tripForm, notes: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditTrip(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{t('Save Trip')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteUser)}
        title={t('Remove User Account')}
        message={t('Permanently remove "{name}" (@{username}) and all of their trips, expenses, packages, and wallets?', {
          name: deleteUser?.full_name || '',
          username: deleteUser?.username || '',
        })}
        confirmLabel={t('Remove User')}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteUser(null)}
        loading={saving}
      />
      <ConfirmDialog
        open={Boolean(deleteExp)}
        title={t('Remove Expense')}
        message={t('Remove expense "{title}" belonging to @{user}?', {
          title: deleteExp?.title || '',
          user: deleteExp?.owner_username || '',
        })}
        confirmLabel={t('Remove Expense')}
        onConfirm={handleDeleteExpense}
        onCancel={() => setDeleteExp(null)}
        loading={saving}
      />
      <ConfirmDialog
        open={Boolean(deleteTrip)}
        title={t('Remove Trip')}
        message={t('Archive trip {code} ("{name}") belonging to @{user}?', {
          code: deleteTrip?.trip.trip_code || '',
          name: deleteTrip?.trip.name || '',
          user: deleteTrip?.owner_username || '',
        })}
        confirmLabel={t('Remove Trip')}
        onConfirm={handleDeleteTrip}
        onCancel={() => setDeleteTrip(null)}
        loading={saving}
      />
    </Card>
  );
};
