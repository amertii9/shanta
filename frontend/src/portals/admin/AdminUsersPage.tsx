import React, { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Pencil, RefreshCw, Trash2, UserPlus } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { Button, Card, ConfirmDialog, ErrorBanner, LoadingState, Modal } from '../../components/ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type { AdminUserSummary } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

export const AdminUsersPage: React.FC = () => {
  const { user: admin } = useAuth();
  const { t, ts } = useLanguage();
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<AdminUserSummary | null>(null);
  const [resetUser, setResetUser] = useState<AdminUserSummary | null>(null);
  const [deleteUser, setDeleteUser] = useState<AdminUserSummary | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'service' | 'admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');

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
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to issue recovery password'));
    } finally {
      setInlineBusyId('');
    }
  };

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ users: AdminUserSummary[] }>('/admin/users');
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load users'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');
    try {
      await apiRequest('/admin/users', { method: 'POST', body: JSON.stringify(createForm) });
      setCreateOpen(false);
      setCreateForm({ username: '', email: '', phone_number: '', full_name: '', password: '', role: 'package_picker' });
      setMsg(t('User created with isolated cash wallets & FX rates.'));
      await loadUsers();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to create user'));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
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
      setMsg(t('User account updated.'));
      await loadUsers();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update user'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u: AdminUserSummary) => {
    setError('');
    try {
      await apiRequest(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to toggle user status'));
    }
  };

  const openRecoveryModal = async (u: AdminUserSummary) => {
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
      await loadUsers();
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
      setMsg(t('Password reset for @{username}.', { username: resetUser.username }));
      await loadUsers();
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
      setMsg(t('Removed user @{username} and all their workspace records.', { username: deleteUser.username }));
      setDeleteUser(null);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove user'));
      setDeleteUser(null);
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter === 'service' && u.role === 'admin') return false;
    if (roleFilter === 'admin' && u.role !== 'admin') return false;
    if (statusFilter === 'active' && !u.is_active) return false;
    if (statusFilter === 'suspended' && u.is_active) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-dash-text">
            {t('Users & Access Control')}
          </h1>
          <p className="text-sm text-dash-muted">
            {t('Create, edit, suspend, or remove user accounts and manage recovery passwords')}
          </p>
        </div>
        <Button
          onClick={() => {
            setModalError('');
            setCreateOpen(true);
          }}
        >
          <UserPlus className="h-4 w-4" /> {t('Create User')}
        </Button>
      </div>

      <Card className="flex flex-wrap items-center gap-3 p-4">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('Filter users by name, @username, or email...')}
          className="w-full min-w-0 rounded-2xl border border-dash-border bg-dash-input px-3.5 py-2 text-sm text-dash-text sm:min-w-[220px] sm:flex-1"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'all' | 'service' | 'admin')}
          className="rounded-2xl border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
        >
          <option value="all">{t('All Accounts')}</option>
          <option value="service">{t('Service Users (Picker / Sender / Staff)')}</option>
          <option value="admin">{t('Administrators')}</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
          className="rounded-2xl border border-dash-border bg-dash-input px-3 py-2 text-sm text-dash-text"
        >
          <option value="all">{t('All Statuses')}</option>
          <option value="active">{t('Active')}</option>
          <option value="suspended">{t('Suspended')}</option>
        </select>
      </Card>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
      {msg && (
        <div className="rounded-2xl border border-[#14CA74]/30 bg-[#05C168]/15 px-4 py-3 text-sm text-dash-success">
          {msg}
        </div>
      )}

      {loading ? (
        <LoadingState label={t('Loading users...')} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('User')}</th>
                  <th className="px-4 py-3">{t('Role')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3">{t('Password')}</th>
                  <th className="px-4 py-3">{t('Activity')}</th>
                  <th className="px-4 py-3">{t('Joined')}</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="h-14 transition dash-row-hover">
                    <td className="px-4 py-3">
                      <div className="font-bold text-dash-text">{u.full_name}</div>
                      <div className="text-xs text-dash-muted">
                        @{u.username} · {u.email}
                        {u.phone_number ? ` · ${u.phone_number}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-dash-surfaceAlt px-2.5 py-0.5 text-xs font-semibold text-dash-primaryText">
                        {ts(u.role)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={u.id === admin?.id}
                        onClick={() => handleToggleActive(u)}
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.is_active
                            ? 'bg-[#05C168]/15 text-dash-success hover:bg-[#05C168]/25'
                            : 'bg-[#FF5A65]/15 text-dash-danger hover:bg-[#FF5A65]/25'
                        }`}
                      >
                        {u.is_active ? t('Active') : t('Suspended')}
                      </button>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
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
                      ) : u.id === admin?.id ? (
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
                    <td className="px-4 py-3 text-xs text-dash-muted">
                      <div>{u.trips_count} {t('trips')} · {u.expenses_count} {t('expenses')} ({formatMoney(u.total_expenses_etb)})</div>
                      <div className="text-dash-muted">{u.packages_count} {t('packages')} · {u.sales_count} {t('sales')}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-dash-muted">{formatDate(u.created_at)}</td>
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
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteUser(u)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-dash-muted">
                      {t('No matching accounts found. Create a user or adjust filters.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('Create User Account')} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleCreate} className="space-y-3">
          <input required minLength={3} placeholder={`${t('Username')} *`} value={createForm.username} onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input required type="email" placeholder={`${t('Email Address')} *`} value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input type="tel" placeholder={t('Phone Number (for login & package linking)')} value={createForm.phone_number} onChange={(e) => setCreateForm({ ...createForm, phone_number: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <input required placeholder={`${t('Full Name')} *`} value={createForm.full_name} onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <select value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm">
            <option value="package_picker">{t('Package Picker (Dubai Collect / Delivery)')}</option>
            <option value="package_sender">{t('Package Sender (Track & Shipments)')}</option>
            <option value="user">{t('User (Full Business Workspace)')}</option>
            <option value="staff">{t('Staff')}</option>
            <option value="admin">{t('Administrator')}</option>
          </select>
          <input required type="password" minLength={8} placeholder={t('Initial Password (min 8 chars) *')} value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving ? t('Creating...') : t('Create User')}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editUser)} onClose={() => setEditUser(null)} title={`${t('Edit User')} — @${editUser?.username || ''}`} error={modalError} onClearError={() => setModalError('')}>
        <form onSubmit={handleEdit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Username')} *</label>
            <input required minLength={3} placeholder={t('Username')} value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Full Name')} *</label>
            <input required placeholder={t('Full Name')} value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Email Address')} *</label>
            <input required type="email" placeholder={t('Email Address')} value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Phone Number')}</label>
            <input type="tel" placeholder="+251... / +971..." value={editForm.phone_number} onChange={(e) => setEditForm({ ...editForm, phone_number: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-dash-muted">{t('Role')}</label>
            <select value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm">
              <option value="package_picker">{t('Package Picker')}</option>
              <option value="package_sender">{t('Package Sender')}</option>
              <option value="user">{t('User (Full Workspace)')}</option>
              <option value="staff">{t('Staff')}</option>
              <option value="admin">{t('Administrator')}</option>
            </select>
          </div>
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

          <form onSubmit={handleResetPw} className="space-y-3 border-t border-dash-border pt-3">
            <label className="block text-xs font-bold uppercase tracking-wide text-dash-muted">
              {t('Or Set Custom Password')}
            </label>
            <input required type="password" minLength={8} placeholder={t('New Password (min 8 chars)')} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-2xl border border-dash-border px-3.5 py-2.5 text-sm" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setResetUser(null)}>{t('Close')}</Button>
              <Button type="submit" disabled={saving}>{saving ? t('Saving...') : t('Save Custom Password')}</Button>
            </div>
          </form>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteUser)}
        title={t('Remove User Account')}
        message={t('Permanently remove "{name}" (@{username}) and all of their trips, expenses, wallets, packages, and inventory records? This cannot be undone.', {
          name: deleteUser?.full_name || '',
          username: deleteUser?.username || '',
        })}
        confirmLabel={t('Remove User')}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteUser(null)}
        loading={saving}
      />
    </div>
  );
};
