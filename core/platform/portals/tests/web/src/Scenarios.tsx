/** Every automated test with its last result: which journeys are checked, by suite, and which manual case says the same. */
import {
  Card, DataTable, DetailDrawer, formatDateTime, KeyValues, Loading, orgApi, Problem, SectionHeader, StatTile, useApi, useChoices, usePortal, withQuery,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { duration, type RunChoices, type Scenario, type ScenarioAnswer, type TestLink, type TestStep } from './api.ts';
import { BugChip, Chip, To, useLink, WithProject } from './common.tsx';
import { RunFilters, useRunChoices } from './Trend.tsx';

/** What a test did, in order. */
export function TestSteps({ steps }: Readonly<{ steps: readonly TestStep[] }>) {
  return (
    <Box component="ol" aria-label="Steps" sx={{ m: 0, pl: 2.5 }}>
      {steps.map((step, i) => (
        // Two steps may say the same: only the place tells them apart.
        <Box component="li" key={i} sx={{ py: 0.25 }}>{step.name} {step.status && <Chip value={step.status} />}</Box>
      ))}
    </Box>
  );
}

/** The video, screenshots or trace of a test, kept by the CI. */
export function TestLinks({ links }: Readonly<{ links: readonly TestLink[] }>) {
  return (
    <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
      {links.map((l) => <Link key={l.url} href={l.url} target="_blank" rel="noreferrer" variant="body2" sx={{ py: 0.25 }}>{l.label}</Link>)}
    </Stack>
  );
}

function One({ row, onClose }: Readonly<{ row: Scenario; onClose: () => void }>) {
  const link = useLink();
  const kinds = useChoices('test-runs', 'kind');
  return (
    <DetailDrawer open title={row.name} subtitle={row.suite} onClose={onClose}>
      <Stack spacing={2}>
        <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}><Chip value={row.status} />{row.bug && <BugChip bug={row.bug} />}</Stack>
        {row.message && <Typography variant="body2" color="error" sx={{ overflowWrap: 'anywhere' }}>{row.message}</Typography>}
        <KeyValues items={[
          ['Last run', <To key="run" href={link('runs', { run: row.run })}>{formatDateTime(row.at)}</To>],
          ['Failed', `${row.failed} of ${row.runs}`], ['Took', duration(row.durationMs)], ['Kind', kinds.label(row.kind)], ['File', row.file],
          ['Manual case', row.case && <To key="case" href={link('cases', { case: row.case.id })}>{row.case.title}</To>],
        ]} />
        {row.steps.length > 0 && <Card title="Steps"><TestSteps steps={row.steps} /></Card>}
        {row.links.length > 0 && <Card title="From the CI"><TestLinks links={row.links} /></Card>}
      </Stack>
    </DetailDrawer>
  );
}

function Listed({ data }: Readonly<{ data: ScenarioAnswer }>) {
  const link = useLink();
  const kinds = useChoices('test-runs', 'kind');
  const [open, setOpen] = useState<Scenario | null>(null);
  const count = (status: string) => data.items.filter((r) => r.status === status).length;
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>
        <StatTile label="Scenarios" value={data.items.length} hint={`Suites: ${new Set(data.items.map((r) => r.suite)).size}`} />
        <StatTile label="Passing" value={count('passed')} />
        <StatTile label="Failing" value={count('failed')} />
        <StatTile label="Skipped" value={count('skipped')} />
        <StatTile label="Also a manual case" value={data.items.filter((r) => r.case).length} />
      </Box>
      {data.more && <Typography variant="body2" color="text.secondary">There are more than these. Choose a kind or a branch to see fewer.</Typography>}
      <DataTable
        tableId="tests.scenarios" ariaLabel="Scenarios" savedViews={false} rows={data.items} getRowId={(r) => r.key} rowLabel={(r) => r.name} onRowClick={setOpen}
        rowTone={(r) => (r.status === 'failed' ? 'bad' : undefined)} emptyText="No run of this choice has tests. Let your CI send its results."
        columns={[
          { field: 'suite', header: 'Suite', value: (r) => r.suite || 'No suite' },
          { field: 'name', header: 'Scenario' },
          { field: 'kind', header: 'Kind', value: (r) => kinds.label(r.kind) },
          { field: 'status', header: 'Last result', render: (r) => <Chip value={r.status} /> },
          { field: 'at', header: 'Last run', type: 'datetime' },
          { field: 'failed', header: 'Failed', type: 'number', align: 'right', render: (r) => `${r.failed} of ${r.runs}` },
          { field: 'durationMs', header: 'Took', type: 'number', align: 'right', render: (r) => duration(r.durationMs) },
          { field: 'case', header: 'Manual case', value: (r) => r.case?.title },
        ]}
      />
      {data.lost.length > 0 && (
        <Card title="Cases whose automated test never ran">
          <Typography variant="body2" color="text.secondary">These cases name an automated test that no run of this choice has. The name may have changed.</Typography>
          <Box component="ul" aria-label="Cases without a run" sx={{ m: 0, mt: 1, pl: 2.5, '& li': { py: 0.25 } }}>
            {data.lost.map((l) => <li key={l.test}><To href={link('cases', { case: l.case.id })}>{l.case.title}</To>: {l.test}</li>)}
          </Box>
        </Card>
      )}
      {open && <One row={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function Filled({ project, choices, picker }: Readonly<{ project: string; choices: RunChoices; picker: ReactNode }>) {
  const { org } = usePortal();
  const [kind, setKind] = useState(choices.kinds.includes('e2e') ? 'e2e' : '');
  const [branch, setBranch] = useState('');
  const { data, error, reload } = useApi<ScenarioAnswer>(withQuery(`${orgApi(org.slug)}/scenarios`, new URLSearchParams({ project, kind, branch }).toString()));
  return (
    <>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        {picker}
        <RunFilters choices={choices} kind={kind} branch={branch} onKind={setKind} onBranch={setBranch} allKinds="All kinds" />
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && <Listed data={data} />}
    </>
  );
}

function OfProject({ id, picker }: Readonly<{ id: string; picker: ReactNode }>) {
  const { data, error, reload } = useRunChoices(id);
  if (error) return <Problem error={error} retry={reload} />;
  return data ? <Filled project={id} choices={data} picker={picker} /> : <Loading />;
}

export function Scenarios({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="What your automated tests check, with the last result of each." />
      <WithProject>{(project, picker) => <OfProject key={project.id} id={project.id} picker={picker} />}</WithProject>
    </Stack>
  );
}
