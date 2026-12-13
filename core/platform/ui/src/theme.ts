import { createTheme, type Theme } from '@mui/material/styles';

export type Mode = 'light' | 'dark';

/** Concrete colours of one mode, from the dashapp.cloud website (core/dashapp/website/src/styles/base/_tokens.scss). */
export type Palette = {
  page: string; card: string; raised: string; sunken: string;
  text: string; textSecondary: string; textMuted: string;
  border: string; borderStrong: string;
  accent: string; accentText: string; accentSoft: string; onAccent: string;
  violet: string; violetSoft: string;
  button: string; buttonHover: string; onButton: string;
  error: string; success: string; warning: string; focus: string;
  hover: string; logoInk: string; logoMuted: string;
};

export const palettes: Readonly<Record<Mode, Palette>> = {
  light: {
    page: '#f6f5f8', card: '#ffffff', raised: '#efedf2', sunken: '#e8e6ec',
    text: '#121016', textSecondary: '#4f4a58', textMuted: '#6a6573',
    border: '#e1dee6', borderStrong: '#cbc7d2',
    accent: '#d10f49', accentText: '#b80c3f', accentSoft: 'rgb(209 15 73 / 0.08)', onAccent: '#ffffff',
    violet: '#4a1fb8', violetSoft: 'rgb(74 31 184 / 0.08)',
    button: '#121016', buttonHover: '#2a2630', onButton: '#ffffff',
    error: '#b42318', success: '#067647', warning: '#8a5a00', focus: '#4a1fb8',
    hover: 'rgb(18 16 22 / 0.04)', logoInk: '#141218', logoMuted: '#5d5866',
  },
  dark: {
    page: '#0d0c10', card: '#16141a', raised: '#1d1b22', sunken: '#09080b',
    text: '#f3f1f6', textSecondary: '#aaa5b3', textMuted: '#8a8594',
    border: '#28252e', borderStrong: '#3a3642',
    accent: '#ff4d7d', accentText: '#ff7d9f', accentSoft: 'rgb(255 77 125 / 0.14)', onAccent: '#16040b',
    violet: '#b49cff', violetSoft: 'rgb(180 156 255 / 0.14)',
    button: '#f3f1f6', buttonHover: '#d9d6de', onButton: '#0d0c10',
    error: '#ff8a80', success: '#6ce9a6', warning: '#ffcc66', focus: '#d9ccff',
    hover: 'rgb(255 255 255 / 0.05)', logoInk: '#f3f1f6', logoMuted: '#aaa5b3',
  },
};

const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** `--dash-<token>` for every colour of a mode: CssBaseline puts the active mode's set on `:root`. */
export function cssVariables(mode: Mode): Record<string, string> {
  return Object.fromEntries(Object.entries(palettes[mode]).map(([k, v]) => [`--dash-${kebab(k)}`, v]));
}

type ColorTokens = { readonly [K in keyof Palette]: string };

/**
 * Semantic tokens for `sx` and styles. Colours are CSS variables (`var(--dash-card)`), so one value follows the
 * active light or dark mode; never pass them to code that needs a concrete colour (Chart.js, canvas, MUI's
 * `alpha()`): use `palettes[theme.palette.mode]` there.
 */
export const tokens: ColorTokens & { radius: number; font: string; mono: string } = {
  ...(Object.fromEntries(Object.keys(palettes.light).map((k) => [k, `var(--dash-${kebab(k)})`])) as ColorTokens),
  radius: 4,
  font: "'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  mono: "ui-monospace, 'SFMono-Regular', 'Cascadia Mono', 'Segoe UI Mono', Menlo, Consolas, monospace",
};

/** The concrete colours of the theme's mode. */
export function paletteOf(theme: Theme): Palette {
  return palettes[theme.palette.mode === 'dark' ? 'dark' : 'light'];
}

