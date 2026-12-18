import { Card, KeyValues, ScrollBox, SectionHeader, TrendChart, useDebounced, usePortal, useApi } from '@dashapp/platform-ui';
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
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type ProfileAnswer, type UsersAnswer } from './api.ts';
import { formatDuration, personLabel, when } from './format.ts';
import { PeriodBar, usePeriod, viewerOffset } from './Period.tsx';
import { describeEvent } from './Sessions.tsx';
import { Loaded, Truncated } from './Shared.tsx';

export function Profile({ actor, onClose }: Readonly<{ actor: string; onClose: () => void }>) {
  const { org } = usePortal();
  const state = useApi<ProfileAnswer>(`${analyticsApi(org.slug, `users/${encodeURIComponent(actor)}`)}?offset=${viewerOffset()}`);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="profile-title">
      <DialogTitle id="profile-title">{personLabel(actor)}</DialogTitle>
      <DialogContent dividers>
        <Loaded state={state}>
          {(d) => (
            <Stack spacing={2}>
              <KeyValues
                columns={3}
                items={[
                  ['Today', formatDuration(d.appTime.todayMs)],
                  ['This month', formatDuration(d.appTime.thisMonthMs)],
                  ['In all', formatDuration(d.appTime.lifetimeMs)],
                  ['Sessions', d.appTime.lifetimeSessions.toLocaleString()],
                  ['Active days', d.appTime.lifetimeActiveDays.toLocaleString()],
                  ['First seen', d.appTime.firstDay ?? '—'],
                ]}
              />
              <TrendChart title="Daily time (minutes)" labels={d.appTime.daily.map((x) => x.date)} series={[{ key: 't', label: 'Minutes', data: d.appTime.daily.map((x) => Math.round(x.timeMs / 6000) / 10) }]} />
              <Card title="Latest events">
                <ScrollBox label="Latest events">
                  <Table size="small" aria-label="Latest events">
                    <TableBody>
                      {d.events.map((e, i) => (
                        <TableRow key={`${e.at}-${i}`}><TableCell sx={{ whiteSpace: 'nowrap' }}>{when(e.at)}</TableCell><TableCell>{describeEvent(e)}</TableCell><TableCell>{e.platform}</TableCell></TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              </Card>
            </Stack>
          )}
        </Loaded>
      </DialogContent>
      <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

/** Users: the people and signed-out devices the apps saw, and each one's time and latest steps. */
export function Users({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [open, setOpen] = useState<string | null>(null);
  const state = useApi<UsersAnswer>(`${analyticsApi(org.slug, 'users')}?${query}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="People by the id your app signs them in with; visitors by their device until they sign in." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <TextField size="small" label="Find a person by id" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ maxWidth: 360 }} />
      <Loaded state={state}>
        {(d) => (
          <Stack spacing={2}>
            <Truncated truncated={d.truncated} />
            <Card title={d.total > d.users.length ? `The latest ${d.users.length} of ${d.total.toLocaleString()}` : `${d.total.toLocaleString()} people`}>
              {d.users.length === 0 ? (
                <Typography variant="body2" color="text.secondary">{q ? 'Nobody matches.' : 'Nobody in this period.'}</Typography>
              ) : (
                <ScrollBox label="People">
                  <Table size="small" aria-label="People">
                    <TableHead>
                      <TableRow><TableCell>Who</TableCell><TableCell align="right">Events</TableCell><TableCell align="right">Sessions</TableCell><TableCell>Last seen</TableCell><TableCell>Platform</TableCell></TableRow>
                    </TableHead>
                    <TableBody>
                      {d.users.map((u) => (
                        <TableRow key={u.actor} hover>
                          <TableCell><Button size="small" color="inherit" sx={{ textTransform: 'none' }} onClick={() => setOpen(u.actor)}>{personLabel(u.actor)}</Button></TableCell>
                          <TableCell align="right">{u.events.toLocaleString()}</TableCell>
                          <TableCell align="right">{u.sessions.toLocaleString()}</TableCell>
                          <TableCell>{when(u.lastSeenAt)}</TableCell>
                          <TableCell>{u.lastPlatform || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              )}
            </Card>
          </Stack>
        )}
      </Loaded>
      {open && <Profile actor={open} onClose={() => setOpen(null)} />}
    </Stack>
  );
}
