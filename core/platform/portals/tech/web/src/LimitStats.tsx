/** What the limiter did in the last 24 hours: requests and refusals per hour, and who asks most. */
import { Card, DayBars, formatDateTime } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import type { LimitStats } from './api.ts';
import { percent, Rows, Stats } from './common.tsx';

export function Last24Hours({ stats }: Readonly<{ stats: LimitStats }>) {
  const { total } = stats;
  const share = total.requests === 0 ? null : (total.refused / total.requests) * 100;
  return (
    <Card title="Last 24 hours">
      <Stack spacing={2}>
        {total.requests === 0 && <Alert severity="info">No server has asked the limiter yet. Make a key that may ask it under API keys, and have your server call it before it answers.</Alert>}
        <Stats items={[['Requests', total.requests], ['Refused', total.refused], ['Share refused', percent(share)], ['Over a watching limit', total.watched]]} />
        <DayBars
          label="Requests per hour"
          bars={stats.hours.map((h) => ({
            key: h.at, text: `${formatDateTime(h.at)}: ${h.requests} requests, ${h.refused} refused`,
            parts: [{ value: h.requests - h.refused, color: 'info.main' }, { value: h.refused, color: 'error.main' }],
          }))}
        />
        <Rows
          label="Busiest callers" head={['Caller', 'Requests', 'Refused']} empty="Nobody yet."
          rows={stats.callers.map((c) => ({ key: c.name, cells: [c.name, c.requests, c.refused] }))}
        />
      </Stack>
    </Card>
  );
}
