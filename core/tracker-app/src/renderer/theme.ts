import { createTheme, type Theme } from '@mui/material/styles';

// The colours of DashApp (core/platform/ui/src/theme.ts) as concrete values: this app is not part of the portals' workspace.

export type Mode = 'light' | 'dark';

export const palettes = {
  light: {
    page: '#f6f5f8', card: '#ffffff', raised: '#efedf2', text: '#121016', textSecondary: '#4f4a58', textMuted: '#6a6573', border: '#e1dee6', borderStrong: '#cbc7d2',
    accent: '#d10f49', accentText: '#b80c3f', accentSoft: 'rgb(209 15 73 / 0.08)', violet: '#4a1fb8', button: '#121016', buttonHover: '#2a2630', onButton: '#ffffff',
    error: '#b42318', success: '#067647', warning: '#8a5a00', focus: '#4a1fb8', hover: 'rgb(18 16 22 / 0.04)',
  },
  dark: {
    page: '#0d0c10', card: '#16141a', raised: '#1d1b22', text: '#f3f1f6', textSecondary: '#aaa5b3', textMuted: '#8a8594', border: '#28252e', borderStrong: '#3a3642',
    accent: '#ff4d7d', accentText: '#ff7d9f', accentSoft: 'rgb(255 77 125 / 0.14)', violet: '#b49cff', button: '#f3f1f6', buttonHover: '#d9d6de', onButton: '#0d0c10',
    error: '#ff8a80', success: '#6ce9a6', warning: '#ffcc66', focus: '#d9ccff', hover: 'rgb(255 255 255 / 0.05)',
  },
} as const satisfies Record<Mode, Record<string, string>>;

const FONT = "'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

/** Text only screen readers get. */
export const hidden = { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } as const;

/** Thin borders, 4 px corners, no shadows, near-black main buttons, and controls that are 44 px high. */
export function makeTheme(mode: Mode): Theme {
  const p = palettes[mode];
  const ring = { outline: `2px solid ${p.focus}`, outlineOffset: 2 };
  return createTheme({
    palette: {
      mode, contrastThreshold: 4.5,
      primary: { main: p.accent, dark: p.accentText, contrastText: mode === 'dark' ? '#16040b' : '#ffffff' },
      secondary: { main: p.violet, contrastText: mode === 'dark' ? p.page : '#ffffff' },
      error: { main: p.error }, success: { main: p.success }, warning: { main: p.warning },
      text: { primary: p.text, secondary: p.textSecondary, disabled: p.textMuted },
      background: { default: p.page, paper: p.card }, divider: p.border, action: { hover: p.hover, selected: p.accentSoft },
    },
    shape: { borderRadius: 4 },
    typography: {
      fontFamily: FONT,
      h1: { fontSize: '1.625rem', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.25 },
      h2: { fontSize: '1.1875rem', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.35 },
      h3: { fontSize: '1.0625rem', fontWeight: 600, lineHeight: 1.4 },
      body1: { fontSize: '1rem', lineHeight: 1.55 },
      body2: { fontSize: '0.9375rem', lineHeight: 1.5 },
      button: { textTransform: 'none', fontWeight: 600, fontSize: '0.9375rem', lineHeight: 1.5 },
      caption: { color: p.textMuted, fontSize: '0.8125rem', lineHeight: 1.5 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          html: { colorScheme: mode },
          body: { backgroundColor: p.page, overflowWrap: 'anywhere' },
          '*': { scrollbarWidth: 'thin', scrollbarColor: `${p.borderStrong} transparent` },
          ':focus-visible': ring,
          '@media (prefers-reduced-motion: reduce)': { '*, *::before, *::after': { transition: 'none !important', animation: 'none !important', scrollBehavior: 'auto !important' } },
        },
      },
      MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiButtonBase: { styleOverrides: { root: { '&:focus-visible, &.Mui-focusVisible': ring } } },
      MuiButton: {
        defaultProps: { disableElevation: true, color: 'inherit', variant: 'outlined' },
        styleOverrides: {
          root: {
            minHeight: 44, padding: '8px 18px',
            variants: [
              { props: { variant: 'contained', color: 'inherit' }, style: { backgroundColor: p.button, color: p.onButton, '&:hover': { backgroundColor: p.buttonHover } } },
              { props: { variant: 'outlined', color: 'inherit' }, style: { borderColor: p.borderStrong, color: p.text, '&:hover': { borderColor: p.text, backgroundColor: p.hover } } },
              { props: { variant: 'text', color: 'inherit' }, style: { color: p.accentText } },
              { props: { size: 'large' }, style: { minHeight: 56, padding: '12px 28px', fontSize: '1.0625rem' } },
              { props: { size: 'small' }, style: { minHeight: 36, padding: '5px 12px' } },
            ],
          },
        },
      },
      MuiIconButton: { styleOverrides: { root: { minWidth: 44, minHeight: 44 } } },
      MuiToggleButton: { styleOverrides: { root: { textTransform: 'none', minHeight: 44, padding: '6px 16px', fontSize: '0.9375rem', color: p.textSecondary, '&.Mui-selected': { color: p.text } } } },
      MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
      MuiOutlinedInput: {
        styleOverrides: {
          root: { backgroundColor: p.card, minHeight: 44, '&.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': { borderColor: p.focus } },
          notchedOutline: { borderColor: p.borderStrong },
        },
      },
      MuiFormLabel: { styleOverrides: { root: { '&.Mui-focused:not(.Mui-error)': { color: p.focus } } } },
      MuiFormHelperText: { styleOverrides: { root: { fontSize: '0.8125rem', marginLeft: 0 } } },
      MuiAlert: { styleOverrides: { root: { padding: '8px 16px', fontSize: '0.9375rem', alignItems: 'flex-start' } } },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: '1.1875rem', fontWeight: 700, padding: '24px 24px 8px' } } },
      MuiDialogActions: { styleOverrides: { root: { padding: '8px 24px 24px', flexWrap: 'wrap', gap: 8, '& > :not(style) ~ :not(style)': { marginLeft: 0 } } } },
      MuiLinearProgress: { styleOverrides: { root: { height: 10, borderRadius: 4, backgroundColor: p.raised }, bar: { borderRadius: 4 } } },
    },
  });
}

export const themes = { light: makeTheme('light'), dark: makeTheme('dark') } as const;
