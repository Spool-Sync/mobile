import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import apiClient, { setUnauthorizedHandler } from '@/lib/apiClient';
import { getHost as readHost, setHost as writeHost } from '@/lib/config';
import { deleteToken, getToken, setToken } from '@/lib/secureStore';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { queryClient } from '@/lib/queryClient';
import { loadMode, saveMode, type AppMode } from '@/local/mode';
import { lastCatalogueImport, startCatalogueImport } from '@/local/catalogue';
import { getLocalDb } from '@/local/expoDb';

/**
 * Standalone mode starts with no filament types: import the OpenPrintTag
 * catalogue once, in the background, as the Connect plugin does on its first
 * start. A failed or interrupted import is tried again at the next launch.
 */
async function ensureCatalogue(): Promise<void> {
  try {
    const db = await getLocalDb();
    if (!(await lastCatalogueImport(db))) startCatalogueImport(db);
  } catch (e) {
    console.warn('[standalone] catalogue import not started', e);
  }
}
import type { LoginResponse, User } from '@/types';

/** Who "signs in" in standalone mode: the phone itself, allowed everything. */
export const STANDALONE_USER: User = {
  userId: 'standalone',
  username: 'This phone',
  email: '',
  isSuperAdmin: true,
};

interface AuthContextValue {
  user: User | null;
  token: string | null;
  /** Configured API host origin ("" if onboarding not yet done). */
  host: string;
  /** True while bootstrapping or performing an auth request. */
  isLoading: boolean;
  /** 'standalone': the inventory lives on this phone and no server is used. */
  mode: AppMode;
  /** Work without a server, on the inventory kept on this phone. */
  enterStandalone: () => Promise<void>;
  /** Back to server mode (onboarding/login follow); the phone's inventory is kept. */
  leaveStandalone: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  /** Complete an SSO/OIDC sign-in given a server-issued app token. */
  signInWithToken: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
  setHost: (host: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(null);
  const [host, setHostState] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [mode, setModeState] = useState<AppMode>('server');

  const signOut = useCallback(async () => {
    // Best-effort server-side logout; ignore failures (token may already be gone).
    try {
      await apiClient.post('/users/me/logout');
    } catch {
      // no-op
    }
    await deleteToken();
    setTokenState(null);
    setUser(null);
  }, []);

  // Keep a real-time socket connected whenever we have an authenticated session,
  // so spool/printer/storage changes from other clients refresh our caches live.
  useEffect(() => {
    if (mode === 'server' && host && token) {
      connectSocket(host, token);
      return () => disconnectSocket();
    }
    disconnectSocket();
    return undefined;
  }, [host, token, mode]);

  // Register a 401 handler so apiClient can force logout on expiry.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setTokenState(null);
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Bootstrap: load host + token, then fetch the current user.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [storedHost, storedToken, storedMode] = await Promise.all([readHost(), getToken(), loadMode()]);
        if (!active) return;
        setHostState(storedHost);
        setTokenState(storedToken);
        setModeState(storedMode);
        if (storedMode === 'standalone') {
          setUser(STANDALONE_USER);
          void ensureCatalogue();
          return;
        }

        if (storedHost && storedToken) {
          try {
            const { data } = await apiClient.get<User>('/users/me');
            if (active) setUser(data);
          } catch {
            // Token invalid/expired or host unreachable — clear it.
            await deleteToken();
            if (active) setTokenState(null);
          }
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setIsLoading(true);
    try {
      const { data } = await apiClient.post<LoginResponse>('/users/login', {
        email,
        password,
      });
      await setToken(data.token);
      setTokenState(data.token);
      setUser(data.user);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const signInWithToken = useCallback(async (newToken: string) => {
    setIsLoading(true);
    try {
      await setToken(newToken);
      setTokenState(newToken);
      const { data } = await apiClient.get<User>('/users/me');
      setUser(data);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const setHost = useCallback(async (next: string) => {
    await writeHost(next);
    const normalized = await readHost();
    setHostState(normalized);
  }, []);

  const enterStandalone = useCallback(async () => {
    await saveMode('standalone');
    // Nothing cached from a server may show up as the phone's inventory.
    queryClient.clear();
    setModeState('standalone');
    setUser(STANDALONE_USER);
    void ensureCatalogue();
  }, []);

  const leaveStandalone = useCallback(async () => {
    await saveMode('server');
    queryClient.clear();
    setModeState('server');
    setUser(null);
    // A token kept from before standalone mode may still be good.
    const storedToken = await getToken();
    setTokenState(storedToken);
    if (storedToken) {
      try {
        const { data } = await apiClient.get<User>('/users/me');
        setUser(data);
      } catch {
        await deleteToken();
        setTokenState(null);
      }
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user, token, host, isLoading, mode, enterStandalone, leaveStandalone,
      signIn, signInWithToken, signOut, setHost,
    }),
    [user, token, host, isLoading, mode, enterStandalone, leaveStandalone, signIn, signInWithToken, signOut, setHost],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
