import { Card, Empty, Loading, Problem, ScrollBox, SectionHeader, useApi, usePolling, usePortal } from '@dashapp/platform-ui';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { at, runPage, type RunLine, type RunPage } from './api.ts';
import { count, ENDED, lasted, Scroll, Status, statusOf, triggerOf, TRIGGERS, useOpened, when } from './common.tsx';
import { Run } from './Run.tsx';

const STATES = ['open', 'queued', 'running', 'waiting', 'paused', 'succeeded', 'failed', 'stopped'];
const SIZE = 25;

/** Rows of runs, for the list, a workflow's own tab and the dashboard. */
export function RunRows({ rows, org, label, withName }: Readonly<{ rows: readonly RunLine[]; org: string; label: string; withName: boolean }>) {
  return (
    <Scroll>
      <ScrollBox label={label}>
        <Table size="small" aria-label={label}>
          <TableHead>
            <TableRow>
              <TableCell>{withName ? 'Workflow' : 'Run'}</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Started by</TableCell>
              <TableCell>When</TableCell>
              <TableCell align="right">Took</TableCell>
              <TableCell align="right">Steps</TableCell>
              <TableCell align="right">AI tokens</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell sx={{ maxWidth: 340 }}>
                  <Link component={RouterLink} to={runPage(org, r.id)} underline="hover" color="inherit" sx={{ fontWeight: 600 }}>{withName ? r.name : `Run of ${when(r.createdAt)}`}</Link>
                  {r.error && <Typography variant="caption" color="text.secondary" component="div" noWrap title={r.error}>{r.error}</Typography>}
                </TableCell>
                <TableCell><Status status={r.status} /></TableCell>
                <TableCell>
                  {r.test ? 'Test' : triggerOf(r.trigger)}
                  <Typography variant="caption" color="text.secondary" component="div" noWrap sx={{ maxWidth: 220 }}>{r.startedBy || r.triggerLabel}</Typography>
                </TableCell>
                <TableCell>{when(r.createdAt)}</TableCell>
                <TableCell align="right">{lasted(r.seconds)}</TableCell>
                <TableCell align="right">{r.steps}</TableCell>
                <TableCell align="right">{count(r.tokens)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </Scroll>
  );
}

/** Every run one may see, newest first, kept fresh while some have not ended. */
export function RunList({ workflow = '' }: Readonly<{ workflow?: string }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState('');
  const [trigger, setTrigger] = useState('');
  const [test, setTest] = useState(false);
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ workflow, status, trigger, test: String(test), page: String(page), pageSize: String(SIZE) });
  const { data, error, reload } = useApi<RunPage>(at(org.slug, `flow-runs?${query.toString()}`));
  usePolling(reload, { intervalMs: 10_000, enabled: Boolean(data?.items.some((r) => !ENDED.includes(r.status))) });
  const pick = (change: () => void) => { change(); setPage(1); };
  return (
    <Card>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
        <TextField select size="small" label="Status" value={status} onChange={(e) => pick(() => setStatus(e.target.value))} sx={{ minWidth: 150 }}>
          <MenuItem value="">All</MenuItem>
          {STATES.map((s) => <MenuItem key={s} value={s}>{s === 'open' ? 'Not ended' : statusOf(s)[0]}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Started by" value={trigger} onChange={(e) => pick(() => setTrigger(e.target.value))} sx={{ minWidth: 170 }}>
          <MenuItem value="">Anything</MenuItem>
          {Object.entries(TRIGGERS).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
        <FormControlLabel control={<Switch size="small" checked={test} onChange={(_, on) => pick(() => setTest(on))} />} label="Tests" />
      </Stack>
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          {data.items.length === 0 ? <Empty>No runs here yet.</Empty> : <RunRows rows={data.items} org={org.slug} label="Runs" withName={!workflow} />}
          {data.total > SIZE && (
            <TablePagination component="div" count={data.total} page={page - 1} rowsPerPage={SIZE} rowsPerPageOptions={[SIZE]} onPageChange={(_, next) => setPage(next + 1)} />
          )}
        </>
      )}
    </Card>
  );
}

export function Runs({ title }: Readonly<{ title: string }>) {
  const id = useOpened();
  if (id) return <Run key={id} id={id} />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Everything your workflows did. Members see their own runs and those of their workflows." />
      <RunList />
    </Stack>
  );
}
