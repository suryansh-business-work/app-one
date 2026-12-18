import { Card, canManage, ChartGrid, Empty, Loading, Problem, SectionHeader, Stat, useApi, usePortal, type ChartSpec } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { at, type Dashboard as Figures_ } from './api.ts';
import { count, Figures, lasted, percent, triggerOf } from './common.tsx';
import { RunRows } from './Runs.tsx';
import { PauseAll } from './Settings.tsx';

/** Every day of the span, also those without runs. */
export function filled(byDay: Figures_['byDay'], days: number, today: Date) {
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - i));
    const label = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return byDay.find((x) => x._id === label) ?? { _id: label, runs: 0, succeeded: 0, failed: 0 };
  });
}

function charts(data: Figures_, days: number): ChartSpec[] {
  const line = filled(data.byDay, days, new Date());
  return [
    {
      id: 'days', title: 'Runs per day', description: 'How they ended', type: 'line', axis: 'date', format: 'number', labels: line.map((d) => d._id),
      series: [{ key: 'ok', label: 'Succeeded', data: line.map((d) => d.succeeded) }, { key: 'failed', label: 'Failed', data: line.map((d) => d.failed) }],
    },
    {
      id: 'workflows', title: 'Busiest workflows', description: 'Runs of each', type: 'bar', axis: 'category', format: 'number',
      labels: data.byWorkflow.map((w) => w.name), series: [{ key: 'runs', label: 'Runs', data: data.byWorkflow.map((w) => w.runs) }],
    },
    {
      id: 'triggers', title: 'What starts them', description: 'Runs by how they started', type: 'doughnut', axis: 'category', format: 'number',
      labels: data.byTrigger.map((t) => triggerOf(t._id)), series: [{ key: 'runs', label: 'Runs', data: data.byTrigger.map((t) => t.runs) }],
    },
  ];
}

/** How the organization's workflows did. */
export function Dashboard({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const [days, setDays] = useState(30);
  const { data, error, reload } = useApi<Figures_>(at(org.slug, `flow-dashboard?days=${days}&offset=${-new Date().getTimezoneOffset()}`));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="What your workflows did, and what needs you."
        actions={(
          <TextField select size="small" label="Over" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ width: 130 }}>
            {[7, 30, 90].map((d) => <MenuItem key={d} value={d}>{`${d} days`}</MenuItem>)}
          </TextField>
        )}
      />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          {data.paused && <PauseAll org={org.slug} paused by={data.pausedBy} since={data.pausedAt} may={canManage(session, org)} onChanged={reload} />}
          <Figures>
            <Stat label="Live workflows" value={count(data.live)} />
            <Stat label="Runs" value={count(data.runs)} hint={`${count(data.open)} not ended`} />
            <Stat label="Succeeded" value={percent(data.succeeded, data.succeeded + data.failed)} hint={`${count(data.failed)} failed`} />
            <Stat label="Average time" value={lasted(data.seconds)} />
            <Stat label="Records changed" value={count(data.changes)} />
            <Stat label="AI tokens" value={count(data.tokens)} />
            <Stat label="Waiting for a person" value={<Button component={RouterLink} to={`/o/${org.slug}/approvals`} size="small" color="inherit" sx={{ px: 1, ml: -1, minWidth: 44, justifyContent: 'flex-start', fontSize: 'inherit' }}>{count(data.approvals)}</Button>} />
          </Figures>
          <ChartGrid charts={charts(data, days)} />
          <Card title="Latest failures">
            {data.failures.length === 0 ? <Empty>Nothing failed.</Empty> : <RunRows rows={data.failures} org={org.slug} label="Latest failures" withName />}
          </Card>
        </>
      )}
    </Stack>
  );
}
