import { alpha, createTheme } from '@mui/material';

export type ThemeMode = 'light' | 'dark';

/**
 * Design tokens of the dashapp.cloud website (core/dashapp/website/src/styles/base/_tokens.scss), the same ones the
 * organization portals use (core/platform/ui/src/theme.ts). Light is the default; corners never exceed 4px.
 */
const tokens = {
  radius: 4,
  fontFamily: "'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  monoFontFamily: "ui-monospace, 'SFMono-Regular', 'Cascadia Mono', 'Segoe UI Mono', Menlo, Consolas, monospace",
  surfaces: {
    light: {
      default: '#f6f5f8', paper: '#ffffff', sidebar: '#ffffff', raised: '#efedf2', sunken: '#e8e6ec',
      text: '#121016', textSecondary: '#4f4a58', textMuted: '#6a6573', border: '#e1dee6', borderStrong: '#cbc7d2',
      accent: '#d10f49', accentText: '#b80c3f', onAccent: '#ffffff', violet: '#4a1fb8', button: '#121016', onButton: '#ffffff',
      buttonHover: '#2a2630', error: '#b42318', success: '#067647', warning: '#8a5a00', focus: '#4a1fb8',
    },
    dark: {
      default: '#0d0c10', paper: '#16141a', sidebar: '#16141a', raised: '#1d1b22', sunken: '#09080b',
      text: '#f3f1f6', textSecondary: '#aaa5b3', textMuted: '#8a8594', border: '#28252e', borderStrong: '#3a3642',
      accent: '#ff4d7d', accentText: '#ff7d9f', onAccent: '#16040b', violet: '#b49cff', button: '#f3f1f6', onButton: '#0d0c10',
      buttonHover: '#d9d5de', error: '#ff8a80', success: '#6ce9a6', warning: '#ffcc66', focus: '#d9ccff',
    },
  },
};

export const monoFont = tokens.monoFontFamily;
/** Brand accent (hex, so callers can append an alpha suffix). */
export const accent = { main: '#d10f49', light: '#e0447a', dark: '#b80c3f', contrastText: '#ffffff' };
export const violet = '#4a1fb8';
export const accentGradient = `linear-gradient(135deg, ${accent.main} 0%, ${accent.dark} 100%)`;

export function surfaces(mode: ThemeMode) {
  return tokens.surfaces[mode];
}

