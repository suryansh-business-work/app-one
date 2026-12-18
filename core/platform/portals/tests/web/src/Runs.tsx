/** Automated test runs: every run your CI sent, and how they went over time. One run opens with `?run=`. */
import { ModuleDataTable, SectionHeader, usePortal, UrlTabs, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { duration, numberOf, percent, textOf } from './api.ts';
import { Chip, ProjectFilter, To, useLink, useUrl, WithProject } from './common.tsx';
import { RunDetail } from './RunDetail.tsx';
import { RunTrend } from './Trend.tsx';

const CELLS: Record<string, (run: PortalRecord) => React.ReactNode> = {
  status: (run) => <Chip value={textOf(run, 'status')} />,
  commit: (run) => textOf(run, 'commit').slice(0, 10),
  passRate: (run) => percent(numberOf(run, 'passRate')),
  lineCoverage: (run) => percent(numberOf(run, 'lineCoverage')),
  durationMs: (run) => duration(numberOf(run, 'durationMs')),
};
const HEADS: Record<string, string> = { passRate: 'Pass rate', lineCoverage: 'Lines covered', durationMs: 'Took' };
const columns = (all: DataColumn<PortalRecord>[]) => all.map((c) => ({ ...c, header: HEADS[c.field] ?? c.header, render: CELLS[c.field] ?? c.render }));

function List() {
  const { definition } = usePortal();
  const url = useUrl();
  const project = url.get('project');
  return (
    <ModuleDataTable
      module={definition.modules.find((m) => m.id === 'test-runs')!} tableId="tests.runs" columns={columns}
      externalFilters={project ? [{ field: 'project', op: 'eq', value: project }] : []}
      toolbarActions={<ProjectFilter />} onRowClick={(run) => url.set({ run: run.id })} emptyText="No runs here yet. Connect your CI to send results."
    />
  );
}

export function Runs({ title }: Readonly<{ title: string }>) {
  const run = useUrl().get('run');
  const link = useLink();
  if (run) return <RunDetail key={run} id={run} />;
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="What your CI reported: unit, integration, end-to-end, performance and any other kind of run." actions={<To href={link('ci')}>Connect your CI</To>} />
      <UrlTabs
        label="Test runs"
        items={[
          { value: 'runs', label: 'All runs', content: <List /> },
          {
            value: 'trend', label: 'Trend',
            content: <WithProject>{(project, picker) => <Stack spacing={1.5}>{picker}<RunTrend project={project.id} /></Stack>}</WithProject>,
          },
        ]}
      />
    </Stack>
  );
}
