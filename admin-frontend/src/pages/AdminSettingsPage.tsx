import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Plane,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorBanner,
  LoadingState,
  Modal,
} from '../components/ui/Primitives';
import { useAdminAuth } from '../context/AdminAuthContext';
import { useLanguage } from '@shared/context/LanguageContext';
import type { AdminExpenseRow, AdminTripRow, AdminUserSummary } from '../types';
import { formatDate, formatMoney } from '../utils/format';

export const AdminSettingsPage: React.FC = () => {
  const { admin, logout } = useAdminAuth();
  const { t, ts } = useLanguage();
  const [tab, setTab] = useState<'users' | 'expenses' | 'trips'>('users');
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [expenses, setExpenses] = useState<AdminExpenseRow[]>([]);
  const [trips, setTrips] = useState<AdminTripRow[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [profileForm, setProfileForm] = useState({
    full_name: admin?.full_name || '',
    email: admin?.email || '',
  });
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<AdminUserSummary | null>(null);
  const [resetUser, setResetUser] = useState<AdminUserSummary | null>(null);
  const [deleteUser, setDeleteUser] = useState<AdminUserSummary | null>(null);
  const [editExp, setEditExp] = useState<AdminExpenseRow | null>(null);
  const [deleteExp, setDeleteExp] = useState<AdminExpenseRow | null>(null);
  const [editTrip, setEditTrip] = useState<AdminTripRow | null>(null);
  const [deleteTrip, setDeleteTrip] = useState<AdminTripRow | null>(null);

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
  const [newUserPassword, setNewUserPassword] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [showRecoveryPw, setShowRecoveryPw] = useState(false);
  const [copiedPw, setCopiedPw] = useState(false);
  const [loadingRecovery, setLoadingRecovery] = useState(false);
  const [inlinePasswords, setInlinePasswords] = useState<Record<string, string>>({});
  const [inlineBusyId, setInlineBusyId] = useState('');

  const toggleInlineReveal = async (u: AdminUserSummary) => {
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

  const generateInlinePassword = async (u: AdminUserSummary) => {
    setInlineBusyId(u.id);
    setError('');
    try {
      const res = await apiRequest<{ recovery_password: string }>(`/admin/users/${u.id}/recovery-password`, {
        method: 'POST',
      });
      setInlinePasswords((prev) => ({ ...prev, [u.id]: res.recovery_password }));
      setMsg(t('Issued viewable recovery password for @{username}.', { username: u.username }));
      await loadDirectory();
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
    currency: 'ETB' as 'ETB' | 'USD' | 'AED',
    date: '',
    nights: '',
    description: '',
  });
  const [tripForm, setTripForm] = useState({
    name: '',
    departure_date: '',
    return_date: '',
    status: 'Ongoing' as 'Planning' | 'Ongoing' | 'Completed',
    notes: '',
  });

  useEffect(() => {
    if (admin) {
      setProfileForm({ full_name: admin.full_name, email: admin.email });
    }
  }, [admin]);

  const loadDirectory = async (uid = selectedUserId) => {
    setLoading(true);
    setError('');
    try {
      const qs = uid ? `?user_id=${uid}` : '';
      const [uRes, eRes, tRes] = await Promise.all([
        apiRequest<{ users: AdminUserSummary[] }>('/admin/users'),
        apiRequest<{ expenses: AdminExpenseRow[] }>(`/admin/expenses${qs}`),
        apiRequest<{ trips: AdminTripRow[] }>(`/admin/trips${qs}`),
      ]);
      setUsers(uRes.users);
      setExpenses(eRes.expenses);
      setTrips(tRes.trips);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load settings directory'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDirectory(selectedUserId);
  }, [selectedUserId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(profileForm),
      });
      setMsg(t('Admin profile updated.'));
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update profile'));
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwForm),
      });
      setPwForm({ current_password: '', new_password: '' });
      setMsg(t('Admin password updated.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update password'));
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await apiRequest('/admin/users', { method: 'POST', body: JSON.stringify(createForm) });
      setCreateOpen(false);
      setCreateForm({ username: '', email: '', phone_number: '', full_name: '', password: '', role: 'package_picker' });
      setMsg(t('New user created.'));
      await loadDirectory();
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
      await loadDirectory();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update user'));
    } finally {
      setSaving(false);
    }
  };

  const openRecoveryModal = async (u: AdminUserSummary) => {
    setModalError('');
    setNewUserPassword('');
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
      await loadDirectory();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to generate recovery password'));
    } finally {
      setLoadingRecovery(false);
    }
  };

  const handleResetUserPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setSaving(true);
    setModalError('');
    try {
      const res = await apiRequest<{ recovery_password?: string }>(`/admin/users/${resetUser.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newUserPassword }),
      });
      setRecoveryPassword(res.recovery_password || newUserPassword);
      setShowRecoveryPw(true);
      setNewUserPassword('');
      setMsg(t('Password reset for @{username}.', { username: resetUser.username }));
      await loadDirectory();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to reset password'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUser) return;
    setSaving(true);
    try {
      await apiRequest(`/admin/users/${deleteUser.id}`, { method: 'DELETE' });
      setMsg(t('Removed user @{username}.', { username: deleteUser.username }));
      setDeleteUser(null);
      if (selectedUserId === deleteUser.id) setSelectedUserId('');
      await loadDirectory('');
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
      await loadDirectory();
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
      await loadDirectory();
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
      await loadDirectory();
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
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove trip'));
      setDeleteTrip(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-dash-text">
            {t('Admin Settings & User Control')}
          </h1>
          <p className="mt-1 text-sm text-dash-muted">
            {t('Add, edit, or remove users and their records, and manage your independent admin profile')}
          </p>
        </div>
        <Button variant="secondary" onClick={logout}>
          {t('Sign Out Admin')}
        </Button>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
      {msg && (
        <div className="rounded-2xl border border-[#14CA74]/30 bg-[#05C168]/15 px-4 py-3 text-sm text-dash-success">
          {msg}
        </div>
      )}

      {/* User & User Information CRUD Panel right inside Admin Settings */}
      <Card className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-dash-divider pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-dash-text">
              {t('Manage Users & Their Information')}
            </h2>
            <p className="text-xs text-dash-muted">
              {t('Create Picker, Sender, Staff or Admin accounts, edit profiles/roles, and edit or remove user expenses & trips')}
            </p>
          </div>
          <Button
            onClick={() => {
              setModalError('');
              setCreateOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" /> {t('Add New User')}
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="grid w-full grid-cols-1 gap-1 rounded-xl border border-dash-border bg-dash-input p-1 text-xs font-semibold sm:w-auto sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setTab('users')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 transition ${tab === 'users' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'}`}
            >
              <Users className="h-3.5 w-3.5" /> {t('Users')} ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('expenses')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 transition ${tab === 'expenses' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'}`}
            >
              <Receipt className="h-3.5 w-3.5" /> {t('Expenses')} ({expenses.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('trips')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 transition ${tab === 'trips' ? 'bg-dash-active text-dash-text ring-1 ring-[#6C72FF]/40' : 'text-dash-muted hover:text-dash-text'}`}
            >
              <Plane className="h-3.5 w-3.5" /> {t('Trips')} ({trips.length})
            </button>
          </div>

          {tab !== 'users' && (
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="rounded-2xl border border-dash-border bg-dash-surfaceAlt px-3 py-2 text-xs font-semibold"
            >
              <option value="">{t('All Users')}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} (@{u.username})
                </option>
              ))}
            </select>
          )}
        </div>

        {loading ? (
          <LoadingState label={t('Loading user records...')} />
        ) : tab === 'users' ? (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-dash-divider text-xs font-semibold text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('User')}</th>
                  <th className="px-4 py-3">{t('Role')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3">{t('Password')}</th>
                  <th className="px-4 py-3">{t('Activity')}</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-dash-surfaceAlt">
                    <td className="px-4 py-3">
                      <div className="font-bold text-dash-text">{u.full_name}</div>
                      <div className="text-xs text-dash-muted">
                        @{u.username} · {u.email}
                        {u.phone_number ? ` · ${u.phone_number}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#3A36DB]/15 px-2.5 py-0.5 text-xs font-semibold text-dash-primaryText">
                        {ts(u.role)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${u.is_active ? 'bg-[#05C168]/15 text-dash-success' : 'bg-[#FF5A65]/15 text-dash-danger'}`}>
                        {u.is_active ? t('Active') : t('Suspended')}
                      </span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {inlinePasswords[u.id] ? (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-dash-border bg-dash-surfaceAlt px-2.5 py-1">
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
                          className="inline-flex items-center gap-1.5 rounded-xl border border-dash-border bg-dash-input px-2.5 py-1 text-xs font-semibold text-dash-primaryText hover:bg-dash-surfaceAlt"
                        >
                          <Eye className="h-3.5 w-3.5" /> {inlineBusyId === u.id ? t('Loading...') : t('Show Password')}
                        </button>
                      ) : u.id === admin?.id ? (
                        <span className="text-xs text-dash-muted">{t('Admin Protected')}</span>
                      ) : (
                        <button
                          type="button"
                          disabled={inlineBusyId === u.id}
                          onClick={() => generateInlinePassword(u)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#CB3CFF]/15 px-2.5 py-1 text-xs font-bold text-[#BE185D] hover:brightness-95"
                        >
                          <RefreshCw className="h-3 w-3" /> {inlineBusyId === u.id ? t('Issuing...') : t('Issue Recovery PW')}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-dash-muted">
                      {u.trips_count} {t('trips')} · {u.expenses_count} {t('expenses')}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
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
                      {u.id !== admin?.id && (
                        <Button size="sm" variant="ghost" onClick={() => setDeleteUser(u)}>
                          <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === 'expenses' ? (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-dash-divider text-xs font-semibold text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('Date')}</th>
                  <th className="px-4 py-3">{t('User')}</th>
                  <th className="px-4 py-3">{t('Title')}</th>
                  <th className="px-4 py-3 text-right">ETB</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {expenses.map((e) => (
                  <tr key={e.id} className="hover:bg-dash-surfaceAlt">
                    <td className="px-4 py-3 text-xs text-dash-muted">{formatDate(e.date)}</td>
                    <td className="px-4 py-3 font-medium">@{e.owner_username}</td>
                    <td className="px-4 py-3 font-semibold text-dash-text">{e.title}</td>
                    <td className="px-4 py-3 text-right font-bold">{formatMoney(e.amount_etb)}</td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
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
                            currency: e.original_currency as 'ETB' | 'USD' | 'AED',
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
              </tbody>
            </table>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-dash-divider text-xs font-semibold text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('User')}</th>
                  <th className="px-4 py-3">{t('Trip')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3 text-right">{t('Expenses')}</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {trips.map((row) => (
                  <tr key={row.trip.id} className="hover:bg-dash-surfaceAlt">
                    <td className="px-4 py-3 font-medium">@{row.owner_username}</td>
                    <td className="px-4 py-3 font-bold text-dash-text">{row.trip.name}</td>
                    <td className="px-4 py-3">{ts(row.trip.status)}</td>
                    <td className="px-4 py-3 text-right font-bold">{formatMoney(row.total_trip_expenses_etb)}</td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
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
                            status: row.trip.status as 'Planning' | 'Ongoing' | 'Completed',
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
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 flex justify-end gap-3 text-xs font-semibold text-dash-primaryText">
          <Link to="/users" className="hover:underline">{t('Full Users View →')}</Link>
        </div>
      </Card>

      {/* Admin Own Profile & Password */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2">
            <UserIcon className="h-5 w-5 text-dash-primaryText" />
            <h2 className="font-bold text-dash-text">{t('Admin Profile')}</h2>
          </div>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <input required value={profileForm.full_name} onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })} placeholder={t('Full Name')} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
            <input required type="email" value={profileForm.email} onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })} placeholder={t('Email Address')} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
            <Button type="submit" size="sm">{t('Update Profile')}</Button>
          </form>
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-dash-primaryText" />
            <h2 className="font-bold text-dash-text">{t('Change Admin Password')}</h2>
          </div>
          <form onSubmit={handleChangeAdminPassword} className="space-y-3">
            <input type="password" required placeholder={t('Current Password')} value={pwForm.current_password} onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
            <input type="password" required minLength={8} placeholder={t('New Password (min 8 chars)')} value={pwForm.new_password} onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
            <Button type="submit" size="sm">{t('Update Password')}</Button>
          </form>
        </Card>
      </div>

      {/* Modals */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('Add New User')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleCreateUser} className="space-y-3">
          <input required minLength={3} placeholder={`${t('Username')} *`} value={createForm.username} onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <input required type="email" placeholder={`${t('Email Address')} *`} value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <input type="tel" placeholder={t('Phone Number (for login & package linking)')} value={createForm.phone_number} onChange={(e) => setCreateForm({ ...createForm, phone_number: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <input required placeholder={`${t('Full Name')} *`} value={createForm.full_name} onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <select value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm">
            <option value="package_picker">{t('Package Picker')}</option>
            <option value="package_sender">{t('Package Sender')}</option>
            <option value="user">{t('Standard Business User')}</option>
            <option value="staff">{t('Staff')}</option>
            <option value="admin">{t('Administrator')}</option>
          </select>
          <input required type="password" minLength={8} placeholder={t('Password (min 8 chars) *')} value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{t('Create User')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editUser)} onClose={() => setEditUser(null)} title={`${t('Edit User')} — @${editUser?.username || ''}`} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEditUser} className="space-y-3">
          <input required minLength={3} placeholder={`${t('Username')} *`} value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <input required placeholder={`${t('Full Name')} *`} value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <input required type="email" placeholder={`${t('Email Address')} *`} value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <input type="tel" placeholder={t('Phone Number (for login & package linking)')} value={editForm.phone_number} onChange={(e) => setEditForm({ ...editForm, phone_number: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm">
            <option value="package_picker">{t('Package Picker')}</option>
            <option value="package_sender">{t('Package Sender')}</option>
            <option value="user">{t('Standard Business User')}</option>
            <option value="staff">{t('Staff')}</option>
            <option value="admin">{t('Administrator')}</option>
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={editForm.is_active} onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })} />
            <span>{t('Account Active')}</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditUser(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{t('Save Changes')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(resetUser)} onClose={() => setResetUser(null)} title={`${t('Password & Recovery')} — @${resetUser?.username || ''}`} error={modalError} onClearError={() => setModalError('')}>
        <div className="space-y-4">
          <div className="rounded-2xl border border-dash-divider bg-dash-surfaceAlt p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-dash-muted">
                {t('Recovery / Issued Password')}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={loadingRecovery || resetUser?.id === admin?.id}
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
                  <Button type="button" size="sm" variant="ghost" onClick={() => setShowRecoveryPw((v) => !v)}>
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
                {resetUser?.id === admin?.id
                  ? t('Your own admin password is protected by one-way hashing.')
                  : t('This user set a private password (one-way hashed). Click "Generate New" above or set a custom password below to issue a viewable recovery password.')}
              </p>
            )}
          </div>

          <form onSubmit={handleResetUserPw} className="space-y-3 border-t border-dash-divider pt-3">
            <label className="block text-xs font-bold uppercase tracking-wide text-dash-muted">
              {t('Or Set Custom Password')}
            </label>
            <input required type="password" minLength={8} placeholder={t('New Password (min 8 chars)')} value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setResetUser(null)}>{t('Close')}</Button>
              <Button type="submit" disabled={saving}>{t('Save Custom Password')}</Button>
            </div>
          </form>
        </div>
      </Modal>

      <Modal open={Boolean(editExp)} onClose={() => setEditExp(null)} title={t('Edit User Expense')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEditExpense} className="space-y-3">
          <input required value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <input type="number" step="0.01" required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={expForm.date} onChange={(e) => setExpForm({ ...expForm, date: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <input type="number" min="1" placeholder={t('Hotel Nights')} value={expForm.nights} onChange={(e) => setExpForm({ ...expForm, nights: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditExp(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{t('Save Expense')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editTrip)} onClose={() => setEditTrip(null)} title={t('Edit User Trip')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEditTrip} className="space-y-3">
          <input required value={tripForm.name} onChange={(e) => setTripForm({ ...tripForm, name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={tripForm.departure_date} onChange={(e) => setTripForm({ ...tripForm, departure_date: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm" />
            <select value={tripForm.status} onChange={(e) => setTripForm({ ...tripForm, status: e.target.value as 'Planning' | 'Ongoing' | 'Completed' })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2 text-sm">
              <option value="Planning">{t('Planning')}</option>
              <option value="Ongoing">{t('Ongoing')}</option>
              <option value="Completed">{t('Completed')}</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditTrip(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{t('Save Trip')}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog open={Boolean(deleteUser)} title={t('Remove User')} message={t('Permanently remove "{name}" (@{username}) and all their records?', { name: deleteUser?.full_name || '', username: deleteUser?.username || '' })} confirmLabel={t('Remove User')} onConfirm={handleDeleteUser} onCancel={() => setDeleteUser(null)} loading={saving} />
      <ConfirmDialog open={Boolean(deleteExp)} title={t('Remove Expense')} message={t('Remove expense "{title}"?', { title: deleteExp?.title || '' })} confirmLabel={t('Remove')} onConfirm={handleDeleteExpense} onCancel={() => setDeleteExp(null)} loading={saving} />
      <ConfirmDialog open={Boolean(deleteTrip)} title={t('Remove Trip')} message={t('Remove trip {code}?', { code: deleteTrip?.trip.trip_code || '' })} confirmLabel={t('Remove')} onConfirm={handleDeleteTrip} onCancel={() => setDeleteTrip(null)} loading={saving} />
    </div>
  );
};
