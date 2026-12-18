import { Card, ScrollBox, SectionHeader, TrendChart, usePortal, useApi } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type EventsAnswer } from './api.ts';
import { personLabel, when } from './format.ts';
import { PeriodBar, usePeriod } from './Period.tsx';
import { halves, Loaded, Truncated } from './Shared.tsx';

/** Events: every event name the apps sent, how often and by how many people; one name's trend and latest sends. */
export function Events({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('');
  const name = selected ? `&name=${encodeURIComponent(selected)}` : '';
  const state = useApi<EventsAnswer>(`${analyticsApi(org.slug, 'events')}?${query}${name}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every event your apps send, by name." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <Loaded state={state}>
        {(d) => {
          const rows = d.events.filter((e) => e.name.includes(filter.trim().toLowerCase()));
          return (
            <Stack spacing={2}>
              <Truncated truncated={d.truncated} />
              <Box sx={halves}>
                <Card title="Event names" action={<TextField size="small" label="Find an event" value={filter} onChange={(e) => setFilter(e.target.value)} />}>
                  {rows.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">{d.events.length === 0 ? 'No events in this period.' : 'No event matches.'}</Typography>
                  ) : (
                    <ScrollBox label="Event names">
                      <Table size="small" aria-label="Event names">
                        <TableHead>
                          <TableRow>
                            <TableCell>Event</TableCell>
                            <TableCell align="right">Count</TableCell>
                            <TableCell align="right">People</TableCell>
                            <TableCell>Last sent</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {rows.map((e) => (
                            <TableRow key={e.name} selected={e.name === selected}>
                              <TableCell><Button size="small" color="inherit" onClick={() => setSelected(e.name)} sx={{ textTransform: 'none' }}>{e.name}</Button></TableCell>
                              <TableCell align="right">{e.count.toLocaleString()}</TableCell>
                              <TableCell align="right">{e.people.toLocaleString()}</TableCell>
                              <TableCell>{when(e.lastAt)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </ScrollBox>
                  )}
                </Card>
                {d.series ? (
                  <TrendChart
                    title={selected}
                    description="Sends and the people who sent them"
                    labels={d.series.buckets}
                    series={[{ key: 'count', label: 'Sends', data: d.series.counts }, { key: 'people', label: 'People', data: d.series.people }]}
                  />
                ) : (
                  <Card title="Trend"><Typography variant="body2" color="text.secondary">Choose an event to see its trend and latest sends.</Typography></Card>
                )}
              </Box>
              {d.recent.length > 0 && (
                <Card title={`Latest ${selected}`}>
                  <ScrollBox label={`Latest ${selected}`}>
                    <Table size="small" aria-label={`Latest ${selected}`}>
                      <TableHead>
                        <TableRow><TableCell>When</TableCell><TableCell>Who</TableCell><TableCell>Platform</TableCell><TableCell>Screen</TableCell><TableCell>Session</TableCell></TableRow>
                      </TableHead>
                      <TableBody>
                        {d.recent.map((e, i) => (
                          <TableRow key={`${e.sessionId}-${e.at}-${i}`}>
                            <TableCell>{when(e.at)}</TableCell>
                            <TableCell>{personLabel(e.actor)}</TableCell>
                            <TableCell>{e.platform || '—'}</TableCell>
                            <TableCell>{e.screenName || '—'}</TableCell>
                            <TableCell sx={{ fontFamily: 'monospace' }}>{e.sessionId}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollBox>
                </Card>
              )}
            </Stack>
          );
        }}
      </Loaded>
    </Stack>
  );
}