export function createPortalTheme(mode: ThemeMode) {
  const s = tokens.surfaces[mode];
  return createTheme({
    palette: {
      mode,
      primary: { main: s.accent, dark: s.accentText, light: s.accentText, contrastText: s.onAccent },
      secondary: { main: s.violet, contrastText: mode === 'light' ? '#ffffff' : '#0d0c10' },
      error: { main: s.error },
      success: { main: s.success },
      warning: { main: s.warning },
      background: { default: s.default, paper: s.paper },
      text: { primary: s.text, secondary: s.textSecondary, disabled: s.textMuted },
      divider: s.border,
      action: { hover: alpha(s.text, 0.04), selected: alpha(s.accent, mode === 'light' ? 0.08 : 0.14) },
    },
    shape: { borderRadius: tokens.radius },
    // Compact density (standards/UI_UX.md): small headings, small controls and dense tables by default.
    typography: {
      fontFamily: tokens.fontFamily,
      fontSize: 13,
      button: { textTransform: 'none', fontWeight: 600 },
      h4: { fontSize: '1.25rem', fontWeight: 700, letterSpacing: '-0.01em' },
      h5: { fontSize: '1.125rem', fontWeight: 700, letterSpacing: '-0.01em' },
      h6: { fontSize: '0.9375rem', fontWeight: 600 },
      subtitle2: { fontWeight: 600 },
      overline: { fontWeight: 600, letterSpacing: '0.08em' },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          html: { colorScheme: mode },
          body: { backgroundColor: s.default },
          '*': { scrollbarWidth: 'thin', scrollbarColor: `${s.borderStrong} transparent` },
          ':focus-visible': { outline: `2px solid ${s.focus}`, outlineOffset: 1 },
          '*::-webkit-scrollbar': { width: 10, height: 10 },
          '*::-webkit-scrollbar-track': { background: 'transparent' },
          '*::-webkit-scrollbar-thumb': { backgroundColor: s.borderStrong, borderRadius: tokens.radius, border: '2px solid transparent', backgroundClip: 'content-box' },
          '*::-webkit-scrollbar-corner': { background: 'transparent' },
        },
      },
      MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiCard: { defaultProps: { variant: 'outlined' }, styleOverrides: { root: { borderRadius: tokens.radius, borderColor: s.border, backgroundColor: s.paper } } },
      MuiCardContent: { styleOverrides: { root: { padding: 12, '&:last-child': { paddingBottom: 12 } } } },
      MuiPopover: { defaultProps: { slotProps: { paper: { variant: 'outlined' } } } },
      MuiMenu: { defaultProps: { slotProps: { paper: { variant: 'outlined' } } } },
      MuiButton: {
        defaultProps: { size: 'small', disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: tokens.radius,
            variants: [
              // Primary actions are the website's near-black button; the accent stays for links and highlights.
              { props: { variant: 'contained', color: 'primary' }, style: { backgroundColor: s.button, color: s.onButton, '&:hover': { backgroundColor: s.buttonHover } } },
              { props: { variant: 'outlined', color: 'primary' }, style: { borderColor: s.borderStrong, color: s.text, '&:hover': { borderColor: s.text, backgroundColor: alpha(s.text, 0.04) } } },
              { props: { variant: 'text', color: 'primary' }, style: { color: s.accentText } },
            ],
          },
        },
      },
      MuiIconButton: { defaultProps: { size: 'small' } },
      MuiToggleButton: { defaultProps: { size: 'small' }, styleOverrides: { root: { borderRadius: tokens.radius, textTransform: 'none', fontWeight: 600, paddingTop: 3, paddingBottom: 3 } } },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiSelect: { defaultProps: { size: 'small' } },
      MuiFormControl: { defaultProps: { size: 'small' } },
      MuiOutlinedInput: { styleOverrides: { root: { borderRadius: tokens.radius, backgroundColor: s.paper }, notchedOutline: { borderColor: s.borderStrong } } },
      MuiTable: { defaultProps: { size: 'small' } },
      MuiTableCell: {
        styleOverrides: {
          root: { borderColor: s.border, paddingTop: 6, paddingBottom: 6 },
          head: { color: s.textSecondary, fontWeight: 600, fontSize: '0.75rem', backgroundColor: s.paper, whiteSpace: 'nowrap' },
        },
      },
      MuiTabs: { styleOverrides: { root: { minHeight: 36 }, indicator: { backgroundColor: s.accent } } },
      MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 36, paddingTop: 6, paddingBottom: 6, '&.Mui-selected': { color: s.text } } } },
      MuiList: { defaultProps: { dense: true } },
      MuiMenuItem: { defaultProps: { dense: true } },
      MuiListItemButton: { defaultProps: { dense: true } },
      MuiChip: { defaultProps: { size: 'small' }, styleOverrides: { root: { borderRadius: tokens.radius, fontWeight: 500 } } },
      MuiAvatar: { styleOverrides: { rounded: { borderRadius: tokens.radius } } },
      MuiAlert: { styleOverrides: { root: { paddingTop: 0, paddingBottom: 0, alignItems: 'center', borderRadius: tokens.radius } } },
      MuiTooltip: { styleOverrides: { tooltip: { borderRadius: tokens.radius, backgroundColor: s.text, color: s.paper, fontSize: '0.75rem' } } },
      MuiLink: { styleOverrides: { root: { color: s.accentText } } },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: '1rem', fontWeight: 700, padding: '12px 16px' } } },
      MuiDialogContent: { styleOverrides: { root: { padding: '12px 16px' } } },
      MuiDialogActions: { styleOverrides: { root: { padding: '8px 16px' } } },
    },
  });
}
