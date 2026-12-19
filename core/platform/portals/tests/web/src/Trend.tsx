/** How the runs of one project went over time: pass rate, coverage, duration and number of tests, one kind at a time. */
import { Loading, orgApi, Problem, TrendChart, useApi, useChoices, usePortal, withQuery } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import type { Brief, RunChoices } from './api.ts';
import { SelectField } from './common.tsx';
import { FigureTrend } from './Figures.tsx';

const DAYS = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: 'A year' }];

/** The kind and branch selects of a project's runs. `allKinds` lets the kind be left open. */
export function RunFilters({ choices, kind, branch, onKind, onBranch, allKinds }: Readonly<{
  choices: RunChoices; kind: string; branch: string; onKind: (v: string) => void; onBranch: (v: string) => void; allKinds?: string;
}>) {
  const kinds = useChoices('test-runs', 'kind');
  return (
    <>
      <SelectField label="Kind" width={160} all={allKinds} options={choices.kinds.map((value) => ({ value, label: kinds.label(value) }))} value={kind} onChange={onKind} />
      <SelectField label="Branch" width={200} all="All branches" options={choices.branches.map((value) => ({ value, label: value }))} value={branch} onChange={onBranch} />
    </>
  );
}

/** The branches and kinds a project has runs of. */
export function useRunChoices(project: string) {
  const { org } = usePortal();
  return useApi<RunChoices>(`${orgApi(org.slug)}/run-choices?project=${encodeURIComponent(project)}`);
}

function Charts({ items }: Readonly<{ items: readonly Brief[] }>) {
  const chart = (title: string, key: string, values: (run: Brief) => number | null, format: 'number' | 'percent') => {
    const known = items.filter((run) => values(run) !== null);
    return (
      <TrendChart
        title={title} labels={known.map((run) => run.at.slice(0, 10))} format={format} height={180}
        series={[{ key, label: title, data: known.map((run) => Number(values(run))) }]}
      />
    );
  };
  const share = (value: number | null) => (value === null ? null : value / 100);
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
      {chart('Pass rate', 'passRate', (run) => share(run.passRate), 'percent')}
      {chart('Lines covered', 'coverage', (run) => share(run.lineCoverage), 'percent')}
      {chart('Duration in seconds', 'duration', (run) => Math.round(run.durationMs / 1000), 'number')}
      {chart('Tests', 'total', (run) => run.total, 'number')}
    </Box>
  );
}

function Filled({ project, choices }: Readonly<{ project: string; choices: RunChoices }>) {
  const { org } = usePortal();
  const [kind, setKind] = useState(choices.kinds[0] ?? '');
  const [branch, setBranch] = useState(choices.branches.includes(choices.mainBranch) ? choices.mainBranch : '');
  const [days, setDays] = useState('30');
  const { data, error, reload } = useApi<{ items: Brief[] }>(withQuery(`${orgApi(org.slug)}/trend`, new URLSearchParams({ project, kind, branch, days }).toString()));
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <RunFilters choices={choices} kind={kind} branch={branch} onKind={setKind} onBranch={setBranch} />
        <SelectField label="Period" width={130} options={DAYS} value={days} onChange={setDays} />
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {data ? <Charts items={data.items} /> : !error && <Loading />}
      <FigureTrend project={project} kind={kind} branch={branch} days={days} />
    </Stack>
  );
}

export function RunTrend({ project }: Readonly<{ project: string }>) {
  const { data, error, reload } = useRunChoices(project);
  if (error) return <Problem error={error} retry={reload} />;
  // A new set of choices starts the filters again, so a branch of another project is never asked for.
  return data ? <Filled key={`${project}:${data.kinds.join()}`} project={project} choices={data} /> : <Loading />;
}
