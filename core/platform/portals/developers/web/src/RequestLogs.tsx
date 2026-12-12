/** Request logs: the figures of the calls made with API keys (count, failures, speed, per day) and every call. */
import { formatValue, LogView, SectionHeader, Stat, useApi, usePortal, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { statsPath, type RequestStats } from './api.ts';

const OUTCOME_TONE: Record<string, Tone> = { success: 'good', 'client-error': 'warn', 'server-error': 'bad', refused: 'bad' };
export const outcomeTone = (field: string, value: string): Tone | undefined => (field === 'outcome' ? OUTCOME_TONE[value] : undefined);

const ms = (v: number | null) => (v === null ? '—' : `${formatValue(v, 'number')} ms`);

/** One bar per day: the day's calls, the failed part in red. */
export function DayBars({ days }: Readonly<{ days: RequestStats['perDay'] }>) {
  const most = Math.max(1, ...days.map((d) => d.total));
  return (
    <Stack direction="row" sx={{ alignItems: 'flex-end', gap: 0.5, height: 72 }} role="img" aria-label="Requests per day">
      {days.map((d) => (
        <Tooltip key={d.day} title={`${d.day}: ${d.total} requests, ${d.failed} failed`}>
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
            <Box sx={{ height: `${((d.total - d.failed) / most) * 100}%`, bgcolor: 'primary.main', opacity: 0.7, borderRadius: '2px 2px 0 0' }} />
            <Box sx={{ height: `${(d.failed / most) * 100}%`, bgcolor: 'error.main', opacity: 0.8 }} />
          </Box>
        </Tooltip>
      ))}
    </Stack>
  );
}

export function RequestLogs({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'api-requests')!;
  const [days, setDays] = useState(7);
  const stats = useApi<RequestStats>(statsPath(org.slug, days));
  const s = stats.data;

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={module.description}
        actions={(
          <TextField select size="small" label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ minWidth: 140 }}>
            <MenuItem value={7}>Last 7 days</MenuItem>
            <MenuItem value={30}>Last 30 days</MenuItem>
            <MenuItem value={90}>Last 90 days</MenuItem>
          </TextField>
        )}
      />
      {stats.error && <Alert severity="error" action={<Button color="inherit" onClick={stats.reload}>Retry</Button>}>{stats.error.message}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        <Stat label="Requests" value={s ? formatValue(s.total, 'number') : '—'} hint={s ? `${s.from} to ${s.to}` : undefined} />
        <Stat label="Failed" value={s ? formatValue(s.failed, 'number') : '—'} hint={s?.errorRate !== null && s?.errorRate !== undefined ? `${formatValue(s.errorRate, 'percent')} of requests` : 'No requests'} />
        <Stat label="Average time" value={s ? ms(s.avgMs) : '—'} />
        <Stat label="95th percentile" value={s ? ms(s.p95Ms) : '—'} hint="95 of 100 calls were this fast or faster" />
      </Box>
      {s && s.total > 0 && <DayBars days={s.perDay} />}
      {s && s.total === 0 && <Typography variant="body2" color="text.secondary">No calls with an API key in this period.</Typography>}
      <LogView
        module={module}
        tabs={{ field: 'outcome' }}
        filters={['method']}
        columns={['summary', 'outcome', 'statusCode', 'durationMs', 'apiKey', 'occurredAt']}
        tone={outcomeTone}
        empty="No requests logged yet."
      />
    </Stack>
  );
}
