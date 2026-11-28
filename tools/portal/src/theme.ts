import { alpha, createTheme } from '@mui/material';

export type ThemeMode = 'light' | 'dark';

/** Design tokens. Both themes share radius, typography and accent; they override surfaces and text.
 *  Corner radius never exceeds 4px (standards/UI_UX.md). */
const tokens = {
  radius: 4,
  fontFamily: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
  monoFontFamily: '"Cascadia Code", "Consolas", ui-monospace, monospace',
  accent: { main: '#E8875A', light: '#F6B08A', dark: '#B4532A', contrastText: '#1A0E08' },
  surfaces: {
    dark: { default: '#0B0B0D', paper: '#151517', sidebar: '#111113', raised: '#1D1D20', text: '#F2F2F3', textSecondary: '#A1A1AA', border: 'rgba(255,255,255,0.08)', scrollbar: 'rgba(255,255,255,0.18)', scrollbarHover: 'rgba(255,255,255,0.30)' },
    light: { default: '#F5F3F1', paper: '#FFFFFF', sidebar: '#FBFAF9', raised: '#F7F4F1', text: '#16161A', textSecondary: '#5F5F68', border: 'rgba(22,22,26,0.10)', scrollbar: 'rgba(22,22,26,0.22)', scrollbarHover: 'rgba(22,22,26,0.36)' },
  },
};

export const monoFont = tokens.monoFontFamily;
export const accent = tokens.accent;
export const accentGradient = `linear-gradient(135deg, ${tokens.accent.light} 0%, ${tokens.accent.main} 50%, ${tokens.accent.dark} 100%)`;

export function surfaces(mode: ThemeMode) {
  return tokens.surfaces[mode];
}

export function createPortalTheme(mode: ThemeMode) {
  const s = tokens.surfaces[mode];
  return createTheme({
    palette: {
      mode,
      primary: tokens.accent,
      background: { default: s.default, paper: s.paper },
      text: { primary: s.text, secondary: s.textSecondary },
      divider: s.border,
    },
    shape: { borderRadius: tokens.radius },
    // Compact density for portals (standards/UI_UX.md): smaller headings, small controls by default.
    typography: {
      fontFamily: tokens.fontFamily,
      fontSize: 13.5,
      button: { textTransform: 'none', fontWeight: 600 },
      h4: { fontSize: '1.4rem', fontWeight: 600, letterSpacing: '-0.01em' },
      h5: { fontSize: '1.2rem', fontWeight: 600 },
      h6: { fontSize: '1rem', fontWeight: 600 },
    },
    components: {
      MuiIconButton: { defaultProps: { size: 'small' } },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiSelect: { defaultProps: { size: 'small' } },
      MuiTable: { defaultProps: { size: 'small' } },
      MuiCardContent: { styleOverrides: { root: { padding: 16, '&:last-child': { paddingBottom: 16 } } } },
      MuiTabs: { styleOverrides: { root: { minHeight: 36 } } },
      MuiAlert: { styleOverrides: { root: { paddingTop: 2, paddingBottom: 2 } } },
      MuiMenuItem: { defaultProps: { dense: true } },
      // Scrollbars and native controls follow the theme (standards/THEME.md). `scrollbar-color` covers Chrome, Edge
      // and Firefox; the ::-webkit-scrollbar rules are the Safari fallback.
      MuiCssBaseline: {
        styleOverrides: {
          html: { colorScheme: mode },
          body: { backgroundColor: s.default },
          '*': { scrollbarWidth: 'thin', scrollbarColor: `${s.scrollbar} transparent` },
          '*::-webkit-scrollbar': { width: 10, height: 10 },
          '*::-webkit-scrollbar-track': { background: 'transparent' },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: s.scrollbar,
            borderRadius: tokens.radius,
            border: '2px solid transparent',
            backgroundClip: 'content-box',
          },
          '*::-webkit-scrollbar-thumb:hover': { backgroundColor: s.scrollbarHover },
          '*::-webkit-scrollbar-corner': { background: 'transparent' },
        },
      },
      MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiCard: {
        defaultProps: { variant: 'outlined' },
        styleOverrides: { root: { borderRadius: tokens.radius, borderColor: s.border, backgroundColor: s.paper } },
      },
      MuiButton: {
        defaultProps: { size: 'small', disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: tokens.radius,
            variants: [
              {
                props: { variant: 'contained', color: 'primary' },
                style: {
                  background: accentGradient,
                  color: tokens.accent.contrastText,
                  boxShadow: `0 4px 14px ${alpha(tokens.accent.main, 0.22)}`,
                  '&:hover': { background: accentGradient, filter: 'brightness(1.08)' },
                },
              },
              {
                props: { variant: 'outlined' },
                style: { borderColor: s.border, color: s.text, backgroundColor: s.raised, '&:hover': { borderColor: tokens.accent.main } },
              },
            ],
          },
        },
      },
      MuiOutlinedInput: { styleOverrides: { root: { borderRadius: tokens.radius, backgroundColor: s.raised } } },
      MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 36, paddingTop: 6, paddingBottom: 6 } } },
      MuiTableCell: { styleOverrides: { root: { borderColor: s.border } } },
      MuiChip: { styleOverrides: { root: { fontWeight: 600, borderRadius: tokens.radius } } },
      MuiAvatar: { styleOverrides: { rounded: { borderRadius: tokens.radius } } },
      MuiToggleButton: { styleOverrides: { root: { borderRadius: tokens.radius, textTransform: 'none', fontWeight: 600 } } },
      MuiTooltip: { styleOverrides: { tooltip: { borderRadius: tokens.radius } } },
    },
  });
}
