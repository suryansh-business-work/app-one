/**
 * Light, dark or System (the device setting, the default). The choice is the website's: `localStorage.theme` is
 * `light` or `dark` (absent for System, as core/dashapp/website/public/boot.js reads it), and the cookie
 * `dashapp_theme` on `.dashapp.cloud` carries it across the website and every portal (localStorage is per host).
 * The cookie is read first.
 */
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { palettes, themes, type Mode } from './theme.ts';

export type ColorChoice = 'system' | Mode;

export const STORAGE_KEY = 'theme';
export const COOKIE = 'dashapp_theme';
const YEAR = 60 * 60 * 24 * 365;
const DARK_QUERY = '(prefers-color-scheme: dark)';

/** `light`, `dark` or `system`; anything else is null (no choice saved). */
export function parseChoice(value: string | null | undefined): ColorChoice | null {
  return value === 'light' || value === 'dark' || value === 'system' ? value : null;
}

/** The value of `name` in a `document.cookie` string. */
export function cookieValue(cookies: string, name: string): string | null {
  for (const part of cookies.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

/** The saved choice: the shared cookie first, then this host's storage, else System. */
export function readChoice(cookies: string, stored: string | null): ColorChoice {
  return parseChoice(cookieValue(cookies, COOKIE)) ?? parseChoice(stored) ?? 'system';
}

export function resolveMode(choice: ColorChoice, prefersDark: boolean): Mode {
  if (choice === 'system') return prefersDark ? 'dark' : 'light';
  return choice;
}

/** The cookie that shares `choice`: on `.dashapp.cloud` for its hosts, else this host only. */
export function choiceCookie(choice: ColorChoice, hostname: string, secure: boolean): string {
  const shared = hostname === 'dashapp.cloud' || hostname.endsWith('.dashapp.cloud');
  return [`${COOKIE}=${choice}`, 'Path=/', `Max-Age=${YEAR}`, 'SameSite=Lax', shared ? 'Domain=.dashapp.cloud' : '', secure ? 'Secure' : '']
    .filter(Boolean)
    .join('; ');
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked
  }
}

function prefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** The choice saved in this browser. */
export function storedChoice(): ColorChoice {
  return readChoice(document.cookie, storage()?.getItem(STORAGE_KEY) ?? null);
}

/** Saves `choice` in this host's storage (the website's format) and the shared cookie. */
export function saveChoice(choice: ColorChoice): void {
  const s = storage();
  try {
    if (choice === 'system') s?.removeItem(STORAGE_KEY);
    else s?.setItem(STORAGE_KEY, choice);
  } catch {
    // storage full or blocked: the cookie still carries the choice
  }
  document.cookie = choiceCookie(choice, window.location.hostname, window.location.protocol === 'https:');
}

/** Marks the page with the mode (data-theme, color-scheme, the browser's theme colour), as the website does. */
export function applyMode(mode: Mode): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', mode);
  root.style.colorScheme = mode;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = palettes[mode].page;
  }
}

type ColorModeValue = { choice: ColorChoice; mode: Mode; setChoice: (choice: ColorChoice) => void };

const ColorModeContext = createContext<ColorModeValue>({ choice: 'light', mode: 'light', setChoice: () => {} });

export function useColorMode(): ColorModeValue {
  return useContext(ColorModeContext);
}

/** The MUI theme of the saved choice (following the device while it is System), with CssBaseline. */
export function ColorModeProvider({ children, initial }: Readonly<{ children: ReactNode; initial?: ColorChoice }>) {
  const [choice, setState] = useState<ColorChoice>(() => initial ?? storedChoice());
  const [dark, setDark] = useState(prefersDark);
  const mode = resolveMode(choice, dark);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia(DARK_QUERY);
    const onChange = (event: MediaQueryListEvent) => setDark(event.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => applyMode(mode), [mode]);

  const setChoice = useCallback((next: ColorChoice) => {
    saveChoice(next);
    setState(next);
  }, []);

  const value = useMemo(() => ({ choice, mode, setChoice }), [choice, mode, setChoice]);
  return (
    <ColorModeContext.Provider value={value}>
      <ThemeProvider theme={themes[mode]}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </ColorModeContext.Provider>
  );
}
