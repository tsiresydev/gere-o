import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';

export type ThemeMode = 'standard' | 'clair';

export type Palette = {
  background: string;
  surface: string;
  surfaceAlt: string;
  hero: string;
  heroSoft: string;
  heroText: string;
  primary: string;
  primaryStrong: string;
  primarySoft: string;
  border: string;
  text: string;
  onPrimary: string;
};

const THEME_KEY = 'gereo_theme';

export const palettes: Record<ThemeMode, Palette> = {
  standard: {
    background: '#f7f8fc',
    surface: '#ffffff',
    surfaceAlt: '#fafbfe',
    hero: '#6f43cc',
    heroSoft: '#d8c9fa',
    heroText: '#ffffff',
    primary: '#7040d8',
    primaryStrong: '#7545d8',
    primarySoft: '#eee9fa',
    border: '#e8eaf1',
    text: '#20253a',
    onPrimary: '#ffffff',
  },
  clair: {
    background: '#ffffff',
    surface: '#ffffff',
    surfaceAlt: '#fbfaff',
    hero: '#7a55d0',
    heroSoft: '#f2ecff',
    heroText: '#ffffff',
    primary: '#7a55d0',
    primaryStrong: '#8260d4',
    primarySoft: '#f1ecfc',
    border: '#e9e7f2',
    text: '#20253a',
    onPrimary: '#ffffff',
  },
};

type ThemeContextValue = {
  mode: ThemeMode;
  palette: Palette;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('standard');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await SecureStore.getItemAsync(THEME_KEY);
        if (active && (saved === 'clair' || saved === 'standard')) setModeState(saved);
      } catch {
        // Le thème par défaut reste actif si le stockage sécurisé est indisponible.
      }
    })();
    return () => { active = false; };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void SecureStore.setItemAsync(THEME_KEY, next).catch(() => undefined);
  }, []);

  const toggle = useCallback(() => setMode(mode === 'clair' ? 'standard' : 'clair'), [mode, setMode]);

  const value = useMemo(() => ({ mode, palette: palettes[mode], setMode, toggle }), [mode, setMode, toggle]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme doit être utilisé dans ThemeProvider.');
  return value;
}
