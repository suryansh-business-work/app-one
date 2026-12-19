/** The campaign dashboard: the figures of a range next to the one before, what runs and what needs a look. */
import { Card, Empty, formatDateTime, formatMoney, Stat, TrendChart, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { addDays, Loading, Problem, Status, today } from '../common.tsx';
import { dashboardPath, type CampaignCard, type Dashboard as Data } from './api.ts';
import { channelName, percent } from './parts.tsx';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const grid = { display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } };

/** "+12 from the days before". */
export const change = (now: number, was: number, unit = ''): string => {
  const d = Math.round((now - was) * 10) / 10;
  return d === 0 ? 'Same as the days before' : `${d > 0 ? '+' : ''}${d}${unit} from the days before`;
};

export function Dashboard({ onOpen }: Readonly<{ onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const [days, setDays] = useState(30);
  const to = today();
  const board = useApi<Data>(dashboardPath(org.slug, addDays(to, 1 - days), to));
  const d = board.data;
  return (
    <Stack spacing={2}>
      <TextField select label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} size="small" sx={{ width: 180 }}>
        {[7, 30, 90].map((n) => <MenuItem key={n} value={n}>Last {n} days</MenuItem>)}
      </TextField>
      {board.error && <Problem error={board.error} retry={board.reload} />}
      {!d && board.loading && <Loading />}
      {d && (
        <>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(3, 1fr)' } }}>
            <Stat label="People reached" value={d.totals.reached} hint={change(d.totals.reached, d.previous.reached)} />
            <Stat label="Open rate" value={percent(d.totals.openRate)} hint={change(d.totals.openRate, d.previous.openRate, ' points')} />
            <Stat label="Click rate" value={percent(d.totals.clickRate)} hint={change(d.totals.clickRate, d.previous.clickRate, ' points')} />
            <Stat label="Results" value={d.totals.converted} hint="People who bought something or became a lead" />
            <Stat label="Revenue" value={formatMoney(d.totals.revenue)} hint={`${formatMoney(d.previous.revenue)} in the days before`} />
            <Stat label="Unsubscribed" value={d.totals.unsubscribed} hint={`${d.totals.failed} messages failed`} />
          </Box>
          <Box sx={grid}>
            <Cards title="Needs a look" items={d.attention} empty="Nothing is paused, failed or waiting for approval." onOpen={onOpen} />
            <Cards title="Running now" items={d.running} empty="No campaign is running." onOpen={onOpen} />
            <Cards title="Coming up" items={d.upcoming} empty="Nothing is scheduled." onOpen={onOpen} />
            <Cards title="Drafts" items={d.drafts} empty="No drafts." onOpen={onOpen} />
          </Box>
          {d.totals.reached === 0 ? <Empty>No campaign reached anyone in these days.</Empty> : (
            <>
              <TrendChart
                title="People reached, day by day"
                labels={d.days.map((x) => x.day)}
                series={[
                  { key: 'reached', label: 'Reached', data: d.days.map((x) => x.reached) },
                  { key: 'opened', label: 'Opened', data: d.days.map((x) => x.opened) },
                  { key: 'clicked', label: 'Clicked', data: d.days.map((x) => x.clicked) },
                ]}
              />
              <Box sx={grid}>
                <Card title="Best campaigns">
                  <List dense disablePadding>
                    {d.best.map((b) => (
                      <ListItem key={b.id} disablePadding>
                        <ListItemButton onClick={() => onOpen(b.id)}>
                          <ListItemText primary={b.name} secondary={`${channelName(b.channel)} · ${b.reached} reached · ${percent(b.openRate)} opened · ${percent(b.clickRate)} clicked${b.revenue > 0 ? ` · ${formatMoney(b.revenue)}` : ''}`} />
                        </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                </Card>
                <Card title="By channel">
                  {d.channels.map((c) => (
                    <Typography key={c.channel} variant="body2">{channelName(c.channel)}: {c.reached} reached, {percent(c.openRate)} opened, {percent(c.clickRate)} clicked</Typography>
                  ))}
                </Card>
              </Box>
              <Heat rows={d.heat} />
            </>
          )}
        </>
      )}
    </Stack>
  );
}

function Cards({ title, items, empty, onOpen }: Readonly<{ title: string; items: CampaignCard[]; empty: string; onOpen: (id: string) => void }>) {
  return (
    <Card title={title}>
      {items.length === 0 && <Typography variant="body2" color="text.secondary">{empty}</Typography>}
      <List dense disablePadding>
        {items.map((c) => (
          <ListItem key={c.id} disablePadding>
            <ListItemButton onClick={() => onOpen(c.id)}>
              <ListItemText primary={c.name} secondary={c.error ?? (c.scheduledAt ? `${channelName(c.channel)} · ${formatDateTime(c.scheduledAt)}` : channelName(c.channel))} />
              <Status value={c.status} />
            </ListItemButton>
          </ListItem>
        ))}
      </List>
    </Card>
  );
}

/** When people open and click: a darker cell is a busier hour; the busiest one is also said in words. */
function Heat({ rows }: Readonly<{ rows: number[][] }>) {
  const top = Math.max(...rows.flat());
  if (top === 0) return null;
  const day = rows.findIndex((r) => r.includes(top));
  const hour = rows[day]!.indexOf(top);
  return (
    <Card title="When people open and click">
      <Typography variant="body2" sx={{ mb: 1 }}>Busiest: {WEEKDAYS[day]} at {hour}:00.</Typography>
      <Box sx={{ overflowX: 'auto' }}>
        <Box component="table" aria-label="Opens and clicks by weekday and hour" sx={{ borderSpacing: 2, minWidth: 560, width: '100%', '& th': { fontSize: 13, fontWeight: 400, textAlign: 'left' } }}>
          <thead>
            <tr><th /><>{rows[0]!.map((_, h) => <th key={h} scope="col">{h % 6 === 0 ? `${h}:00` : ''}</th>)}</></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={WEEKDAYS[i]}>
                <th scope="row">{WEEKDAYS[i]!.slice(0, 3)}</th>
                {r.map((n, h) => (
                  <Box
                    key={h}
                    component="td"
                    title={`${WEEKDAYS[i]} ${h}:00, ${n}`}
                    sx={{ height: 18, borderRadius: 0.5, bgcolor: n === 0 ? 'action.hover' : `color-mix(in srgb, var(--dash-success) ${Math.round(20 + (n / top) * 80)}%, transparent)` }}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
    </Card>
  );
}
