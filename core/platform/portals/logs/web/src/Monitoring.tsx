/**
 * Monitoring: one page over every log of the period. It shows errors and how they changed, the errors seen most,
 * messages per channel, payments, blocked requests, events by portal and how often each alert rule matched.
 */
import { Card, formatMoney, formatValue, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { monitoringPath, type Monitoring as Figures, type Named } from './api.ts';

const pct = (v: number | null) => (v === null ? '—' : formatValue(v, 'percent'));
const n = (v: number) => formatValue(v, 'number');

/** How the errors changed against the period before. */
export function changeText(current: number, previous: number): string {
  if (previous === 0) return current === 0 ? 'None this period or the one before' : 'None in the period before';
  const change = (current - previous) / previous;
  if (change === 0) return 'The same as the period before';
  return `${change > 0 ? 'Up' : 'Down'} ${formatValue(Math.abs(change), 'percent')} on the period before`;
}

/** One bar per day: errors in red, warnings in amber, the rest grey. */
function LevelBars({ days }: Readonly<{ days: Figures['telemetry']['perDay'] }>) {
  const most = Math.max(1, ...days.map((d) => d.error + d.warn + d.info + d.debug));
  return (
    <Stack direction="row" sx={{ alignItems: 'flex-end', gap: 0.5, height: 72 }} role="img" aria-label="Logs per day">
      {days.map((d) => (
        <Tooltip key={d.day} title={`${d.day}: ${d.error} errors, ${d.warn} warnings, ${d.info + d.debug} other`}>
          <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
            <Box sx={{ height: `${((d.info + d.debug) / most) * 100}%`, bgcolor: 'action.disabled' }} />
            <Box sx={{ height: `${(d.warn / most) * 100}%`, bgcolor: 'warning.main' }} />
            <Box sx={{ height: `${(d.error / most) * 100}%`, bgcolor: 'error.main' }} />
          </Box>
        </Tooltip>
      ))}
    </Stack>
  );
}

function SimpleTable({ label, head, rows, empty }: Readonly<{ label: string; head: string[]; rows: ReactNode[][]; empty: string }>) {
  if (rows.length === 0) return <Typography variant="body2" color="text.secondary">{empty}</Typography>;
  return (
    <Table size="small" aria-label={label}>
      <TableHead><TableRow>{head.map((h, i) => <TableCell key={h} align={i === 0 ? 'left' : 'right'}>{h}</TableCell>)}</TableRow></TableHead>
      <TableBody>
        {rows.map((row, r) => (
          <TableRow key={r}>{row.map((cell, i) => <TableCell key={i} align={i === 0 ? 'left' : 'right'}>{cell}</TableCell>)}</TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const named = (list: Named[]) => list.map((x) => [x.name, n(x.count)]);

const CHANNELS: Record<string, string> = { email: 'Email', sms: 'SMS', otp: 'OTP', whatsapp: 'WhatsApp' };

export function Monitoring({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [days, setDays] = useState(7);
  const figures = useApi<Figures>(monitoringPath(org.slug, days));
  const m = figures.data;
  const t = m?.telemetry;

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Every log of the period at a glance: errors, messages, payments, blocked requests, events and alerts."
        actions={(
          <TextField select size="small" label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ minWidth: 140 }}>
            <MenuItem value={1}>Today</MenuItem>
            <MenuItem value={7}>Last 7 days</MenuItem>
            <MenuItem value={30}>Last 30 days</MenuItem>
            <MenuItem value={90}>Last 90 days</MenuItem>
          </TextField>
        )}
      />
      {figures.error && <Alert severity="error" action={<Button color="inherit" onClick={figures.reload}>Retry</Button>}>{figures.error.message}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        <Stat label="Logs" value={t ? n(t.total) : '—'} hint={m ? `${m.from} to ${m.to}` : undefined} />
        <Stat label="Errors" value={t ? n(t.errors.current) : '—'} hint={t ? changeText(t.errors.current, t.errors.previous) : undefined} />
        <Stat label="Errors in production" value={t ? n(t.productionErrors) : '—'} />
        <Stat label="Warnings" value={t ? n(t.byLevel.warn ?? 0) : '—'} />
      </Box>
      {t && t.total > 0 && <LevelBars days={t.perDay} />}

      {m && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
          <Card title="Errors seen most">
            <SimpleTable
              label="Errors seen most"
              head={['Error', 'Times', 'Last seen']}
              rows={m.telemetry.topErrors.map((e) => [
                <Stack key="e" spacing={0.25}><Typography variant="body2" sx={{ fontWeight: 600 }}>{e.errorName || e.summary}</Typography><Typography variant="caption" color="text.secondary">{e.page}</Typography></Stack>,
                n(e.count),
                e.lastSeen.slice(0, 10),
              ])}
              empty="No errors in this period."
            />
          </Card>
          <Card title="Messages">
            <SimpleTable
              label="Messages per channel"
              head={['Channel', 'Sent', 'Delivered', 'Failed', 'Delivered of sent']}
              rows={m.messages.map((c) => [CHANNELS[c.channel] ?? c.channel, n(c.sent), n(c.delivered), n(c.failed), pct(c.rate)])}
              empty="No messages in this period."
            />
          </Card>
          <Card title="Payments">
            <Stack direction="row" spacing={3} sx={{ flexWrap: 'wrap' }}>
              <Stat label="Captured" value={formatMoney(m.payments.capturedAmount)} hint={`${n(m.payments.captured)} payments`} />
              <Stat label="Failed" value={n(m.payments.failed)} />
              <Stat label="Refunded" value={n(m.payments.refunded)} />
              <Stat label="Success rate" value={pct(m.payments.successRate)} />
            </Stack>
          </Card>
          <Card title="Blocked requests">
            <Stack spacing={1}>
              <Typography variant="body2">
                {n(m.blocked.enforced)} refused, {n(m.blocked.monitored)} only watched
              </Typography>
              <SimpleTable label="Blocking rules" head={['Rule', 'Times']} rows={named(m.blocked.topRules)} empty="Nothing was blocked." />
            </Stack>
          </Card>
          <Card title="Events by portal">
            <SimpleTable label="Events by portal" head={['Portal', 'Events']} rows={named(m.events.bySource)} empty="No events in this period." />
          </Card>
          <Card title="Alert rules">
            <SimpleTable
              label="Alert rules"
              head={['Rule', 'Severity', 'Matched']}
              rows={m.alerts.map((a) => [
                <Stack key="a" spacing={0.25}><Typography variant="body2" sx={{ fontWeight: 600 }}>{a.name}</Typography><Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{a.pattern}</Typography></Stack>,
                <StatusChip key="s" label={a.severity} tone={a.severity === 'critical' ? 'bad' : a.severity === 'warning' ? 'warn' : 'info'} />,
                n(a.matched),
              ])}
              empty="No alert rules are on."
            />
          </Card>
        </Box>
      )}
    </Stack>
  );
}
