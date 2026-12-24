import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { PortalProvider, usePortal } from './context/PortalContext';
import { ThemeProvider } from './context/ThemeContext';
import { AppLayout } from './components/layout/AppLayout';
import { LoadingState } from './components/ui/Primitives';
import { LoginPage } from './pages/LoginPage';
import { TripsPage } from './pages/TripsPage';
import { FinancesPage } from './pages/FinancesPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { PackagesPage } from './pages/PackagesPage';
import { CustomersPage } from './pages/CustomersPage';
import { InventoryPage } from './pages/InventoryPage';
import { SalesPage } from './pages/SalesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SearchPage } from './pages/SearchPage';
import { NotesPage } from './pages/NotesPage';
import { AdminHome } from './portals/admin/AdminHome';
import { AdminUsersPage } from './portals/admin/AdminUsersPage';
import { AdminUserExpensesPage } from './portals/admin/AdminUserExpensesPage';
import { AdminUserTripsPage } from './portals/admin/AdminUserTripsPage';
import { AdminAuditLogsPage } from './portals/admin/AdminAuditLogsPage';
import { AdminBackupsPage } from './portals/admin/AdminBackupsPage';
import { WorkspaceHome } from './portals/admin/WorkspaceHome';
import { PickerHome } from './portals/picker/PickerHome';
import { PickerDashboardPage } from './portals/picker/PickerDashboardPage';
import { SenderHome } from './portals/sender/SenderHome';
import { SenderPackagesPage } from './portals/sender/SenderPackagesPage';
import { SenderPaymentsPage } from './portals/sender/SenderPaymentsPage';
import { SenderSupportPage } from './portals/sender/SenderSupportPage';

export const PortalRoutes: React.FC = () => {
  const { activePortal } = usePortal();

  const homeElement =
    activePortal === 'package_picker' ? (
      <PickerHome />
    ) : activePortal === 'package_sender' ? (
      <SenderHome />
    ) : activePortal === 'workspace' ? (
      <WorkspaceHome />
    ) : (
      <AdminHome />
    );

  return (
    <Routes>
      <Route path="/" element={homeElement} />
      <Route
        path="/packages"
        element={activePortal === 'package_sender' ? <SenderPackagesPage /> : <PackagesPage />}
      />
      <Route path="/customers" element={<CustomersPage />} />
      <Route path="/notes" element={<NotesPage />} />
      <Route path="/inventory" element={<InventoryPage />} />
      <Route path="/sales" element={<SalesPage />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/payments" element={<SenderPaymentsPage />} />
      <Route path="/support" element={<SenderSupportPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      {activePortal !== 'package_sender' && (
        <>
          <Route path="/dashboard" element={<PickerDashboardPage />} />
          <Route path="/trips" element={<TripsPage />} />
          <Route path="/finances" element={<FinancesPage />} />
          <Route path="/expenses" element={<ExpensesPage />} />
          <Route path="/reports" element={<ReportsPage />} />
        </>
      )}
      {activePortal === 'admin' && (
        <>
          <Route path="/users" element={<AdminUsersPage />} />
          <Route path="/user-expenses" element={<AdminUserExpensesPage />} />
          <Route path="/user-trips" element={<AdminUserTripsPage />} />
          <Route path="/audit-logs" element={<AdminAuditLogsPage />} />
          <Route path="/backups" element={<AdminBackupsPage />} />
        </>
      )}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

const ProtectedRoutes: React.FC = () => {
  const { user, loading } = useAuth();
  const { t } = useLanguage();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label={t('Restoring session...')} />
      </div>
    );
  }
  if (!user) return <LoginPage />;

  return (
    <PortalProvider>
      <AppLayout>
        <PortalRoutes />
      </AppLayout>
    </PortalProvider>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <BrowserRouter>
          <AuthProvider>
            <ProtectedRoutes />
          </AuthProvider>
        </BrowserRouter>
      </LanguageProvider>
    </ThemeProvider>
  );
}
