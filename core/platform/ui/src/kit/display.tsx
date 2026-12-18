import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { formatValue } from '../format.ts';
import { tokens } from '../theme.ts';

/** "₹1,234.50" (the engine's currency fields keep two decimals). */
export const formatMoney = (amount: number | null | undefined, currency?: string): string => formatValue(amount ?? null, 'currency', currency);

/** Label and value pairs in a responsive grid (a profile's details). Empty values show a dash. */
export function KeyValues({ items, columns = 2 }: Readonly<{ items: Array<[string, ReactNode]>; columns?: number }>) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${columns}, minmax(0, 1fr))` }, gap: 1.25 }}>
      {items.map(([label, value]) => (
        <Box key={label} sx={{ minWidth: 0 }}>
          <Typography component="dt" variant="caption" color="text.secondary">{label}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, overflowWrap: 'anywhere' }}>{value === null || value === undefined || value === '' ? '—' : value}</Typography>
        </Box>
      ))}
    </Box>
  );
}

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info';
const TONE: Record<Tone, { bg: string; fg: string }> = {
  neutral: { bg: tokens.raised, fg: tokens.textSecondary },
  good: { bg: 'color-mix(in srgb, var(--dash-success) 12%, transparent)', fg: tokens.success },
  warn: { bg: 'color-mix(in srgb, var(--dash-warning) 14%, transparent)', fg: tokens.warning },
  bad: { bg: 'color-mix(in srgb, var(--dash-error) 12%, transparent)', fg: tokens.error },
  info: { bg: tokens.violetSoft, fg: tokens.violet },
};

/** A small coloured status label. */
export function StatusChip({ label, tone = 'neutral' }: Readonly<{ label: string; tone?: Tone }>) {
  const t = TONE[tone];
  return <Chip size="small" label={label} sx={{ bgcolor: t.bg, color: t.fg, fontWeight: 600, height: 22 }} />;
}

/** A titled card: the building block of dashboards and profile tabs. */
export function Card({ title, action, children }: Readonly<{ title?: string; action?: ReactNode; children: ReactNode }>) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5, minWidth: 0 }}>
      {(title || action) && (
        <Stack direction="row" sx={{ alignItems: 'center', mb: 1, gap: 1 }}>
          {title && <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{title}</Typography>}
          {action}
        </Stack>
      )}
      {children}
    </Paper>
  );
}

/** A number with its label, for dashboard rows. */
export function Stat({ label, value, hint }: Readonly<{ label: string; value: ReactNode; hint?: string }>) {
  return (
    <Paper variant="outlined" sx={{ p: 1.5, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography sx={{ fontSize: '1.375rem', fontWeight: 650, lineHeight: 1.3 }}>{value}</Typography>
      {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
    </Paper>
  );
}

/** A page or panel still loading. */
export function Loading({ label = t('Loading') }: Readonly<{ label?: string }>) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
      <CircularProgress size={28} aria-label={label} />
    </Box>
  );
}

/** A load that failed, with a way to try again. */
export function Problem({ error, retry }: Readonly<{ error: Error; retry?: () => void }>) {
  return (
    <Alert severity="error" action={retry && <Button color="inherit" size="small" onClick={retry}>{t('Try again')}</Button>}>
      {error.message || t('This could not be loaded. Try again.')}
    </Alert>
  );
}

/** A quiet line where a list or panel has nothing to show. */
export function Empty({ children }: Readonly<{ children: ReactNode }>) {
  return <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>{children}</Typography>;
}
