import { Card, ScrollBox, SectionHeader, TrendChart, usePortal, useApi } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type ElementsAnswer, type ScreensAnswer } from './api.ts';
import { formatDuration, formatFigure } from './format.ts';
import { PeriodBar, usePeriod } from './Period.tsx';
import { CountList, halves, Loaded, Truncated } from './Shared.tsx';

/** Screens: how often each is opened, how long people stay, and where they leave. */
export function Screens({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const [selected, setSelected] = useState('');
  const name = selected ? `&name=${encodeURIComponent(selected)}` : '';
  const state = useApi<ScreensAnswer>(`${analyticsApi(org.slug, 'screens')}?${query}${name}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Screens and pages: views, time on screen, entries, exits and bounces." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <Loaded state={state}>
        {(d) => (
          <Stack spacing={2}>
            <Truncated truncated={d.truncated} />
            <Card title="Screens">
              {d.screens.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No screen views in this period. Send a screen_view event with a screenName when a screen opens.</Typography>
              ) : (
                <ScrollBox label="Screens">
                  <Table size="small" aria-label="Screens">
                    <TableHead>
                      <TableRow>
                        <TableCell>Screen</TableCell><TableCell align="right">Views</TableCell><TableCell align="right">People</TableCell>
                        <TableCell align="right">Average time</TableCell><TableCell align="right">Exit rate</TableCell><TableCell align="right">Bounce rate</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {d.screens.map((s) => (
                        <TableRow key={s.screenName} selected={s.screenName === selected}>
                          <TableCell><Button size="small" color="inherit" sx={{ textTransform: 'none' }} onClick={() => setSelected(s.screenName)}>{s.screenName}</Button></TableCell>
                          <TableCell align="right">{s.views.toLocaleString()}</TableCell>
                          <TableCell align="right">{s.uniqueUsers.toLocaleString()}</TableCell>
                          <TableCell align="right">{formatDuration(s.avgTimeMs)}</TableCell>
                          <TableCell align="right">{formatFigure(s.exitRate, 'percent')}</TableCell>
                          <TableCell align="right">{formatFigure(s.bounceRate, 'percent')}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              )}
            </Card>
            {d.detail && (
              <>
                <TrendChart
                  title={d.detail.screenName}
                  description={`${d.detail.views.toLocaleString()} views, ${formatDuration(d.detail.avgTimeMs)} on average`}
                  labels={d.detail.series.buckets}
                  series={[{ key: 'views', label: 'Views', data: d.detail.series.counts }, { key: 'people', label: 'People', data: d.detail.series.people }]}
                />
                <Box sx={halves}>
                  <CountList title="Came from" counts={d.detail.previousScreens} empty="Nobody came from another screen." />
                  <CountList title="Went to" counts={d.detail.nextScreens} empty="Nobody went on to another screen." />
                  <CountList title="Clicked here" counts={d.detail.elements} empty="No clicks on this screen." />
                  <CountList title="Platforms" counts={d.detail.platforms} />
                </Box>
              </>
            )}
          </Stack>
        )}
      </Loaded>
    </Stack>
  );
}

/** Clickstream: what people click, and how often a screen's visitors click each element. */
export function Clickstream({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const state = useApi<ElementsAnswer>(`${analyticsApi(org.slug, 'elements')}?${query}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Buttons and links people click. CTR is clicks per view of the screen the element is on." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <Loaded state={state}>
        {(d) => (
          <Stack spacing={2}>
            <Truncated truncated={d.truncated} />
            <TrendChart title="Clicks" labels={d.series.buckets} series={[{ key: 'clicks', label: 'Clicks', data: d.series.counts }, { key: 'people', label: 'People', data: d.series.people }]} />
            <Card title="Elements">
              {d.elements.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No clicks in this period. Send an element_click event with an elementId or elementName.</Typography>
              ) : (
                <ScrollBox label="Elements">
                  <Table size="small" aria-label="Elements">
                    <TableHead>
                      <TableRow>
                        <TableCell>Element</TableCell><TableCell>Screen</TableCell><TableCell align="right">Clicks</TableCell>
                        <TableCell align="right">People</TableCell><TableCell align="right">Repeat clicks</TableCell><TableCell align="right">CTR</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {d.elements.map((e) => (
                        <TableRow key={`${e.screenName}|${e.key}`}>
                          <TableCell>{e.elementName || e.elementId}{e.elementType && <Typography variant="caption" color="text.secondary"> · {e.elementType}</Typography>}</TableCell>
                          <TableCell>{e.screenName || '—'}</TableCell>
                          <TableCell align="right">{e.clicks.toLocaleString()}</TableCell>
                          <TableCell align="right">{e.uniqueUsers.toLocaleString()}</TableCell>
                          <TableCell align="right">{e.repeatClicks.toLocaleString()}</TableCell>
                          <TableCell align="right">{formatFigure(e.ctr, 'percent')}</TableCell>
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
    </Stack>
  );
}
