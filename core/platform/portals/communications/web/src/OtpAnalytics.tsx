/** OTP analytics: sign-in code traffic per day over a window (newest day first) and the window's totals. */
import { check, dates, ScrollBox, SectionHeader, Stat, TrendChart, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState, type FormEvent } from 'react';
import { otpPath, type OtpAnalytics as Analytics, type OtpDay } from './api.ts';
import { count, Empty, Loading, Problem } from './common.tsx';
import { OTP_MAX_DAYS, otpWindowSchema } from './schemas.ts';

const COLUMNS: Array<[keyof OtpDay, string]> = [
  ['total', 'Requests'], ['verified', 'Verified'], ['token_verified', 'Token verified'], ['retries', 'Retries'],
  ['sms', 'SMS'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['voice', 'Voice'],
];

function Row({ day, label }: Readonly<{ day: OtpDay; label: string }>) {
  return (
    <TableRow>
      <TableCell sx={{ fontWeight: day.date === 'total' ? 700 : undefined }}>{label}</TableCell>
      {COLUMNS.map(([k]) => <TableCell key={k} align="right">{count(day[k] as number)}</TableCell>)}
    </TableRow>
  );
}

export function OtpAnalytics({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const today = dates.todayKey();
  const [draft, setDraft] = useState({ start: dates.addDays(today, -6), end: today });
  const [range, setRange] = useState(draft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { data, error, loading, reload } = useApi<Analytics>(otpPath(org.slug, range.start, range.end, today));
  const load = (e: FormEvent) => {
    e.preventDefault();
    const c = check(otpWindowSchema(today), draft);
    setErrors(c.errors);
    if (c.ok) setRange(c.value);
  };

  // The table shows the newest day first; the chart reads left to right.
  const days = [...(data?.days ?? [])].reverse();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={`Sign-in codes asked for each day, how they went out and how many were verified: up to ${OTP_MAX_DAYS} days at a time.`} />
      <Stack component="form" direction="row" onSubmit={load} noValidate sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <TextField size="small" type="date" label="From" value={draft.start} onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))} error={!!errors.start} helperText={errors.start} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField size="small" type="date" label="To" value={draft.end} onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))} error={!!errors.end} helperText={errors.end} slotProps={{ inputLabel: { shrink: true } }} />
        <Button type="submit" variant="contained">Load</Button>
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {loading && !data && <Loading />}
      {data && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
            <Stat label="Requests" value={count(data.total.total)} />
            <Stat label="Verified" value={count(data.total.verified)} hint={data.verify_rate === null ? 'No requests' : `${data.verify_rate}% of requests`} />
            <Stat label="Retries" value={count(data.total.retries)} />
            <Stat label="SMS sent" value={count(data.total.sms)} hint={`WhatsApp ${count(data.total.whatsapp)} · Email ${count(data.total.email)} · Voice ${count(data.total.voice)}`} />
          </Box>
          {data.total.total > 0 && (
            <TrendChart
              title="Codes per day" labels={days.map((d) => d.date)}
              series={[{ key: 'total', label: 'Requests', data: days.map((d) => d.total) }, { key: 'verified', label: 'Verified', data: days.map((d) => d.verified) }]}
            />
          )}
          {data.total.total === 0 ? (
            <Empty>No code was asked for between {range.start} and {range.end}.</Empty>
          ) : (
            <ScrollBox label="OTP requests per day">
              <Table size="small" aria-label="OTP requests per day">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    {COLUMNS.map(([k, l]) => <TableCell key={k} align="right">{l}</TableCell>)}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.days.map((d) => <Row key={d.date} day={d} label={d.date} />)}
                  <Row day={data.total} label="Total" />
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </>
      )}
    </Stack>
  );
}
