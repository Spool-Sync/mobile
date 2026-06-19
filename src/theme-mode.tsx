import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';

import { getThemeMode, setThemeMode as persistThemeMode, type ThemeMode } from '@/lib/config';

interface ThemeModeContextValue {
  /** The user's preference: 'system' | 'light' | 'dark'. */
  mode: ThemeMode;
  /** The actual scheme to render after resolving 'system' against the OS. */
  resolvedScheme: 'light' | 'dark';
  /** Update + persist the preference. */
  setMode: (mode: ThemeMode) => void;
}

const ThemeModeContext = createContext<ThemeModeContextValue | undefined>(undefined);

/**
 * Holds the user's theme preference (persisted) and resolves it against the OS
 * color scheme. Wrap the app so both the Paper theme and the settings toggle
 * read from one source.
 */
export function ThemeModeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');

  // Load the saved preference once on mount.
  useEffect(() => {
    let active = true;
    getThemeMode().then((m) => {
      if (active) setModeState(m);
    });
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void persistThemeMode(next);
  }, []);

  const resolvedScheme: 'light' | 'dark' =
    mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

  const value = useMemo(
    () => ({ mode, resolvedScheme, setMode }),
    [mode, resolvedScheme, setMode],
  );

  return <ThemeModeContext.Provider value={value}>{children}</ThemeModeContext.Provider>;
}

export function useThemeMode(): ThemeModeContextValue {
  const ctx = useContext(ThemeModeContext);
  if (!ctx) throw new Error('useThemeMode must be used within a ThemeModeProvider');
  return ctx;
}
