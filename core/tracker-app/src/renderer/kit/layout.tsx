import { Alert, Box, Button, CircularProgress, Paper, Stack, Typography } from '@mui/material';
import { useId, type ReactNode } from 'react';
import { t } from '../../shared/texts.ts';
import type { Loaded } from '../bridge.tsx';

/** One page: its heading, a sentence about it, and its sections with room between them. */
export function Page({ title, text, actions, children }: Readonly<{ title: string; text?: string; actions?: ReactNode; children: ReactNode }>) {
  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0, maxWidth: 640 }}>
          <Typography variant="h1">{title}</Typography>
          {text && <Typography sx={{ color: 'text.secondary', mt: 0.75 }}>{text}</Typography>}
        </Box>
        {actions}
      </Stack>
      {children}
    </Stack>
  );
}

/** A card with a heading of its own. */
export function Section({ title, text, children }: Readonly<{ title: string; text?: string; children: ReactNode }>) {
  const id = useId();
  return (
    <Paper component="section" variant="outlined" aria-labelledby={id} sx={{ p: { xs: 2, sm: 3 }, minWidth: 0 }}>
      <Typography id={id} variant="h2">{title}</Typography>
      {text && <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>{text}</Typography>}
      <Box sx={{ mt: 2 }}>{children}</Box>
    </Paper>
  );
}

/** Sections side by side where there is room. */
export const Columns = ({ children, min = 320 }: Readonly<{ children: ReactNode; min?: number }>) => (
  <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`, alignItems: 'start' }}>{children}</Box>
);

/** Names and values, such as the numbers of a day. */
export function Facts({ items }: Readonly<{ items: readonly { label: string; value: ReactNode }[] }>) {
  return (
    <Box component="dl" sx={{ m: 0, display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit, minmax(104px, 1fr))' }}>
      {items.map(({ label, value }) => (
        <Box key={label}>
          <Typography component="dt" variant="body2" sx={{ color: 'text.secondary' }}>{label}</Typography>
          <Typography component="dd" sx={{ m: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
        </Box>
      ))}
    </Box>
  );
}

export const ErrorLine = ({ text }: Readonly<{ text: string | null }>) => (text ? <Alert severity="error">{text}</Alert> : null);

export const Waiting = ({ text = t('app.loading') }: Readonly<{ text?: string }>) => (
  <Stack role="status" direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 2 }}>
    <CircularProgress size={22} color="inherit" aria-hidden="true" />
    <Typography>{text}</Typography>
  </Stack>
);

/** What was loaded, or why it was not. Older data stays on the page while a new one is on its way. */
export function Loading<T>({ from, children }: Readonly<{ from: Loaded<T>; children: (data: T) => ReactNode }>) {
  const { data, error, loading, reload } = from;
  return (
    <>
      {error && <Alert severity="error" action={<Button variant="text" size="small" onClick={reload}>{t('app.retry')}</Button>}>{error}</Alert>}
      {data !== null && children(data)}
      {data === null && loading && <Waiting />}
    </>
  );
}

export const Empty = ({ text }: Readonly<{ text: string }>) => <Typography sx={{ color: 'text.secondary' }}>{text}</Typography>;
