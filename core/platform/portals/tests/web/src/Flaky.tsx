/** Tests that sometimes pass and sometimes fail: how often, why they count as flaky, and their newest results. */
import { DataTable, Loading, orgApi, Problem, SectionHeader, useApi, useChoices, usePortal, withQuery } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { percent, type FlakyAnswer, type FlakyRow } from './api.ts';
import { WithProject } from './common.tsx';
import { HistoryDrawer } from './History.tsx';
import { RunFilters, useRunChoices } from './Trend.tsx';

const COLOR: Record<string, string> = { passed: 'success.main', failed: 'error.main' };
const word = (r: FlakyRow['recent'][number]) => (r.flaky ? 'passed on a retry' : r.status);

/** The newest results as small squares, oldest first. */
function Recent({ row }: Readonly<{ row: FlakyRow }>) {
  return (
    <Stack direction="row" spacing={0.25} role="img" aria-label={`Newest results: ${row.recent.map(word).join(', ')}`}>
      {row.recent.map((r) => <Box key={r.run} title={word(r)} sx={{ width: 10, height: 16, borderRadius: 0.5, bgcolor: r.flaky ? 'warning.main' : COLOR[r.status] ?? 'text.disabled' }} />)}
    </Stack>
  );
}

/** Why it counts as flaky, in words. */
export function reasons(row: FlakyRow): string {
  const said = [
    row.retries > 0 && `passed only on a retry ${row.retries}x`,
    row.mixed > 0 && `passed and failed on the same commit ${row.mixed}x`,
    row.flips > 0 && `changed result ${row.flips}x`,
  ].filter(Boolean).join(', ');
  return said.charAt(0).toUpperCase() + said.slice(1);
}

function List({ project, picker }: Readonly<{ project: string; picker: ReactNode }>) {
  const { org } = usePortal();
  const kinds = useChoices('test-runs', 'kind');
  const [kind, setKind] = useState('');
  const [branch, setBranch] = useState('');
  const [open, setOpen] = useState<FlakyRow | null>(null);
  const choices = useRunChoices(project);
  const { data, error, reload } = useApi<FlakyAnswer>(withQuery(`${orgApi(org.slug)}/flaky`, new URLSearchParams({ project, kind, branch }).toString()));
  return (
    <>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        {picker}
        {choices.data && <RunFilters choices={choices.data} kind={kind} branch={branch} onKind={setKind} onBranch={setBranch} allKinds="All kinds" />}
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <>
          <Typography variant="body2" color="text.secondary">Read from the newest {data.runs} runs.</Typography>
          <DataTable
            tableId="tests.flaky" ariaLabel="Flaky tests" savedViews={false} rows={data.items} getRowId={(r) => r.key} rowLabel={(r) => r.name} onRowClick={setOpen}
            emptyText="No flaky tests: every test keeps its result until the code changes."
            columns={[
              { field: 'name', header: 'Test' },
              { field: 'suite', header: 'Suite' },
              { field: 'kind', header: 'Kind', render: (r) => kinds.label(r.kind) },
              { field: 'failureRate', header: 'Fails', type: 'number', align: 'right', render: (r) => percent(r.failureRate) },
              { field: 'runs', header: 'Runs', type: 'number', align: 'right' },
              { field: 'why', header: 'Why', value: reasons, sortable: false },
              { field: 'recent', header: 'Newest results', render: (r) => <Recent row={r} />, sortable: false, filterable: false, exportable: false },
            ]}
          />
        </>
      )}
      {open && <HistoryDrawer project={project} test={open.key} name={open.name} onClose={() => setOpen(null)} />}
    </>
  );
}

export function Flaky({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Tests whose result changes without the code changing. Fix or remove them first: they hide real failures." />
      <WithProject>{(project, picker) => <List key={project.id} project={project.id} picker={picker} />}</WithProject>
    </Stack>
  );
}
