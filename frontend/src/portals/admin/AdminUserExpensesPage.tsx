import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Trash2 } from 'lucide-react';
import { apiRequest, resolveAssetUrl } from '../../api/client';
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorBanner,
  LoadingState,
  Modal,
} from '../../components/ui/Primitives';
import { useLanguage } from '../../context/LanguageContext';
import type { AdminExpenseRow, AdminUserSummary, Currency } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

export const AdminUserExpensesPage: React.FC = () => {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const [expenses, setExpenses] = useState<AdminExpenseRow[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [totalETB, setTotalETB] = useState('0.00');
  const [userId, setUserId] = useState(searchParams.get('user_id') || '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [editTarget, setEditTarget] = useState<AdminExpenseRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminExpenseRow | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    category_group: 'Travel',
    category: 'Hotel',
    amount: '',
    currency: 'ETB' as Currency,
    date: '',
    nights: '',
    description: '',
  });

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (userId) qs.set('user_id', userId);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const [expRes, uRes] = await Promise.all([
        apiRequest<{ expenses: AdminExpenseRow[]; total_etb: string }>(
          `/admin/expenses?${qs.toString()}`
        ),
        apiRequest<{ users: AdminUserSummary[] }>('/admin/users'),
      ]);
      setExpenses(expRes.expenses);
      setTotalETB(expRes.total_etb);
      setUsers(uRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load expenses'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [userId, from, to]);

  const openEdit = (e: AdminExpenseRow) => {
    setModalError('');
    setEditTarget(e);
    setEditForm({
      title: e.title,
      category_group: e.category_group,
      category: e.category,
      amount: e.original_amount,
      currency: e.original_currency,
      date: e.date ? e.date.slice(0, 10) : '',
      nights: e.nights ? String(e.nights) : '',
      description: e.description || '',
    });
  };

  const handleSaveEdit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    setModalError('');
    try {
      const payload: Record<string, unknown> = {
        title: editForm.title,
        category_group: editForm.category_group,
        category: editForm.category,
        amount: editForm.amount,
        currency: editForm.currency,
        date: editForm.date,
        description: editForm.description,
      };
      if (editForm.nights && Number(editForm.nights) > 0) {
        payload.nights = Number(editForm.nights);
      }
      await apiRequest(`/admin/expenses/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update expense'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/admin/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove expense'));
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
            {t("All Users' Expenses")}
          </h1>
          <p className="text-[13px] text-dash-muted">
            {t('Inspect, edit, or remove expenses across all user accounts')}
          </p>
        </div>
        <div className="rounded-full border border-[#6C72FF]/35 bg-[#3A36DB]/15 px-4 py-2 text-sm font-semibold tabular-nums text-dash-text">
          {t('Filtered Total')}: {formatMoney(totalETB)}
        </div>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <Card className="p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2 text-sm text-dash-text"
          >
            <option value="">{t('All Users')}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} (@{u.username})
              </option>
            ))}
          </select>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2 text-sm text-dash-text"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2 text-sm text-dash-text"
          />
        </div>
      </Card>

      {loading ? (
        <LoadingState label={t('Loading user expenses...')} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-5 py-3.5">{t('Date')}</th>
                  <th className="px-4 py-3.5">{t('User')}</th>
                  <th className="px-4 py-3.5">{t('Expense & Category')}</th>
                  <th className="px-4 py-3.5">{t('Original')}</th>
                  <th className="px-4 py-3.5">{t('ETB Equivalent')}</th>
                  <th className="px-4 py-3.5">{t('Receipt')}</th>
                  <th className="px-5 py-3.5 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {expenses.map((e) => (
                  <tr key={e.id} className="h-14 transition dash-row-hover">
                    <td className="whitespace-nowrap px-5 py-3 text-xs tabular-nums text-dash-muted">
                      {formatDate(e.date)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-dash-text">{e.owner_full_name || '—'}</div>
                      <div className="text-xs text-dash-muted">@{e.owner_username}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-dash-text">{e.title}</div>
                      <div className="text-xs text-dash-muted">
                        {t(e.category_group)} · {e.category}
                        {e.nights ? ` · ${e.nights} ${t('nights')}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-dash-muted">
                      {formatMoney(e.original_amount, e.original_currency)}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-dash-text">
                      {formatMoney(e.amount_etb)}
                    </td>
                    <td className="px-4 py-3">
                      {e.receipt_url ? (
                        <a
                          href={resolveAssetUrl(e.receipt_url)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs font-semibold text-dash-primaryText underline"
                        >
                          {t('View')}
                        </a>
                      ) : (
                        <span className="text-xs text-dash-muted">—</span>
                      )}
                    </td>
                    <td className="space-x-1 whitespace-nowrap px-5 py-3 text-right">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(e)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(e)}>
                        <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-dash-muted">
                      {t('No expenses matching filters.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={t('Edit User Expense')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <input
            required
            placeholder={t('Expense Title')}
            value={editForm.title}
            onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
            className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder={t('Category Group')}
              value={editForm.category_group}
              onChange={(e) => setEditForm({ ...editForm, category_group: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              required
              placeholder={t('Category')}
              value={editForm.category}
              onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              type="number"
              step="0.01"
              required
              placeholder={t('Amount')}
              value={editForm.amount}
              onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <select
              value={editForm.currency}
              onChange={(e) =>
                setEditForm({ ...editForm, currency: e.target.value as Currency })
              }
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            >
              <option value="ETB">ETB</option>
              <option value="USD">USD</option>
              <option value="AED">AED</option>
            </select>
            <input
              type="date"
              required
              value={editForm.date}
              onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              type="number"
              min="1"
              placeholder={t('Nights (optional)')}
              value={editForm.nights}
              onChange={(e) => setEditForm({ ...editForm, nights: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
          </div>
          <textarea
            rows={2}
            placeholder={t('Description')}
            value={editForm.description}
            onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
            className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t('Saving...') : t('Save Changes')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('Remove User Expense')}
        message={t('Reverse and remove "{title}" ({amount}) belonging to @{user}?', {
          title: deleteTarget?.title || '',
          amount: formatMoney(deleteTarget?.amount_etb),
          user: deleteTarget?.owner_username || '',
        })}
        confirmLabel={t('Remove Expense')}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        loading={saving}
      />
    </div>
  );
};
