import { createContext, useContext, useMemo, useLayoutEffect, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { ThemeConfig } from '../lib/theme';

interface ThemeContextValue {
  theme: ThemeConfig;
  setTheme: Dispatch<SetStateAction<ThemeConfig>>;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export function ThemeProvider({ children, theme, setTheme }: ThemeContextValue & { children: ReactNode }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('theme-dark', theme.mode === 'dark');
    root.classList.toggle('theme-light', theme.mode === 'light');
    root.classList.toggle('theme-transparent', theme.overlay === 'transparent');
  }, [theme]);

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within a ThemeProvider');
  return context;
}
