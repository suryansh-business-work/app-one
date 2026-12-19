import {
  canManage, Card, errorMessage, Form, FormSelect, FormSubmit, FormSwitch, FormText, moduleApi, notifySuccess, type PortalRecord, type RecordPage, request, ScrollBox,
  SectionHeader, useApi, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type MailRun, type Schedule } from './api.ts';
import { when } from './format.ts';
import { LastRun } from './MailRun.tsx';
import { viewerOffset } from './Period.tsx';
import { Loaded, Records } from './Shared.tsx';

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** UTC offsets in half and quarter hours, as "UTC+05:30". */
export function offsetLabel(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}
const OFFSETS = Array.from({ length: 4 * 26 + 1 }, (_, i) => -12 * 60 + i * 15).filter((m) => m % 30 === 0 || [345, 525, 765].includes(m));

const schema = y.object({
  enabled: y.boolean().defined(),
  time: y.string().trim().required('Use a time like 09:00').matches(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:00'),
  weekday: y.number().defined(),
  offset: y.number().defined(),
});

function ScheduleForm({ initial, manager }: Readonly<{ initial: Schedule; manager: boolean }>) {
  const { org } = usePortal();
  const form = useSchemaForm(schema, {
    defaultValues: initial,
    onSubmit: async (body) => {
      await request(analyticsApi(org.slug, 'mail-settings'), { method: 'PUT', body });
      notifySuccess(body.enabled ? 'Saved. Mails go out on this schedule.' : 'Saved. Scheduled mails are off.');
    },
  });

  return (
    <Form form={form} spacing={1.5}>
      <FormSwitch name="enabled" label="Send scheduled mails" disabled={!manager} />
      <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
        <FormText name="time" label="Send at" hint="24-hour, like 09:00" disabled={!manager} fullWidth={false} />
        <FormSelect name="weekday" label="Weekly mails go on" options={WEEKDAYS.map((label, i) => ({ value: String(i), label }))} disabled={!manager} fullWidth={false} sx={{ minWidth: 180 }} />
        <FormSelect name="offset" label="Time zone" options={OFFSETS.map((m) => ({ value: String(m), label: offsetLabel(m) }))} disabled={!manager} fullWidth={false} sx={{ minWidth: 160 }} />
      </Stack>
      {manager && <FormSubmit sx={{ alignSelf: 'flex-start' }}>Save schedule</FormSubmit>}
    </Form>
  );
}

/** Analytics mails: the dashboards each subscriber picked, daily or weekly, at the organization's send time. */
export function Mails({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  const schedule = useApi<Schedule>(analyticsApi(org.slug, 'mail-settings'));
  const subs = useApi<RecordPage>(`${moduleApi(org.slug, 'mail-subscribers')}?pageSize=100`);
  const sent = useApi<Record<string, MailRun>>(analyticsApi(org.slug, 'mail-state'));
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const sendNow = async (s: PortalRecord) => {
    setBusy(s.id);
    setNote(null);
    try {
      await request(analyticsApi(org.slug, `mail-subscribers/${encodeURIComponent(s.id)}/send`), { method: 'POST' });
      setNote({ ok: true, text: `A report to ${String(s.values.email)} is queued in Deliveries.` });
    } catch (error) {
      setNote({ ok: false, text: errorMessage(error) });
    } finally {
      setBusy(null);
      sent.reload();
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Dashboards by email, for people who want the figures without opening them." />
      <Card title="When they go out">
        <Loaded state={schedule}>
          {(s) => <ScheduleForm initial={s.offset === 0 && !s.enabled ? { ...s, offset: viewerOffset() } : s} manager={manager} />}
        </Loaded>
      </Card>
      <Card title="Subscribers">
        <Stack spacing={1.5}>
          {note && <Alert severity={note.ok ? 'success' : 'error'} onClose={() => setNote(null)}>{note.text}</Alert>}
          <Loaded state={subs}>
            {(page) => page.items.length === 0 ? (
              <Typography variant="body2" color="text.secondary">Nobody is subscribed yet. Add a subscriber below.</Typography>
            ) : (
              <ScrollBox label="Subscribers">
                <Table size="small" aria-label="Subscribers">
                  <TableHead>
                    <TableRow><TableCell>Who</TableCell><TableCell>Dashboards</TableCell><TableCell>How often</TableCell><TableCell>Last sent</TableCell><TableCell>Next</TableCell><TableCell /></TableRow>
                  </TableHead>
                  <TableBody>
                    {page.items.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{String(s.values.name ?? '')}<Typography variant="caption" component="div" color="text.secondary">{String(s.values.email ?? '')}</Typography></TableCell>
                        <TableCell>{Array.isArray(s.values.pages) ? s.values.pages.join(', ') : ''}</TableCell>
                        <TableCell>{s.values.frequency === 'daily' ? 'Daily' : 'Weekly'}, last {String(s.values.days ?? 7)} days{s.values.active === false ? ' (paused)' : ''}</TableCell>
                        <TableCell><LastRun run={sent.data?.[s.id]} /></TableCell>
                        <TableCell>{when(sent.data?.[s.id]?.nextAt)}</TableCell>
                        <TableCell align="right">{manager && <Button size="small" color="inherit" disabled={busy === s.id} onClick={() => void sendNow(s)}>{busy === s.id ? 'Sending…' : 'Send now'}</Button>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
            )}
          </Loaded>
        </Stack>
      </Card>
      <Records id="mail-subscribers" title="Mail subscribers" />
    </Stack>
  );
}
