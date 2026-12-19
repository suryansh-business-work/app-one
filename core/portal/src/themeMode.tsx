import { createContext, useContext } from 'react';
import type { ThemeMode } from './theme.ts';

/** The light or dark choice, for pages outside the signed-in layout (its top bar gets the same values as props). */
export const ThemeModeContext = createContext<{ mode: ThemeMode; toggle: () => void }>({ mode: 'light', toggle: () => undefined });

export const useThemeMode = () => useContext(ThemeModeContext);
