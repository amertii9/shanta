import React, { useEffect, useState } from 'react';
import { Database, Download, ShieldCheck } from 'lucide-react';
import { apiRequest, apiUrl, getToken } from '../../api/client';
import { Button, Card, ErrorBanner, LoadingState } from '../../components/ui/Primitives';
import { useLanguage } from '../../context/LanguageContext';
import type { BackupFile } from '../../types';
import { formatDate } from '../../utils/format';

export const AdminBackupsPage: React.FC = () => {
  const { t } = useLanguage();
  const [backups, setBackups] = useState<BackupFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });

  const loadBackups = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ backups: BackupFile[] }>('/admin/backups');
      setBackups(res.backups);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to load backups'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  const handleCreateBackup = async () => {
    setError('');
    setMsg('');
    try {
      await apiRequest('/admin/backups', { method: 'POST' });
      setMsg(t('Database backup snapshot created.'));
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Backup failed'));
    }
  };

  const handleDownload = async (filename: string) => {
    const token = getToken();
    const res = await fetch(apiUrl(`/admin/backups/${encodeURIComponent(filename)}`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify(pwForm) });
      setPwForm({ current_password: '', new_password: '' });
      setMsg(t('Admin password updated.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to update password'));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-dash-text">
          {t('Backups & Admin Security')}
        </h1>
        <p className="text-[13px] text-dash-muted">
          {t('Full MongoDB snapshot exports and administrator password management')}
        </p>
      </div>

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
      {msg && (
        <div className="rounded-xl border border-[#14CA74]/30 bg-[#05C168]/15 px-4 py-3 text-sm text-dash-success">
          {msg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Database className="h-5 w-5 text-dash-primaryText" />
              <h2 className="text-[17px] font-medium text-dash-text">{t('MongoDB Backups')}</h2>
            </div>
            <Button size="sm" onClick={handleCreateBackup}>
              {t('Create Snapshot')}
            </Button>
          </div>
          {loading ? (
            <LoadingState label={t('Loading snapshots...')} />
          ) : backups.length === 0 ? (
            <p className="text-sm text-dash-muted">{t('No backup snapshots yet.')}</p>
          ) : (
            <div className="space-y-2.5">
              {backups.map((b) => (
                <div
                  key={b.filename}
                  className="flex items-center justify-between gap-3 rounded-xl border border-dash-border/60 bg-dash-input px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-dash-text">{b.filename}</div>
                    <div className="text-xs tabular-nums text-dash-muted">
                      {(b.size_bytes / 1024).toFixed(1)} KB · {formatDate(b.created_at)}
                    </div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => handleDownload(b.filename)}>
                    <Download className="h-3.5 w-3.5" /> {t('Download')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-dash-accentText" />
            <h2 className="text-[17px] font-medium text-dash-text">{t('Change Admin Password')}</h2>
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              required
              placeholder={t('Current Password')}
              value={pwForm.current_password}
              onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
              className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder={t('New Password (min 8 chars)')}
              value={pwForm.new_password}
              onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
              className="w-full rounded-[8px] border border-dash-border bg-dash-input px-3.5 py-2.5 text-sm text-dash-text"
            />
            <Button type="submit" size="sm">
              {t('Update Password')}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
};
