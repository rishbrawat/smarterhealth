import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { apiClient, setAuthToken, setSessionCallbacks } from '../../shared/api/apiClient';
import type { AuthUser, UserRole } from '../../shared/types/healthcare';

interface AuthContextValue {
  user: AuthUser | null;
  isHydrating: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
    department?: string;
  }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    setSessionCallbacks({
      onSessionRefreshed: (auth) => {
        setUser(auth.user);
      },
      onSessionExpired: () => {
        setAuthToken(null);
        setUser((prev) => {
          if (prev) {
            toast.error('Your session expired. Please sign in again.');
          }
          return null;
        });
      },
    });

    let active = true;
    apiClient
      .refreshSession()
      .then((auth) => {
        if (active && auth) {
          setAuthToken(auth.accessToken);
          setUser(auth.user);
        }
      })
      .finally(() => {
        if (active) {
          setIsHydrating(false);
        }
      });

    return () => {
      active = false;
      setSessionCallbacks({});
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiClient.login({ email, password });
    setAuthToken(res.accessToken);
    setUser(res.user);
  }, []);

  const register = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      role: UserRole;
      department?: string;
    }) => {
      const res = await apiClient.register(payload);
      setAuthToken(res.accessToken);
      setUser(res.user);
    },
    []
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    toast.info('Signed out.');
    void apiClient.logout().catch(() => undefined);
  }, []);

  return (
    <AuthContext.Provider value={{ user, isHydrating, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
