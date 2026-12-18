import { Card, ScrollBox, SectionHeader, Stat, TrendChart, usePortal, useApi } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { analyticsApi, type TimeSpentAnswer } from './api.ts';
import { formatDuration, personLabel } from './format.ts';
import { PeriodBar, usePeriod } from './Period.tsx';
import { grid, halves, Loaded } from './Shared.tsx';

const BANDS: Record<string, string> = {
  'under-1m': 'Under 1 min',
  '1m-5m': '1–5 min',
  '5m-15m': '5–15 min',
  '15m-30m': '15–30 min',
  '30m-60m': '30–60 min',
  'over-60m': 'Over an hour',
};
const minutes = (ms: number[]) => ms.map((v) => Math.round(v / 6000) / 10);

/** Time spent: how long people keep the apps in front, per day, per person and per platform. */
export function TimeSpent({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const state = useApi<TimeSpentAnswer>(`${analyticsApi(org.slug, 'time-spent')}?${query}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Time the apps were in front, from sessions. Background time is not counted." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <Loaded state={state}>
        {({ timeSpent: t }) => t.sessions === 0 ? (
          <Typography variant="body2" color="text.secondary">No sessions in this period.</Typography>
        ) : (
          <Stack spacing={2}>
            <Box sx={grid}>
              <Stat label="Total time" value={formatDuration(t.totalTimeMs)} hint={`${t.sessions.toLocaleString()} sessions`} />
              <Stat label="Per person" value={formatDuration(t.avgPerUserMs)} hint={`${t.activeUsers.toLocaleString()} people`} />
              <Stat label="Per person per active day" value={formatDuration(t.avgDailyPerUserMs)} />
              <Stat label="Average session" value={formatDuration(t.avgSessionMs)} hint={t.avgDaysActive === null ? undefined : `Active ${t.avgDaysActive} days on average`} />
            </Box>
            <Box sx={halves}>
              <TrendChart title="Time in the apps (minutes)" labels={t.buckets} series={[{ key: 'total', label: 'Total', data: minutes(t.totalSeries) }]} />
              <TrendChart title="Daily time per person (minutes)" labels={t.buckets} series={[{ key: 'avg', label: 'Per person', data: minutes(t.avgDailySeries) }]} />
              <TrendChart title="People by daily time" type="bar" axis="category" labels={t.dailyBands.map((b) => BANDS[b.key] ?? b.key)} series={[{ key: 'days', label: 'Person-days', data: t.dailyBands.map((b) => b.count) }]} />
              <TrendChart title="Time by platform (minutes)" type="doughnut" axis="category" labels={t.platforms.map((p) => p.key || 'Not given')} series={[{ key: 'p', label: 'Minutes', data: minutes(t.platforms.map((p) => p.timeMs)) }]} />
            </Box>
            <Card title="People who spent the most time">
              <ScrollBox label="People who spent the most time">
                <Table size="small" aria-label="People who spent the most time">
                  <TableHead>
                    <TableRow><TableCell>Who</TableCell><TableCell align="right">Total</TableCell><TableCell align="right">Active days</TableCell><TableCell align="right">Per active day</TableCell><TableCell align="right">Sessions</TableCell></TableRow>
                  </TableHead>
                  <TableBody>
                    {t.users.map((u) => (
                      <TableRow key={u.actor}>
                        <TableCell>{personLabel(u.actor)}</TableCell>
                        <TableCell align="right">{formatDuration(u.totalTimeMs)}</TableCell>
                        <TableCell align="right">{u.activeDays}</TableCell>
                        <TableCell align="right">{formatDuration(u.avgDailyMs)}</TableCell>
                        <TableCell align="right">{u.sessions}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
            </Card>
          </Stack>
        )}
      </Loaded>
    </Stack>
  );
}
