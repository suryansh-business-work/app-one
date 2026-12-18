import { canManage, Card, check, FormDialog, KeyValues, notifySuccess, request, ScrollBox, TrendChart, usePortal, useApi, z } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type Count, type EventListAnswer, type Facts, type PersonData, type ProfileAnswer } from './api.ts';
import { describeEvent, formatDuration, KINDS, originLabel, personLabel, when } from './format.ts';
import { viewerOffset } from './Period.tsx';
import { Loaded } from './Shared.tsx';

const PAGE = 25;
const names = (counts: Count[], label = (key: string) => key) => counts.map((c) => label(c.key)).join(', ');

/** Everything a person did in the last year, newest first, a page at a time; or only their clicks, errors and so on. */
function Timeline({ actor }: Readonly<{ actor: string }>) {
  const { org } = usePortal();
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const q = new URLSearchParams({ days: '365', offset: String(viewerOffset()), person: actor, kind, page: String(page), pageSize: String(PAGE) });
  const state = useApi<EventListAnswer>(`${analyticsApi(org.slug, 'event-list')}?${q.toString()}`);
  return (
    <Card
      title="Timeline"
      action={(
        <TextField select size="small" label="Show" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} sx={{ minWidth: 150 }} slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}>
          {KINDS.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        </TextField>
      )}
    >
      <Loaded state={state}>
        {(d) => d.events.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Nothing in the last year.</Typography>
        ) : (
          <>
            <ScrollBox label="Timeline">
              <Table size="small" aria-label="Timeline">
                <TableBody>
                  {d.events.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(e.at)}</TableCell>
                      <TableCell>{describeEvent(e)}</TableCell>
                      <TableCell>{e.platform}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
            <Stack direction="row" sx={{ mt: 1, gap: 1, justifyContent: 'flex-end' }}>
              <Button size="small" color="inherit" disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</Button>
              <Button size="small" color="inherit" disabled={page * PAGE >= d.total} onClick={() => setPage(page + 1)}>Older</Button>
            </Stack>
          </>
        )}
      </Loaded>
    </Card>
  );
}

function FactList({ facts }: Readonly<{ facts: Facts }>) {
  return (
    <KeyValues
      columns={3}
      items={[
        ['First seen', when(facts.firstSeen)],
        ['Last seen', when(facts.lastSeen)],
        ['First came from', [originLabel('channel', facts.firstChannel), facts.firstSource].filter(Boolean).join(' · ')],
        ['Events', facts.events.toLocaleString()],
        ['Clicks', facts.clicks.toLocaleString()],
        ['Errors and frustration', `${facts.errors.toLocaleString()} and ${facts.frustrations.toLocaleString()}`],
        ['Devices', facts.devices.toLocaleString()],
        ['Platforms', names(facts.platforms)],
        ['Systems', names(facts.systems)],
        ['App versions', names(facts.versions)],
        ['Countries', names(facts.countries, (k) => originLabel('country', k))],
        ['Languages', names(facts.languages, (k) => originLabel('language', k))],
      ]}
    />
  );
}

export const reasonSchema = z.object({ reason: z.string().trim().min(3, 'Say why, in 3 to 500 characters').max(500, 'Say why, in 3 to 500 characters') });

/** Deletes what is kept about one person, for a privacy request: what goes is counted first, and the reason is logged. */
function DeletePerson({ actor, onClose, onDeleted }: Readonly<{ actor: string; onClose: () => void; onDeleted: () => void }>) {
  const { org } = usePortal();
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const kept = useApi<PersonData>(`${analyticsApi(org.slug, 'person-data')}?person=${encodeURIComponent(actor)}`);
  const remove = async () => {
    const parsed = check(reasonSchema, { reason });
    setErrors(parsed.errors);
    if (!parsed.ok) return;
    await request(analyticsApi(org.slug, 'person-data/delete'), { method: 'POST', body: { person: actor, ...parsed.value } });
    notifySuccess(`The tracking data of ${personLabel(actor)} is deleted.`);
    onDeleted();
  };
  return (
    <FormDialog
      title={`Delete the data of ${personLabel(actor)}?`}
      description="Their events and visits go for good, and the dashboards count without them. The reason is kept in the audit log."
      submitLabel="Delete for good"
      busyLabel="Deleting…"
      danger
      disabled={!kept.data}
      onSubmit={remove}
      onFieldErrors={setErrors}
      onClose={onClose}
    >
      <Loaded state={kept}>
        {(d) => <Typography variant="body2">{`${d.events.toLocaleString()} events and ${d.sessions.toLocaleString()} visits from ${d.devices.toLocaleString()} devices.`}</Typography>}
      </Loaded>
      <TextField label="Reason" required multiline minRows={2} value={reason} onChange={(e) => setReason(e.target.value)} error={!!errors.reason} helperText={errors.reason ?? 'Like: asked to be forgotten on 12 December'} />
    </FormDialog>
  );
}

/** One person: what is known of them, their time by day or month, and everything they did. */
export function Profile({ actor, onClose, onDeleted }: Readonly<{ actor: string; onClose: () => void; onDeleted?: () => void }>) {
  const { org, session } = usePortal();
  const [by, setBy] = useState('day');
  const [deleting, setDeleting] = useState(false);
  const state = useApi<ProfileAnswer>(`${analyticsApi(org.slug, `users/${encodeURIComponent(actor)}`)}?offset=${viewerOffset()}`);
  const minutes = (ms: number) => Math.round(ms / 6000) / 10;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="profile-title">
      <DialogTitle id="profile-title">{personLabel(actor)}</DialogTitle>
      <DialogContent dividers>
        <Loaded state={state}>
          {({ appTime: t, facts }) => (
            <Stack spacing={2}>
              <KeyValues
                columns={3}
                items={[
                  ['Time today', formatDuration(t.todayMs)],
                  ['Time this month', formatDuration(t.thisMonthMs)],
                  ['Time in all', formatDuration(t.lifetimeMs)],
                  ['Sessions', t.lifetimeSessions.toLocaleString()],
                  ['Active days', t.lifetimeActiveDays.toLocaleString()],
                  ['Average session', formatDuration(t.avgSessionMs)],
                ]}
              />
              {facts && <FactList facts={facts} />}
              <TextField select size="small" label="Time by" value={by} onChange={(e) => setBy(e.target.value)} sx={{ maxWidth: 160 }}>
                <MenuItem value="day">Day</MenuItem>
                <MenuItem value="month">Month</MenuItem>
              </TextField>
              {by === 'day' ? (
                <TrendChart title="Daily time (minutes)" labels={t.daily.map((x) => x.date)} series={[{ key: 't', label: 'Minutes', data: t.daily.map((x) => minutes(x.timeMs)) }]} />
              ) : (
                <TrendChart title="Monthly time (minutes)" type="bar" axis="category" labels={t.monthly.map((x) => x.month.slice(0, 7))} series={[{ key: 't', label: 'Minutes', data: t.monthly.map((x) => minutes(x.timeMs)) }]} />
              )}
              <Timeline actor={actor} />
            </Stack>
          )}
        </Loaded>
      </DialogContent>
      <DialogActions>
        {canManage(session, org) && state.data && <Button color="error" onClick={() => setDeleting(true)} sx={{ mr: 'auto' }}>Delete this person’s data</Button>}
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
      {deleting && <DeletePerson actor={actor} onClose={() => setDeleting(false)} onDeleted={() => { onClose(); onDeleted?.(); }} />}
    </Dialog>
  );
}
