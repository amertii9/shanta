import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, clearToken, getToken, setToken } from '../api/client';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (payload: {
    username: string;
    email: string;
    phone_number?: string;
    full_name: string;
    password: string;
    role?: 'user' | 'package_picker' | 'package_sender';
  }) => Promise<void>;
  setCurrentUser: (user: User) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode; adminOnly?: boolean }> = ({
  children,
  adminOnly = false,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener('shanta:unauthorized', handleUnauthorized);
    window.addEventListener('shanta-admin:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('shanta:unauthorized', handleUnauthorized);
      window.removeEventListener('shanta-admin:unauthorized', handleUnauthorized);
    };
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiRequest<{ user: User }>('/auth/me')
      .then((res) => {
        if (adminOnly && res.user.role !== 'admin') {
          clearToken();
          setUser(null);
        } else {
          setUser(res.user);
        }
      })
      .catch(() => {
        clearToken();
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [adminOnly]);

  const login = async (username: string, password: string) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    if (adminOnly && res.user.role !== 'admin') {
      clearToken();
      throw new Error('Administrator privileges required. Please use the User Portal.');
    }
    setToken(res.token);
    setUser(res.user);
  };

  const register = async (payload: {
    username: string;
    email: string;
    phone_number?: string;
    full_name: string;
    password: string;
    role?: 'user' | 'package_picker' | 'package_sender';
  }) => {
    const res = await apiRequest<{ token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(res.token);
    setUser(res.user);
  };

  const setCurrentUser = (updated: User) => {
    setUser(updated);
  };

  const logout = () => {
    clearToken();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, setCurrentUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
