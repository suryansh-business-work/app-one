import { alpha, createTheme } from '@mui/material';
import type {} from '@mui/x-date-pickers/themeAugmentation';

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

const WIDE = '@media (min-width: 900px)';
const TOUCH = '@media (pointer: coarse)';
const touchHeight = { [TOUCH]: { minHeight: 44 } };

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
    // Comfortable density: 15-16 px text, controls of 44-48 px, rows of 52 px and room inside cards. `size="small"`
    // is for secondary actions inside a row or a card; on touch screens those grow to 44 px too.
    typography: {
      fontFamily: tokens.fontFamily,
      fontSize: 14,
      button: { textTransform: 'none', fontWeight: 600, fontSize: '0.9375rem', lineHeight: 1.5 },
      body1: { fontSize: '1rem', lineHeight: 1.6 },
      body2: { fontSize: '0.9375rem', lineHeight: 1.55 },
      caption: { fontSize: '0.8125rem', lineHeight: 1.5 },
      h4: { fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.25, letterSpacing: '-0.015em', '@media (min-width: 900px)': { fontSize: '1.75rem' } },
      h5: { fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.3, letterSpacing: '-0.01em' },
      h6: { fontSize: '1.125rem', fontWeight: 600, lineHeight: 1.4 },
      subtitle1: { fontSize: '1rem', fontWeight: 600, lineHeight: 1.5 },
      subtitle2: { fontSize: '0.9375rem', fontWeight: 600, lineHeight: 1.5 },
      overline: { fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.08em' },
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
      // Gaps instead of margins, so wrapped rows stay aligned at the left.
      MuiStack: { defaultProps: { useFlexGap: true } },
      MuiTypography: { styleOverrides: { root: { variants: [{ props: { color: 'text.secondary' }, style: { color: s.textSecondary } }] } } },
      MuiCardContent: {
        styleOverrides: {
          root: {
            '& h3 + .MuiTypography-root': { marginTop: 4 },
            padding: 18, '&:last-child': { paddingBottom: 18 },
            [WIDE]: { padding: 28, '&:last-child': { paddingBottom: 28 } },
          },
        },
      },
      MuiPopover: { defaultProps: { slotProps: { paper: { variant: 'outlined' } } } },
      MuiMenu: { defaultProps: { slotProps: { paper: { variant: 'outlined' } } } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: tokens.radius,
            variants: [
              { props: { size: 'medium' }, style: { minHeight: 44, paddingLeft: 18, paddingRight: 18 } },
              { props: { size: 'small' }, style: { minHeight: 36, paddingLeft: 12, paddingRight: 12, fontSize: '0.875rem', ...touchHeight } },
              { props: { size: 'large' }, style: { minHeight: 48, paddingLeft: 22, paddingRight: 22, fontSize: '1rem' } },
              // Primary actions are the website's near-black button; the accent stays for links and highlights.
              { props: { variant: 'contained', color: 'primary' }, style: { backgroundColor: s.button, color: s.onButton, '&:hover': { backgroundColor: s.buttonHover } } },
              { props: { variant: 'outlined', color: 'primary' }, style: { borderColor: s.borderStrong, color: s.text, '&:hover': { borderColor: s.text, backgroundColor: alpha(s.text, 0.04) } } },
              { props: { variant: 'text', color: 'primary' }, style: { color: s.accentText } },
            ],
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            variants: [
              { props: { size: 'medium' }, style: { minWidth: 40, minHeight: 40, [TOUCH]: { minWidth: 44, minHeight: 44 } } },
              { props: { size: 'small' }, style: { minWidth: 34, minHeight: 34, [TOUCH]: { minWidth: 44, minHeight: 44 } } },
            ],
          },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            borderRadius: tokens.radius, textTransform: 'none', fontWeight: 600, fontSize: '0.9375rem', minHeight: 44, padding: '6px 14px',
            variants: [{ props: { size: 'small' }, style: { minHeight: 40, minWidth: 40, fontSize: '0.875rem', padding: '4px 12px', ...touchHeight } }],
          },
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          outlined: { variants: [{ props: ({ ownerState }) => !ownerState.shrink && ownerState.size !== 'small', style: { transform: 'translate(14px, 12px) scale(1)' } }] },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: tokens.radius, backgroundColor: s.paper, '&.MuiInputBase-multiline': { padding: '12px 14px' },
            // The accent is red, which reads as an error around a field.
            '&.Mui-focused:not(.Mui-error) .MuiOutlinedInput-notchedOutline': { borderColor: s.focus },
          },
          input: {
            variants: [{ props: ({ ownerState }) => ownerState.size !== 'small' && !ownerState.multiline, style: { paddingTop: 12.5, paddingBottom: 12.5 } }],
          },
          notchedOutline: { borderColor: s.borderStrong },
        },
      },
      MuiPickersOutlinedInput: { styleOverrides: { sectionsContainer: { padding: '12.5px 0' } } },
      MuiAutocomplete: { styleOverrides: { inputRoot: { '&.MuiOutlinedInput-root:not(.MuiInputBase-sizeSmall)': { paddingTop: 5, paddingBottom: 5 } } } },
      MuiFormHelperText: { styleOverrides: { root: { fontSize: '0.8125rem', lineHeight: 1.5 } } },
      MuiFormControlLabel: { styleOverrides: { label: { fontSize: '0.9375rem' } } },
      MuiTableCell: {
        styleOverrides: {
          root: { borderColor: s.border, height: 52, padding: '10px 12px', fontSize: '0.9375rem', [WIDE]: { paddingLeft: 20, paddingRight: 20 } },
          head: { color: s.textSecondary, fontWeight: 600, height: 46, fontSize: '0.8125rem', backgroundColor: s.paper, whiteSpace: 'nowrap' },
          paddingCheckbox: { padding: '0 4px 0 8px', [WIDE]: { paddingLeft: 12, paddingRight: 4 } },
        },
      },
      MuiTabs: { styleOverrides: { root: { minHeight: 48 }, indicator: { backgroundColor: s.accent } } },
      MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600, fontSize: '0.9375rem', minHeight: 48, '&.Mui-selected': { color: s.text } } } },
      MuiMenuItem: { styleOverrides: { root: { minHeight: 44, paddingTop: 8, paddingBottom: 8, fontSize: '0.9375rem' } } },
      MuiListItemButton: { styleOverrides: { root: { minHeight: 44 } } },
      MuiChip: {
        defaultProps: { size: 'small' },
        styleOverrides: { root: { borderRadius: tokens.radius, fontWeight: 500, fontSize: '0.8125rem', variants: [{ props: { size: 'small' }, style: { height: 26 } }] } },
      },
      MuiAvatar: { styleOverrides: { rounded: { borderRadius: tokens.radius } } },
      MuiAlert: { styleOverrides: { root: { padding: '6px 16px', fontSize: '0.9375rem', lineHeight: 1.55, alignItems: 'center', borderRadius: tokens.radius }, action: { paddingTop: 0, alignItems: 'center' } } },
      MuiTooltip: { styleOverrides: { tooltip: { borderRadius: tokens.radius, backgroundColor: s.text, color: s.paper, fontSize: '0.8125rem', lineHeight: 1.45, padding: '6px 10px' } } },
      MuiLink: { styleOverrides: { root: { color: s.accentText } } },
      MuiDialog: { styleOverrides: { paper: { '@media (max-width: 599px)': { margin: 16, width: 'calc(100% - 32px)', maxHeight: 'calc(100% - 32px)' } } } },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: '1.25rem', lineHeight: 1.35, fontWeight: 700, padding: '20px 18px 8px', [WIDE]: { padding: '26px 28px 10px' } } } },
      // The space above the first field keeps its floating label inside the box.
      MuiDialogContent: { styleOverrides: { root: { padding: '8px 18px 16px', '.MuiDialogTitle-root + &': { paddingTop: 10 }, [WIDE]: { padding: '8px 28px 20px' } } } },
      MuiDialogActions: { styleOverrides: { root: { padding: '8px 18px 18px', flexWrap: 'wrap', rowGap: 8, [WIDE]: { padding: '12px 28px 24px' } } } },
    },
  });
}
