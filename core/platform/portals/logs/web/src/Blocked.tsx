/**
 * Blocked requests: what the rate limits of the portals refused in the last 24 hours, kept fresh while the page is
 * open, above the list of every one of them.
 */
import { Card, DayBars, formatDateTime, formatValue, ModuleSection, Problem, SectionHeader, Stat, useApi, usePolling, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { blockedPath, type BlockedStats, type Named } from './api.ts';
import { SimpleTable } from './Monitoring.tsx';

const REFRESH = 30_000;
const n = (value: number) => formatValue(value, 'number');
const TOPS: Array<[key: 'rules' | 'callers' | 'portals', title: string, head: string]> = [
  ['rules', 'Rules that stop most', 'Rule'], ['callers', 'Who was stopped most', 'Who'], ['portals', 'Where', 'Portal'],
];

function Figures({ stats }: Readonly<{ stats: BlockedStats }>) {
  const rows = (list: Named[]) => list.map((one) => [one.name, n(one.count)]);
  return (
    <Stack spacing={1.5}>
      <Card title="Last 24 hours">
        <Stack spacing={2}>
          <Stack direction="row" spacing={3}>
            <Stat label="Refused" value={n(stats.refused)} />
            <Stat label="Only watched" value={n(stats.watched)} />
          </Stack>
          <DayBars
            label="Refused per hour"
            bars={stats.hours.map((h) => ({
              key: h.at, text: `${formatDateTime(h.at)}: ${h.refused} refused, ${h.watched} only watched`,
              parts: [{ value: h.refused, color: 'error.main' }, { value: h.watched, color: 'warning.main' }],
            }))}
          />
        </Stack>
      </Card>
      {stats.refused + stats.watched > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 1.5 }}>
          {TOPS.map(([key, title, head]) => (
            <Card key={key} title={title}><SimpleTable label={title} head={[head, 'Times']} rows={rows(stats[key])} empty="Nobody yet." /></Card>
          ))}
        </Box>
      )}
    </Stack>
  );
}

export function BlockedRequests({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const stats = useApi<BlockedStats>(blockedPath(org.slug));
  usePolling(stats.reload, { intervalMs: REFRESH });
  const module = definition.modules.find((m) => m.id === 'blocked-requests')!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Requests the rate limits of DashApp refused. The platform team writes the rules in the Tech portal." />
      {stats.error && <Problem error={stats.error} retry={stats.reload} />}
      {stats.data && <Figures stats={stats.data} />}
      <ModuleSection module={module} title="Every one of them" />
    </Stack>
  );
}
