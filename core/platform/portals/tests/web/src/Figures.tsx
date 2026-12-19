/** What a load test measured: figures during one run, every address of the API, and the figures over many runs. */
import { DataTable, Empty, Loading, orgApi, Problem, TrendChart, useApi, usePortal, withQuery, type DataColumn } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { duration, percent, type Endpoint, type FiguresAnswer, type Timeline } from './api.ts';

const GRID = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 };

/** "95 s", "12 min 5 s": a moment of a run, short enough for an axis. */
const moment = (seconds: number) => (seconds < 120 ? `${seconds} s` : duration(seconds * 1000));

/** One chart per figure, over the seconds of the run. A run sent in parts shows each part. */
export function Timelines({ items }: Readonly<{ items: readonly Timeline[] }>) {
  return items.map((line) => (
    <Box key={line.part} component="section" aria-label={`During the run: ${line.part}`}>
      {items.length > 1 && <Typography variant="subtitle2" sx={{ mb: 1 }}>{line.part}</Typography>}
      <Box sx={GRID}>
        {Object.entries(line.series).map(([name, data]) => (
          <TrendChart key={name} title={name} description="During the run" axis="category" height={180} labels={line.seconds.map(moment)} series={[{ key: name, label: name, data }]} />
        ))}
      </Box>
    </Box>
  ));
}

/** Failed calls out of all, in percent. */
export const errorRate = (e: Endpoint): number => (e.count > 0 ? (e.errors / e.count) * 100 : 0);

/** The columns of a table of addresses; a page may add its own. */
export function endpointColumns<T extends Endpoint>(): DataColumn<T>[] {
  const time = (field: 'p50Ms' | 'p95Ms' | 'p99Ms', header: string): DataColumn<T> => ({
    field, header, type: 'number', align: 'right', value: (e) => e[field], render: (e) => duration(e[field]),
  });
  return [
    { field: 'name', header: 'Address' },
    { field: 'count', header: 'Calls', type: 'number', align: 'right' },
    { field: 'errorRate', header: 'Errors', type: 'number', align: 'right', value: errorRate, render: (e) => percent(errorRate(e)) },
    time('p50Ms', 'Half are faster than'), time('p95Ms', '95% are faster than'), time('p99Ms', '99% are faster than'),
  ];
}

export function Endpoints({ rows }: Readonly<{ rows: readonly Endpoint[] }>) {
  return (
    <DataTable
      tableId="tests.run-endpoints" ariaLabel="Addresses" savedViews={false} rows={rows} getRowId={(e) => e.name} defaultSort={{ field: 'p95Ms', dir: 'desc' }}
      columns={endpointColumns()}
    />
  );
}

/** Each figure the runs sent, run by run. */
export function FigureTrend({ project, kind, branch, days }: Readonly<{ project: string; kind: string; branch: string; days: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<FiguresAnswer>(withQuery(`${orgApi(org.slug)}/figures`, new URLSearchParams({ project, kind, branch, days }).toString()));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const names = [...new Set(data.items.flatMap((run) => Object.keys(run.metrics)))].sort((a, b) => a.localeCompare(b));
  if (names.length === 0) return <Empty>No run of this choice sent figures of its own. A load test can send its response times under &quot;metrics&quot;.</Empty>;
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle2">Figures the runs sent</Typography>
      <Box sx={GRID}>
        {names.map((name) => {
          const known = data.items.filter((run) => name in run.metrics);
          return (
            <TrendChart
              key={name} title={name} height={180} labels={known.map((run) => run.at.slice(0, 10))}
              series={[{ key: name, label: name, data: known.map((run) => Number(run.metrics[name])) }]}
            />
          );
        })}
      </Box>
    </Stack>
  );
}
