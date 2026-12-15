'use client';

import * as React from 'react';

const LIGHT_THEME_COLOR = '#e2eaf2'; // hsl(210 28% 92%)
const DARK_THEME_COLOR = '#0d0f14'; // hsl(222 20% 7%)
const STORAGE_KEY = 'theme';

type ThemeContextValue = {
  theme: string;
  setTheme: (theme: string) => void;
  resolvedTheme: string | undefined;
  systemTheme: string | undefined;
};

const ThemeReactContext = React.createContext<ThemeContextValue | null>(null);

function getSystemTheme(): string {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyResolvedTheme(resolved: string) {
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
}

function syncThemeMeta(resolved: string | undefined) {
  if (!resolved) return;
  const meta = document.getElementById('theme-color-meta') || document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
}

/**
 * Theme provider without next-themes.
 *
 * next-themes' bundled blocking script references an esbuild `__name`
 * helper the minifier strips, so it throws `ReferenceError: __name is not
 * defined` on every page load. The pre-paint class is already set by
 * ThemeScript in the root layout head; this provider only owns state,
 * storage, and live system-theme changes afterwards. API-compatible
 * with the previous next-themes-backed `useTheme`.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = React.useState<string>('system');
  const [systemTheme, setSystemTheme] = React.useState<string | undefined>(undefined);

  React.useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') setThemeState(stored);
    } catch { /* private mode: stay on system */ }
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemTheme(query.matches ? 'dark' : 'light');
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme = theme === 'system' ? systemTheme : theme;

  React.useEffect(() => {
    if (theme === 'system' && systemTheme) applyResolvedTheme(systemTheme);
    syncThemeMeta(resolvedTheme);
  }, [theme, systemTheme, resolvedTheme]);

  const setTheme = React.useCallback((next: string) => {
    setThemeState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
    const resolved = next === 'system' ? getSystemTheme() : next;
    // Swap without animating every color on the page (parity with the old
    // disableTransitionOnChange behavior). View-transition callers paint
    // their own transition around this.
    const style = document.createElement('style');
    style.textContent = '*{transition:none!important}';
    document.head.appendChild(style);
    applyResolvedTheme(resolved);
    syncThemeMeta(resolved);
    requestAnimationFrame(() => requestAnimationFrame(() => style.remove()));
  }, []);

  const value = React.useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, resolvedTheme, systemTheme }),
    [theme, setTheme, resolvedTheme, systemTheme],
  );

  return <ThemeReactContext.Provider value={value}>{children}</ThemeReactContext.Provider>;
}

export function useTheme() {
  const { theme, setTheme, resolvedTheme, systemTheme } = React.useContext(ThemeReactContext) ?? {
    theme: 'system',
    setTheme: () => {},
    resolvedTheme: undefined,
    systemTheme: undefined,
  };

  const toggleTheme = async () => {
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    // Touch devices get an instant swap: the view-transition wipe
    // paints in visible stages on mobile GPUs and feels broken.
    const isTouch = window.matchMedia('(hover: none), (pointer: coarse)').matches;
    if (!document.startViewTransition || isTouch || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTheme(nextTheme);
      return;
    }

    document.documentElement.style.viewTransitionName = 'theme-transition';
    const transition = document.startViewTransition(() => {
      setTheme(nextTheme);
    });

    await transition.finished;
    document.documentElement.style.viewTransitionName = '';
  };

  return { theme, resolvedTheme, systemTheme, setTheme, toggleTheme };
}