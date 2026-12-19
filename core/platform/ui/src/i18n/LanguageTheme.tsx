import { __unsafe_useEmotionCache as useEmotionCache, CacheProvider } from '@emotion/react';
import { ThemeProvider, type Theme } from '@mui/material/styles';
import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { rtlCache } from './rtl.ts';
import { onLanguage, t, uiLanguage } from './texts.ts';

/** The words MUI brings itself ("Rows per page:", "Clear"), in the language of the screen. */
function muiTexts(components: Theme['components']): Theme['components'] {
  const pages = { first: t('Go to first page'), last: t('Go to last page'), next: t('Go to next page'), previous: t('Go to previous page') };
  return {
    ...components,
    MuiTablePagination: {
      ...components?.MuiTablePagination,
      defaultProps: {
        labelRowsPerPage: t('Rows per page:'),
        labelDisplayedRows: ({ from, to, count }) => t('{{from}}–{{to}} of {{count}}', { from, to, count }),
        getItemAriaLabel: (type) => pages[type],
      },
    },
    MuiAutocomplete: {
      ...components?.MuiAutocomplete,
      defaultProps: { clearText: t('Clear'), closeText: t('Close'), openText: t('Open'), noOptionsText: t('No options'), loadingText: t('Loading…') },
    },
    MuiAlert: { ...components?.MuiAlert, defaultProps: { closeText: t('Close') } },
  };
}

/** Gives MUI the language: its own words, and the writing direction. Inside `ColorModeProvider`. */
export function LanguageTheme({ children }: Readonly<{ children: ReactNode }>) {
  const language = useSyncExternalStore(onLanguage, uiLanguage);
  // Null only on a server.
  const base = useEmotionCache()!;
  const rtl = language?.rtl ?? false;
  const theme = useCallback((outer: Theme): Theme => (language ? { ...outer, direction: language.rtl ? 'rtl' : 'ltr', components: muiTexts(outer.components) } : outer), [language]);
  return (
    <CacheProvider value={rtl ? rtlCache(base) : base}>
      <ThemeProvider theme={theme}>{children}</ThemeProvider>
    </CacheProvider>
  );
}
