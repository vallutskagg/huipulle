import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

type ThemeMode = 'light' | 'dark' | 'system';
type ResolvedScheme = 'light' | 'dark';

type ThemeContextValue = {
  isReady: boolean;
  mode: ThemeMode;
  resolved: ResolvedScheme;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);
const THEME_MODE_STORAGE_KEY = 'goaltracker:theme-mode';

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function AppThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = (useRNColorScheme() ?? 'light') as ResolvedScheme;
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadThemeMode = async () => {
      try {
        const stored = await AsyncStorage.getItem(THEME_MODE_STORAGE_KEY);
        if (isMounted && isThemeMode(stored)) {
          setModeState(stored);
        }
      } catch (error) {
        console.warn('Failed to load theme mode from storage.', error);
      } finally {
        if (isMounted) setIsReady(true);
      }
    };

    void loadThemeMode();

    return () => {
      isMounted = false;
    };
  }, []);

  const setMode = useCallback((nextMode: ThemeMode) => {
    setModeState(nextMode);
    void AsyncStorage.setItem(THEME_MODE_STORAGE_KEY, nextMode).catch((error) => {
      console.warn('Failed to persist theme mode.', error);
    });
  }, []);

  const resolved: ResolvedScheme = mode === 'system' ? systemScheme : mode;
  
  const toggle = useCallback(() => {
    const nextMode: ThemeMode = resolved === 'dark' ? 'light' : 'dark';
    setModeState(nextMode);
    void AsyncStorage.setItem(THEME_MODE_STORAGE_KEY, nextMode).catch((error) => {
      console.warn('Failed to persist theme mode.', error);
    });
  }, [resolved]);

  const value = useMemo(
    () => ({
      isReady,
      mode,
      resolved,
      setMode,
      toggle,
    }),
    [isReady, mode, resolved, setMode, toggle]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const context = useContext(ThemeContext);
  const systemScheme = (useRNColorScheme() ?? 'light') as ResolvedScheme;

  if (!context) {
    return {
      isReady: true,
      mode: 'system' as ThemeMode,
      resolved: systemScheme,
      setMode: () => {},
      toggle: () => {},
    };
  }

  return context;
}
