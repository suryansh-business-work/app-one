import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, UNAUTHORIZED_EVENT, type DbStatus, type PublicUser } from './api.ts';

type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut'; db: DbStatus | null }
  | { status: 'signedIn'; user: PublicUser };

type AuthContextValue = {
  state: AuthState;
  refresh: () => Promise<void>;
  setUser: (user: PublicUser) => void;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const me = await api<{ user: PublicUser | null; db: DbStatus }>('/auth/me');
      setState(me.user ? { status: 'signedIn', user: me.user } : { status: 'signedOut', db: me.db });
    } catch {
      setState({ status: 'signedOut', db: null });
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onUnauthorized = () => setState({ status: 'signedOut', db: null });
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [refresh]);

  const value = useMemo<AuthContextValue>(() => ({
    state,
    refresh,
    setUser: (user) => setState({ status: 'signedIn', user }),
    signOut: async () => {
      await api('/auth/signout', { method: 'POST' }).catch(() => undefined);
      setState({ status: 'signedOut', db: null });
    },
  }), [state, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
