/** How fast each address of a project's API answers and how often it fails, from the newest load test that measured it. */
import { DataTable, Empty, formatDateTime, Loading, orgApi, Problem, SectionHeader, StatTile, useApi, usePortal, withQuery } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { change, duration, percent, type Brief, type SpeedAnswer, type SpeedRow } from './api.ts';
import { To, useLink, WithProject } from './common.tsx';
import { endpointColumns, errorRate } from './Figures.tsx';
import { RunFilters, useRunChoices } from './Trend.tsx';

/** How much longer 95% of the calls take than in the run before; null when one of them did not say. */
export function slower(row: SpeedRow): number | null {
  const before = row.before?.p95Ms ?? null;
  return row.p95Ms === null || before === null ? null : row.p95Ms - before;
}

/** A row to look at: many errors are bad, half as slow again as before is a warning. */
export function tone(row: SpeedRow): 'bad' | 'warn' | undefined {
  if (errorRate(row) >= 1) return 'bad';
  const more = slower(row) ?? 0;
  return more >= 100 && more * 3 >= Number(row.p95Ms) ? 'warn' : undefined;
}

function RunLink({ run }: Readonly<{ run: Brief }>) {
  const link = useLink();
  return <><To inText href={link('runs', { run: run.id })}>{run.title}</To>, {formatDateTime(run.at)}</>;
}

function Measured({ run, data }: Readonly<{ run: Brief; data: SpeedAnswer }>) {
  const sum = (of: (e: SpeedRow) => number) => data.items.reduce((all, e) => all + of(e), 0);
  const calls = sum((e) => e.count);
  const total = { name: '', count: calls, errors: sum((e) => e.errors), p50Ms: null, p95Ms: null, p99Ms: null };
  return (
    <>
      <Typography variant="body2" component="div">
        Measured by <RunLink run={run} />{data.before ? <>, beside <RunLink run={data.before} />.</> : '. There is no earlier run to compare it with.'}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>
        <StatTile label="Addresses" value={data.items.length} />
        <StatTile label="Calls" value={calls} />
        <StatTile label="Failed calls" value={percent(errorRate(total))} />
        <StatTile label="Slowest" value={duration(data.items[0]?.p95Ms)} hint={data.items[0]?.name} />
      </Box>
      <DataTable
        tableId="tests.speed" ariaLabel="Speed of each address" savedViews={false} rows={data.items} getRowId={(e) => e.name} rowTone={tone} defaultSort={{ field: 'p95Ms', dir: 'desc' }}
        columns={[...endpointColumns<SpeedRow>(), { field: 'change', header: 'Than before', type: 'number', align: 'right', value: slower, render: (e) => change(slower(e), duration) }]}
      />
    </>
  );
}

function Filled({ project, picker }: Readonly<{ project: string; picker: ReactNode }>) {
  const { org } = usePortal();
  const link = useLink();
  const [kind, setKind] = useState('');
  const [branch, setBranch] = useState('');
  const choices = useRunChoices(project);
  const { data, error, reload } = useApi<SpeedAnswer>(withQuery(`${orgApi(org.slug)}/speed`, new URLSearchParams({ project, kind, branch }).toString()));
  return (
    <>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        {picker}
        {choices.data && <RunFilters choices={choices.data} kind={kind} branch={branch} onKind={setKind} onBranch={setBranch} allKinds="All kinds" />}
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && !data.run && (
        <Empty>No run measured the addresses of an API yet. Let your load test send them under &quot;endpoints&quot;: see <To inText href={link('ci', { selectedtab: 'format' })}>Connect your CI</To>.</Empty>
      )}
      {data?.run && <Measured run={data.run} data={data} />}
    </>
  );
}

export function Speed({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Calls, errors and response times of every address, from the newest load test." />
      <WithProject>{(project, picker) => <Filled key={project.id} project={project.id} picker={picker} />}</WithProject>
    </Stack>
  );
}
