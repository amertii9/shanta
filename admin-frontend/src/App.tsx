import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { PortalRoutes } from '@shared/App';
import { AppLayout } from '@shared/components/layout/AppLayout';
import { LoadingState } from '@shared/components/ui/Primitives';
import { AuthProvider, useAuth } from '@shared/context/AuthContext';
import { LanguageProvider, useLanguage } from '@shared/context/LanguageContext';
import { PortalProvider } from '@shared/context/PortalContext';
import { ThemeProvider } from '@shared/context/ThemeContext';
import { AdminLoginPage } from './pages/AdminLoginPage';

const AdminRoutes: React.FC = () => {
  const { user, loading } = useAuth();
  const { t } = useLanguage();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <LoadingState label={t('Verifying administrator session...')} />
      </div>
    );
  }
  if (!user) return <AdminLoginPage />;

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
          <AuthProvider adminOnly>
            <AdminRoutes />
          </AuthProvider>
        </BrowserRouter>
      </LanguageProvider>
    </ThemeProvider>
  );
}
