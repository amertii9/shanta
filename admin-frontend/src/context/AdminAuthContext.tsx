import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, clearAdminToken, getAdminToken, setAdminToken } from '../api/client';
import type { User } from '../types';

interface AdminAuthContextValue {
  admin: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
}

const AdminAuthContext = createContext<AdminAuthContextValue | undefined>(undefined);

export const AdminAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const handleUnauth = () => setAdmin(null);
    window.addEventListener('shanta-admin:unauthorized', handleUnauth);
    return () => window.removeEventListener('shanta-admin:unauthorized', handleUnauth);
  }, []);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiRequest<{ user: User }>('/auth/me')
      .then((res) => {
        if (res.user.role !== 'admin') {
          clearAdminToken();
          setAdmin(null);
        } else {
          setAdmin(res.user);
        }
      })
      .catch(() => {
        clearAdminToken();
        setAdmin(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (username: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (res.user.role !== 'admin') {
      clearAdminToken();
      throw new Error('Administrator privileges required. Please use the User Portal.');
    }
    setAdminToken(res.token);
    setAdmin(res.user);
  };

  const logout = () => {
    clearAdminToken();
    setAdmin(null);
  };

  return (
    <AdminAuthContext.Provider value={{ admin, loading, login, logout }}>
      {children}
    </AdminAuthContext.Provider>
  );
};

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return ctx;
}
