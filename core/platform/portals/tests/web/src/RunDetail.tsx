/** One automated run: its tests with their messages, what changed since another run, suites, coverage and metrics. */
import {
  ActionButton, canManage, Card, CodeBlock, DataTable, DetailHero, DetailPage, Empty, formatDateTime, KeyValues, Loading, orgApi, Problem, request, StatTile,
  useApi, useChoices, useConfirm, useDebounced, usePortal, withQuery,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Pagination from '@mui/material/Pagination';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  change, duration, numberOf, percent, textOf, type Brief, type Comparison, type DiffPart, type DiffPartId, type RunDetailAnswer, type TestPage, type TestRow,
} from './api.ts';
import { BugChip, BugDialog, Chip, SelectField, useAct, useLink, useUrl } from './common.tsx';
import { Endpoints, Timelines } from './Figures.tsx';
import { HistoryDrawer } from './History.tsx';
import { TestLinks, TestSteps } from './Scenarios.tsx';

const STATUSES = [{ value: 'failed', label: 'Failed' }, { value: 'flaky', label: 'Passed on a retry' }, { value: 'passed', label: 'Passed' }, { value: 'skipped', label: 'Skipped' }];
const SORTS = [{ value: '', label: 'Failed first' }, { value: 'slowest', label: 'Slowest first' }];

/** What the CI told of one test besides its result. */
function More({ test }: Readonly<{ test: TestRow }>) {
  const { steps = [], details } = test;
  return (
    <Stack spacing={1}>
      {steps.length > 0 && <TestSteps steps={steps} />}
      {details && <CodeBlock label="Details" text={details} />}
    </Stack>
  );
}

function Test({ test, onHistory, onBug }: Readonly<{ test: TestRow; onHistory: () => void; onBug: () => void }>) {
  const [open, setOpen] = useState(false);
  return (
    <Box component="li" aria-label={test.name} sx={{ borderBottom: 1, borderColor: 'divider', py: 1 }}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Chip value={test.status} />
        <Box sx={{ flexGrow: 1, minWidth: 200 }}>
          <Link component="button" onClick={onHistory} sx={{ textAlign: 'left', overflowWrap: 'anywhere' }}>{test.name}</Link>
          <Typography variant="caption" color="text.secondary" component="div">{[test.suite, test.flaky && 'Passed only on a retry'].filter(Boolean).join(' · ')}</Typography>
        </Box>
        <Typography variant="body2" color="text.secondary">{duration(test.durationMs)}</Typography>
        {test.bug && <BugChip bug={test.bug} />}
        {test.status === 'failed' && !test.bug && <Button color="inherit" variant="outlined" onClick={onBug}>Raise bug</Button>}
      </Stack>
      {test.message && <Typography variant="body2" color="error" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>{test.message}</Typography>}
      {test.links && test.links.length > 0 && <TestLinks links={test.links} />}
      {(test.details || test.steps?.length) && <Button color="inherit" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide details' : 'Show details'}</Button>}
      {open && <More test={test} />}
    </Box>
  );
}

function Tests({ id, project }: Readonly<{ id: string; project: string }>) {
  const { org } = usePortal();
  const [view, setView] = useState({ status: '', q: '', sort: '', page: 1 });
  const [bug, setBug] = useState<TestRow | null>(null);
  const [history, setHistory] = useState<TestRow | null>(null);
  const base = `${orgApi(org.slug)}/runs/${id}`;
  const q = useDebounced(view.q, 300);
  const query = new URLSearchParams({ status: view.status, q, sort: view.sort, page: String(view.page) });
  const { data, error, reload } = useApi<TestPage>(withQuery(`${base}/tests`, query.toString()));
  const filter = (next: Partial<typeof view>) => setView((current) => ({ ...current, page: 1, ...next }));
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <TextField size="small" label="Search" value={view.q} onChange={(e) => filter({ q: e.target.value })} sx={{ width: 240 }} />
        <SelectField label="Result" width={170} all="All results" options={STATUSES} value={view.status} onChange={(status) => filter({ status })} />
        <SelectField label="Order" width={150} options={SORTS} value={view.sort} onChange={(sort) => filter({ sort })} />
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.total === 0 && <Empty>No tests here.</Empty>}
      {data && data.total > 0 && (
        <>
          <Box component="ul" aria-label="Tests" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {data.items.map((t) => <Test key={t.key} test={t} onHistory={() => setHistory(t)} onBug={() => setBug(t)} />)}
          </Box>
          {data.total > data.pageSize && <Pagination count={Math.ceil(data.total / data.pageSize)} page={view.page} onChange={(_, page) => filter({ page })} />}
        </>
      )}
      {bug && <BugDialog path={`${base}/bugs`} title={`${bug.name} fails`.slice(0, 180)} extra={{ test: bug.key }} onDone={reload} onClose={() => setBug(null)} />}
      {history && <HistoryDrawer project={project} test={history.key} name={history.name} onClose={() => setHistory(null)} />}
    </Stack>
  );
}

