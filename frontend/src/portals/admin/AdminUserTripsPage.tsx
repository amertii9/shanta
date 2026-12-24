import React, { useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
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
import { useLanguage } from '../../context/LanguageContext';
import type { AdminTripRow, AdminUserSummary, TripStatus } from '../../types';
import { formatDate, formatMoney } from '../../utils/format';

export const AdminUserTripsPage: React.FC = () => {
  const { t } = useLanguage();
  const [trips, setTrips] = useState<AdminTripRow[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [userId, setUserId] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [saving, setSaving] = useState(false);

  const [editTarget, setEditTarget] = useState<AdminTripRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminTripRow | null>(null);
  const [editForm, setEditForm] = useState({
    trip_code: '',
    name: '',
    departure_date: '',
    return_date: '',
    status: 'Planning' as TripStatus,
    notes: '',
  });

  const loadTrips = async () => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (userId) qs.set('user_id', userId);
    if (status) qs.set('status', status);
    try {
      const [tRes, uRes] = await Promise.all([
        apiRequest<{ trips: AdminTripRow[] }>(`/admin/trips?${qs.toString()}`),
        apiRequest<{ users: AdminUserSummary[] }>('/admin/users'),
      ]);
      setTrips(tRes.trips);
      setUsers(uRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load trips'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrips();
  }, [userId, status]);

  const openEdit = (row: AdminTripRow) => {
    setModalError('');
    setEditTarget(row);
    setEditForm({
      trip_code: row.trip.trip_code,
      name: row.trip.name,
      departure_date: row.trip.departure_date ? row.trip.departure_date.slice(0, 10) : '',
      return_date: row.trip.return_date ? row.trip.return_date.slice(0, 10) : '',
      status: row.trip.status,
      notes: row.trip.notes || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSaving(true);
    setModalError('');
    try {
      await apiRequest(`/admin/trips/${editTarget.trip.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setEditTarget(null);
      await loadTrips();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : t('Failed to update trip'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/admin/trips/${deleteTarget.trip.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadTrips();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to remove trip'));
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
          {t("All Users' Trips")}
        </h1>
        <p className="text-[13px] text-dash-muted">
          {t('Monitor, edit, or remove trips across all user accounts')}
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <Card className="p-4 sm:p-5">
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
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
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2 text-sm text-dash-text"
          >
            <option value="">{t('All Statuses')}</option>
            <option value="Planning">{t('Planning')}</option>
            <option value="Ongoing">{t('Ongoing')}</option>
            <option value="Completed">{t('Completed')}</option>
          </select>
        </div>
      </Card>

      {loading ? (
        <LoadingState label={t('Loading trips...')} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-dash-divider text-[11px] font-semibold uppercase tracking-wider text-dash-muted">
                <tr>
                  <th className="px-5 py-3.5">{t('Trip')}</th>
                  <th className="px-4 py-3.5">{t('Owner')}</th>
                  <th className="px-4 py-3.5">{t('Status')}</th>
                  <th className="px-4 py-3.5">{t('Expenses')}</th>
                  <th className="px-4 py-3.5">{t('Packages')}</th>
                  <th className="px-4 py-3.5">{t('Net Profit')}</th>
                  <th className="px-5 py-3.5 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {trips.map((row) => (
                  <tr key={row.trip.id} className="h-14 transition dash-row-hover">
                    <td className="px-5 py-3">
                      <div className="font-mono text-xs font-semibold text-dash-primaryText">
                        {row.trip.trip_code}
                      </div>
                      <div className="font-medium text-dash-text">{row.trip.name}</div>
                      <div className="text-xs tabular-nums text-dash-muted">
                        {formatDate(row.trip.departure_date)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-dash-text">{row.owner_full_name || '—'}</div>
                      <div className="text-xs text-dash-muted">@{row.owner_username}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={row.trip.status} />
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-dash-danger">
                      {formatMoney(row.total_trip_expenses_etb)}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-dash-muted">
                      {row.packages_collected} / {row.packages_delivered} {t('deliv.')}
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-dash-success">
                      {formatMoney(row.net_trip_profit_etb)}
                    </td>
                    <td className="space-x-1 whitespace-nowrap px-5 py-3 text-right">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(row)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(row)}>
                        <Trash2 className="h-3.5 w-3.5 text-dash-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {trips.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center text-dash-muted">
                      {t('No trips found.')}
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
        title={t('Edit User Trip')}
        error={modalError}
        onClearError={() => setModalError('')}
      >
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder={t('Trip Name')}
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              required
              placeholder={t('Trip Code')}
              value={editForm.trip_code}
              onChange={(e) => setEditForm({ ...editForm, trip_code: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              type="date"
              required
              value={editForm.departure_date}
              onChange={(e) => setEditForm({ ...editForm, departure_date: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              type="date"
              value={editForm.return_date}
              onChange={(e) => setEditForm({ ...editForm, return_date: e.target.value })}
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <select
              value={editForm.status}
              onChange={(e) =>
                setEditForm({ ...editForm, status: e.target.value as TripStatus })
              }
              className="rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text sm:col-span-2"
            >
              <option value="Planning">{t('Planning')}</option>
              <option value="Ongoing">{t('Ongoing')}</option>
              <option value="Completed">{t('Completed')}</option>
            </select>
          </div>
          <textarea
            rows={2}
            placeholder={t('Notes')}
            value={editForm.notes}
            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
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
        title={t('Remove User Trip')}
        message={t('Permanently delete trip "{code} — {name}" belonging to @{user} and all linked records? This cannot be undone.', {
          code: deleteTarget?.trip.trip_code || '',
          name: deleteTarget?.trip.name || '',
          user: deleteTarget?.owner_username || '',
        })}
        confirmLabel={t('Delete Trip')}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        loading={saving}
      />
    </div>
  );
};
