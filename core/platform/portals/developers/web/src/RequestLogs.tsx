/** Request logs: the figures of the calls made with API keys (count, failures, speed, per day) and every call. */
import { Card, DayBars, formatValue, LogView, SectionHeader, Stat, useApi, usePortal, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { statsPath, type RequestStats } from './api.ts';

const OUTCOME_TONE: Record<string, Tone> = { success: 'good', 'client-error': 'warn', 'server-error': 'bad', refused: 'bad' };
export const outcomeTone = (field: string, value: string): Tone | undefined => (field === 'outcome' ? OUTCOME_TONE[value] : undefined);

const ms = (v: number | null) => (v === null ? '—' : `${formatValue(v, 'number')} ms`);

/** One bar per day: the day's calls, the failed part in red. */
function PerDay({ days }: Readonly<{ days: RequestStats['perDay'] }>) {
  return (
    <Card title="Requests per day">
      <DayBars
        label="Requests per day"
        bars={days.map((d) => ({ key: d.day, text: `${d.day}: ${d.total} requests, ${d.failed} failed`, parts: [{ value: d.total - d.failed, color: 'primary.main' }, { value: d.failed, color: 'error.main' }] }))}
      />
    </Card>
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
        description={`${module.description} Search finds an address, an error or a correlation id. Logs are kept for 180 days and cannot be changed.`}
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
      {s && s.total > 0 && <PerDay days={s.perDay} />}
      {s && s.total === 0 && <Typography variant="body2" color="text.secondary">No calls with an API key in this period.</Typography>}
      <LogView
        module={module}
        tabs={{ field: 'outcome' }}
        filters={['method']}
        columns={['summary', 'outcome', 'statusCode', 'durationMs', 'apiKey', 'client', 'occurredAt']}
        tone={outcomeTone}
        empty="No requests logged yet."
      />
    </Stack>
  );
}