/** Compact theme of one mode: small controls and dense tables by default, 4px corners, thin borders and no shadows. */
export function makeTheme(mode: Mode): Theme {
  const p = palettes[mode];
  return createTheme({
    palette: {
      mode,
      primary: { main: p.accent, dark: p.accentText, contrastText: p.onAccent },
      secondary: { main: p.violet, contrastText: mode === 'dark' ? p.page : '#ffffff' },
      error: { main: p.error },
      success: { main: p.success },
      warning: { main: p.warning },
      text: { primary: p.text, secondary: p.textSecondary, disabled: p.textMuted },
      background: { default: p.page, paper: p.card },
      divider: p.border,
      action: { hover: p.hover, selected: p.accentSoft },
    },
    shape: { borderRadius: tokens.radius },
    spacing: 8,
    typography: {
      fontFamily: tokens.font,
      fontSize: 13,
      h1: { fontSize: '1.25rem', fontWeight: 700, letterSpacing: '-0.01em' },
      h2: { fontSize: '1.125rem', fontWeight: 700, letterSpacing: '-0.01em' },
      h3: { fontSize: '0.9375rem', fontWeight: 600 },
      h6: { fontSize: '0.9375rem', fontWeight: 600 },
      subtitle2: { fontWeight: 600 },
      button: { textTransform: 'none', fontWeight: 600 },
      caption: { color: p.textMuted },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          ':root': cssVariables(mode),
          html: { colorScheme: mode },
          body: { backgroundColor: p.page },
          '*': { scrollbarWidth: 'thin', scrollbarColor: `${p.borderStrong} transparent` },
          ':focus-visible': { outline: `2px solid ${p.focus}`, outlineOffset: 1 },
        },
      },
      MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
      MuiCard: { defaultProps: { variant: 'outlined' }, styleOverrides: { root: { borderColor: p.border } } },
      MuiCardContent: { styleOverrides: { root: { padding: 12, '&:last-child': { paddingBottom: 12 } } } },
      MuiPopover: { defaultProps: { slotProps: { paper: { variant: 'outlined' } } } },
      MuiMenu: { defaultProps: { slotProps: { paper: { variant: 'outlined' } } } },
      MuiButton: {
        defaultProps: { size: 'small', disableElevation: true },
        styleOverrides: {
          root: {
            variants: [
              { props: { variant: 'contained', color: 'inherit' }, style: { backgroundColor: p.button, color: p.onButton, '&:hover': { backgroundColor: p.buttonHover } } },
              { props: { variant: 'outlined', color: 'inherit' }, style: { borderColor: p.borderStrong } },
            ],
          },
        },
      },
      MuiIconButton: { defaultProps: { size: 'small' } },
      MuiToggleButton: { defaultProps: { size: 'small' }, styleOverrides: { root: { textTransform: 'none', paddingTop: 3, paddingBottom: 3 } } },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiSelect: { defaultProps: { size: 'small' } },
      MuiFormControl: { defaultProps: { size: 'small' } },
      MuiOutlinedInput: { styleOverrides: { root: { backgroundColor: p.card }, notchedOutline: { borderColor: p.borderStrong } } },
      MuiTable: { defaultProps: { size: 'small' } },
      MuiTableCell: {
        styleOverrides: {
          root: { borderColor: p.border, paddingTop: 6, paddingBottom: 6 },
          head: { color: p.textSecondary, fontWeight: 600, fontSize: '0.75rem', backgroundColor: p.card, whiteSpace: 'nowrap' },
        },
      },
      MuiTablePagination: { styleOverrides: { toolbar: { minHeight: 40, paddingLeft: 8, flexWrap: 'wrap' }, spacer: { flexBasis: 0 } } },
      MuiList: { defaultProps: { dense: true } },
      MuiMenuItem: { defaultProps: { dense: true } },
      MuiListItemButton: { defaultProps: { dense: true } },
      MuiChip: { defaultProps: { size: 'small' }, styleOverrides: { root: { borderRadius: tokens.radius, fontWeight: 500 } } },
      MuiAvatar: { styleOverrides: { rounded: { borderRadius: tokens.radius } } },
      MuiAlert: { styleOverrides: { root: { paddingTop: 0, paddingBottom: 0, alignItems: 'center' } } },
      MuiTooltip: { styleOverrides: { tooltip: { backgroundColor: p.button, color: p.onButton, fontSize: '0.75rem' } } },
      MuiDialogTitle: { styleOverrides: { root: { fontSize: '1rem', fontWeight: 700, padding: '12px 16px' } } },
      MuiDialogContent: { styleOverrides: { root: { padding: '12px 16px' } } },
      MuiDialogActions: { styleOverrides: { root: { padding: '8px 16px' } } },
    },
  });
}

export const themes: Readonly<Record<Mode, Theme>> = { light: makeTheme('light'), dark: makeTheme('dark') };

/** The light theme (kept for code that imports `theme`). */
export const theme = themes.light;
