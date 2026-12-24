import React, { createContext, useContext } from 'react';
import { useAuth } from './AuthContext';
import { useLanguage } from './LanguageContext';

export type PortalRole = 'admin' | 'workspace' | 'package_picker' | 'package_sender';

interface PortalContextValue {
  activePortal: PortalRole;
  portalLabel: string;
}

const PORTAL_LABELS: Record<PortalRole, string> = {
  admin: 'Admin Control Center',
  workspace: 'Business Workspace',
  package_picker: 'Package Picker Portal',
  package_sender: 'Package Sender Portal',
};

const PortalContext = createContext<PortalContextValue | undefined>(undefined);

function getPortalForRole(role?: string): PortalRole {
  if (role === 'admin') return 'admin';
  if (role === 'package_picker') return 'package_picker';
  if (role === 'package_sender') return 'package_sender';
  return 'workspace';
}

export const PortalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const activePortal = getPortalForRole(user?.role);

  return (
    <PortalContext.Provider
      value={{
        activePortal,
        portalLabel: t(PORTAL_LABELS[activePortal]),
      }}
    >
      {children}
    </PortalContext.Provider>
  );
};

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalProvider');
  return ctx;
}
