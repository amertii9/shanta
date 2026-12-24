import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { Card, ErrorBanner, LoadingState } from '../components/ui/Primitives';
import { useLanguage } from '@shared/context/LanguageContext';
import type { AdminUserSummary, AuditLog } from '../types';
import { formatDate } from '../utils/format';

export const AdminAuditLogsPage: React.FC = () => {
  const { t } = useLanguage();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (userId) qs.set('user_id', userId);
    if (action) qs.set('action', action);
    Promise.all([
      apiRequest<{ audit_logs: AuditLog[] }>(`/admin/audit-logs?${qs.toString()}`),
      apiRequest<{ users: AdminUserSummary[] }>('/admin/users'),
    ])
      .then(([lRes, uRes]) => {
        setLogs(lRes.audit_logs);
        setUsers(uRes.users);
      })
      .catch((err) => setError(err instanceof Error ? err.message : t('Failed to load audit logs')))
      .finally(() => setLoading(false));
  }, [userId, action]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-dash-text">{t('System Audit Logs')}</h1>
        <p className="text-sm text-dash-muted">{t('Immutable trail of logins, financial mutations, reversals, and admin changes')}</p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 max-w-xl">
          <select value={userId} onChange={(e) => setUserId(e.target.value)} className="rounded-xl border border-dash-border px-3 py-2 text-sm">
            <option value="">{t('All Users')}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.full_name} (@{u.username})</option>
            ))}
          </select>
          <select value={action} onChange={(e) => setAction(e.target.value)} className="rounded-xl border border-dash-border px-3 py-2 text-sm">
            <option value="">{t('All Actions')}</option>
            <option value="LOGIN">LOGIN</option>
            <option value="REGISTER">REGISTER</option>
            <option value="CREATE">CREATE</option>
            <option value="UPDATE">UPDATE</option>
            <option value="DELETE">DELETE</option>
            <option value="REVERSE">REVERSE</option>
            <option value="BACKUP">BACKUP</option>
          </select>
        </div>
      </Card>

      {loading ? (
        <LoadingState label={t('Loading audit trail...')} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-dash-border bg-dash-input text-xs uppercase text-dash-muted">
                <tr>
                  <th className="px-4 py-3">{t('Timestamp')}</th>
                  <th className="px-4 py-3">{t('User')}</th>
                  <th className="px-4 py-3">{t('Action')}</th>
                  <th className="px-4 py-3">{t('Entity')}</th>
                  <th className="px-4 py-3">{t('Summary')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dash-divider">
                {logs.map((l) => (
                  <tr key={l.id} className="h-14 transition dash-row-hover">
                    <td className="px-4 py-2.5 whitespace-nowrap text-dash-muted">{formatDate(l.created_at)}</td>
                    <td className="px-4 py-2.5 font-medium">@{l.username}</td>
                    <td className="px-4 py-2.5">
                      <span className="rounded bg-dash-surfaceAlt px-2 py-0.5 text-xs font-semibold text-dash-muted">{l.action}</span>
                    </td>
                    <td className="px-4 py-2.5 text-dash-muted">{l.entity_type}</td>
                    <td className="px-4 py-2.5 text-dash-text">{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
};
