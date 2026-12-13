import { Card, KeyValues, SectionHeader, usePortal, useApi } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type EventItem, type SessionAnswer, type SessionsAnswer } from './api.ts';
import { formatDuration, personLabel, when } from './format.ts';
import { PeriodBar, usePeriod } from './Period.tsx';
import { Loaded } from './Shared.tsx';

/** What one event in a session's timeline says. */
export function describeEvent(e: EventItem): string {
  if (e.name === 'screen_view') return `Opened ${e.screenName || 'a screen'}${e.previousScreen ? ` from ${e.previousScreen}` : ''}`;
  if (e.name === 'element_click') return `Clicked ${e.elementName || e.elementId || 'an element'}${e.screenName ? ` on ${e.screenName}` : ''}`;
  return e.name.replaceAll('_', ' ');
}

function SessionDialog({ id, onClose }: Readonly<{ id: string; onClose: () => void }>) {
  const { org } = usePortal();
  const state = useApi<SessionAnswer>(analyticsApi(org.slug, `sessions/${encodeURIComponent(id)}`));
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="session-title">
      <DialogTitle id="session-title">Session</DialogTitle>
      <DialogContent dividers>
        <Loaded state={state}>
          {(d) => (
            <Stack spacing={2}>
              <KeyValues
                columns={3}
                items={[
                  ['Who', personLabel(d.session.actor)],
                  ['Started', when(d.session.startedAt)],
                  ['Time in front', formatDuration(d.session.timeMs)],
                  ['Platform', `${d.session.platform || '—'} ${d.session.appVersion}`.trim()],
                  ['Entry screen', d.session.entryScreen],
                  ['Exit screen', d.session.exitScreen],
                ]}
              />
              <Table size="small" aria-label="Timeline">
                <TableBody>
                  {d.events.map((e, i) => (
                    <TableRow key={`${e.at}-${i}`}>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(e.at)}</TableCell>
                      <TableCell>{describeEvent(e)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Stack>
          )}
        </Loaded>
      </DialogContent>
      <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

/** Sessions: each visit, newest first, with its path through the app. */
export function Sessions({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const [open, setOpen] = useState<string | null>(null);
  const state = useApi<SessionsAnswer>(`${analyticsApi(org.slug, 'sessions')}?${query}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Each visit, newest first. Open one to follow it screen by screen." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <Loaded state={state}>
        {(d) => (
          <Card title={d.total > d.sessions.length ? `The newest ${d.sessions.length} of ${d.total.toLocaleString()} sessions` : `${d.total.toLocaleString()} sessions`}>
            {d.sessions.length === 0 ? (
              <Typography variant="body2" color="text.secondary">No sessions in this period.</Typography>
            ) : (
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Started</TableCell><TableCell>Who</TableCell><TableCell>Platform</TableCell>
                    <TableCell align="right">Time</TableCell><TableCell align="right">Screens</TableCell><TableCell align="right">Errors</TableCell><TableCell>Path</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {d.sessions.map((s) => (
                    <TableRow key={s.sessionId} hover>
                      <TableCell><Button size="small" color="inherit" aria-label={`Open the session started ${when(s.startedAt)}`} onClick={() => setOpen(s.sessionId)}>{when(s.startedAt)}</Button></TableCell>
                      <TableCell>{personLabel(s.actor)}</TableCell>
                      <TableCell>{s.platform || '—'}</TableCell>
                      <TableCell align="right">{formatDuration(s.timeMs)}</TableCell>
                      <TableCell align="right">{s.screenViews}</TableCell>
                      <TableCell align="right">{s.errors}</TableCell>
                      <TableCell>{s.entryScreen || '—'} → {s.exitScreen || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        )}
      </Loaded>
      {open && <SessionDialog id={open} onClose={() => setOpen(null)} />}
    </Stack>
  );
}