const PARTS: Array<[DiffPartId, string]> = [
  ['newFailures', 'Newly failing'], ['stillFailing', 'Still failing'], ['fixed', 'Fixed'], ['slower', 'Slower'], ['added', 'New tests'], ['removed', 'Tests that are gone'],
];

function Part({ title, part, slower }: Readonly<{ title: string; part: DiffPart; slower: boolean }>) {
  return (
    <Card title={`${title} (${part.count})`}>
      <Box component="ul" aria-label={title} sx={{ m: 0, pl: 2 }}>
        {part.items.map((t) => (
          <li key={t.key}>
            <Typography variant="body2" component="span">{t.name}</Typography>{' '}
            <Typography variant="caption" color="text.secondary" component="span">
              {slower && t.before ? `${duration(t.before.durationMs)} to ${duration(t.durationMs)}` : t.suite}
            </Typography>
            {t.message && <Typography variant="caption" color="error" component="div">{t.message}</Typography>}
          </li>
        ))}
      </Box>
      {part.count > part.items.length && <Typography variant="caption">{part.count - part.items.length} more</Typography>}
    </Card>
  );
}

/** The regression report: this run against the one before it on its branch, or any other run of the same kind. */
function Compare({ head, project, kind }: Readonly<{ head: string; project: string; kind: string }>) {
  const { org } = usePortal();
  const [base, setBase] = useState('');
  const api = orgApi(org.slug);
  const others = useApi<{ items: Brief[] }>(withQuery(`${api}/trend`, new URLSearchParams({ project, kind, days: '365' }).toString()));
  const { data, error, reload } = useApi<Comparison>(withQuery(`${api}/runs/${head}/compare`, base && `with=${encodeURIComponent(base)}`));
  const options = (others.data?.items ?? []).filter((r) => r.id !== head).reverse()
    .map((r) => ({ value: r.id, label: [r.title, r.commit.slice(0, 10), formatDateTime(r.at)].filter(Boolean).join(' · ') }));
  const parts = data?.base ? PARTS.filter(([key]) => data[key].count > 0) : [];
  return (
    <Stack spacing={1.5}>
      <SelectField label="Compare with" all="The run before it on this branch" options={options} value={base} onChange={setBase} />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && !data.base && <Empty>This is the first run of its kind on this branch, so there is nothing to compare it with. Choose another run above.</Empty>}
      {data?.base && (
        <>
          <Typography variant="body2">Compared with {data.base.title}, {formatDateTime(data.base.at)}.</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>
            <StatTile label="Tests" value={change(data.change.total, String)} />
            <StatTile label="Pass rate" value={change(data.change.passRate, percent)} />
            <StatTile label="Duration" value={change(data.change.durationMs, duration)} />
            <StatTile label="Lines covered" value={change(data.change.lineCoverage, percent)} />
          </Box>
          {parts.length === 0 && <Empty>Every test did the same in both runs.</Empty>}
          {parts.map(([key, title]) => <Part key={key} title={title} part={data[key]} slower={key === 'slower'} />)}
        </>
      )}
    </Stack>
  );
}

function Suites({ rows }: Readonly<{ rows: RunDetailAnswer['suites'] }>) {
  return (
    <DataTable
      tableId="tests.run-suites" ariaLabel="Suites" savedViews={false} rows={rows} getRowId={(r) => r.suite} emptyText="This run named no suites."
      columns={[
        { field: 'suite', header: 'Suite', render: (r) => r.suite || 'No suite' },
        { field: 'total', header: 'Tests', type: 'number', align: 'right' },
        { field: 'failed', header: 'Failed', type: 'number', align: 'right' },
        { field: 'skipped', header: 'Skipped', type: 'number', align: 'right' },
        { field: 'durationMs', header: 'Took', type: 'number', align: 'right', render: (r) => duration(r.durationMs) },
      ]}
    />
  );
}

