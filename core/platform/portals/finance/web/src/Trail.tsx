/** A payment or refund's steps, newest last: when, what, who and how much. */
import { formatDateTime, formatMoney } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { Step } from './billing.ts';
import { Empty } from './common.tsx';

export function Trail({ steps }: Readonly<{ steps: readonly Step[] }>) {
  if (steps.length === 0) return <Empty>Nothing yet.</Empty>;
  return (
    <Box component="ol" aria-label="What happened" sx={{ m: 0, pl: 2.5 }}>
      {steps.map((s, i) => (
        <Box component="li" key={i} sx={{ mb: 0.75 }}>
          <Typography variant="body2">{s.what}{s.amount === null ? '' : ` · ${formatMoney(s.amount)}`}</Typography>
          <Typography variant="caption" color="text.secondary">{[formatDateTime(s.at), s.by].filter(Boolean).join(' · ')}</Typography>
        </Box>
      ))}
    </Box>
  );
}