function Coverage({ answer }: Readonly<{ answer: RunDetailAnswer }>) {
  const { run, files } = answer;
  return (
    <Stack spacing={1.5}>
      <KeyValues columns={3} items={[
        ['Lines', percent(numberOf(run, 'lineCoverage'))], ['Branches', percent(numberOf(run, 'branchCoverage'))], ['Functions', percent(numberOf(run, 'functionCoverage'))],
      ]} />
      <DataTable
        tableId="tests.run-files" ariaLabel="Files with the least coverage" savedViews={false} rows={files ?? []} getRowId={(f) => f.file}
        emptyText="Your CI sent no coverage per file. Send an lcov report or an Istanbul summary to see it."
        columns={[
          { field: 'file', header: 'File' },
          { field: 'lines', header: 'Lines covered', type: 'number', align: 'right', render: (f) => percent(f.lines) },
          { field: 'uncovered', header: 'Lines not covered', type: 'number', align: 'right' },
        ]}
      />
    </Stack>
  );
}

/** The run's own figures, and how they went while it ran. */
function Metrics({ answer }: Readonly<{ answer: RunDetailAnswer }>) {
  const metrics = Object.entries(answer.metrics ?? {});
  const lines = answer.timelines ?? [];
  if (metrics.length === 0 && lines.length === 0) {
    return <Empty>No figures were sent. A performance run can send its own, such as p95Ms or errorRate, under &quot;metrics&quot; in the JSON report.</Empty>;
  }
  return (
    <Stack spacing={1.5}>
      {metrics.length > 0 && <KeyValues columns={3} items={metrics.map(([name, value]) => [name, String(value)])} />}
      <Timelines items={lines} />
    </Stack>
  );
}

export function RunDetail({ id }: Readonly<{ id: string }>) {
  const { org, session } = usePortal();
  const url = useUrl();
  const link = useLink();
  const confirm = useConfirm();
  const { busy, act } = useAct();
  const kinds = useChoices('test-runs', 'kind');
  const { data, error, reload } = useApi<RunDetailAnswer>(`${orgApi(org.slug)}/runs/${id}`);

  const remove = async () => {
    if (!await confirm({ title: 'Delete this run?', message: 'The run and its tests are gone for good. Bugs raised from it stay.', confirmLabel: 'Delete run', destructive: true })) return;
    await act(async () => {
      await request(`${orgApi(org.slug)}/runs/${id}`, { method: 'DELETE' });
      url.set({ run: '' });
    }, 'Run deleted.');
  };

  if (!data) return <DetailPage backTo={link('runs')} backLabel="All runs" hero={null} loading={!error} error={error} onRetry={reload} />;
  const { run } = data;
  const t = (key: string) => textOf(run, key);
  const n = (key: string) => numberOf(run, key);
  const endpoints = data.endpoints ?? [];
  return (
    <DetailPage
      backTo={link('runs')} backLabel="All runs"
      hero={
        <DetailHero
          title={t('title')} subtitle={[data.projectName, kinds.label(t('kind')), t('branch')].filter(Boolean).join(' · ')} chips={<Chip value={t('status')} />}
          actions={
            <>
              {t('link') && <ActionButton label="Open in CI" href={t('link')} />}
              {canManage(session, org) && <Button color="error" variant="outlined" disabled={busy} onClick={() => void remove()}>Delete</Button>}
            </>
          }
          stats={
            <>
              <StatTile label="Pass rate" value={percent(n('passRate'))} hint={data.previous && `${percent(data.previous.passRate)} the run before`} />
              <StatTile label="Passed" value={n('passed')} />
              <StatTile label="Failed" value={n('failed')} />
              <StatTile label="Skipped" value={n('skipped')} />
              <StatTile label="Passed on a retry" value={n('flaky')} />
              <StatTile label="Took" value={duration(n('durationMs'))} />
              <StatTile label="Lines covered" value={percent(n('lineCoverage'))} />
            </>
          }
        />
      }
      tabs={[
        { value: 'tests', label: 'Tests', count: n('total'), content: <Tests id={id} project={t('project')} /> },
        { value: 'compare', label: 'Compare', content: <Compare head={id} project={t('project')} kind={t('kind')} /> },
        { value: 'suites', label: 'Suites', count: data.suites.length, content: <Suites rows={data.suites} /> },
        { value: 'coverage', label: 'Coverage', content: <Coverage answer={data} /> },
        { value: 'metrics', label: 'Metrics', count: Object.keys(data.metrics ?? {}).length, content: <Metrics answer={data} /> },
        ...(endpoints.length > 0 ? [{ value: 'endpoints', label: 'Addresses', count: endpoints.length, content: <Endpoints rows={endpoints} /> }] : []),
      ]}
      side={
        <Card title="About this run">
          <KeyValues columns={1} items={[
            ['Commit', t('commit')], ['Branch', t('branch')], ['Environment', t('environment')], ['Author', t('author')], ['CI run', t('runKey')],
            ['Started', t('startedAt') && formatDateTime(t('startedAt'))], ['Received', formatDateTime(run.createdAt)],
          ]} />
        </Card>
      }
    />
  );
}
