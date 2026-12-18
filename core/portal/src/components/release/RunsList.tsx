import OpenInNew from '@mui/icons-material/OpenInNew';
import Refresh from '@mui/icons-material/Refresh';
import { Alert, Box, Card, CardContent, Chip, IconButton, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { useEffect } from 'react';
import type { WorkflowRun } from '../../../server/clients/github.ts';
import { useApi } from '../../api.ts';
import { formatRelative } from '../../dates.tsx';

type Runs = { release: WorkflowRun[] | null; ci: WorkflowRun[] | null; repo: string };

function runChip(run: WorkflowRun) {
  if (run.status !== 'completed') return <Chip size="small" color="info" label={run.status === 'queued' ? 'Queued' : 'Running'} />;
  const neutral = run.conclusion === 'cancelled' || run.conclusion === 'skipped';
  let color: 'success' | 'default' | 'error' = 'error';
  if (run.conclusion === 'success') color = 'success';
  else if (neutral) color = 'default';
  return <Chip size="small" variant="outlined" color={color} label={run.conclusion ?? 'done'} />;
}

function RunTable({ title, runs, missing }: Readonly<{ title: string; runs: WorkflowRun[] | null; missing: string }>) {
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{title}</Typography>
      {runs === null && <Alert severity="info">{missing}</Alert>}
      {runs?.length === 0 && <Typography variant="body2" color="text.secondary">No runs yet.</Typography>}
      {runs && runs.length > 0 && (
        <Table>
          <TableHead><TableRow><TableCell>Run</TableCell><TableCell>Status</TableCell><TableCell>Branch</TableCell><TableCell>Started</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>
            {runs.map((run) => (
              <TableRow key={run.id}>
                <TableCell><Typography variant="body2" noWrap sx={{ maxWidth: 320 }}>{run.title}</Typography><Typography variant="caption" color="text.secondary">{run.event} · {run.actor}</Typography></TableCell>
                <TableCell>{runChip(run)}</TableCell>
                <TableCell>{run.branch}</TableCell>
                <TableCell>{run.createdAt ? formatRelative(new Date(run.createdAt)) : ''}</TableCell>
                <TableCell align="right"><IconButton href={run.url} target="_blank" rel="noopener noreferrer" aria-label="Open run on GitHub"><OpenInNew fontSize="small" /></IconButton></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

/** Release and CI workflow runs from GitHub, refreshed every 15 seconds while one is running. */
export function RunsList({ projectId, refreshKey }: Readonly<{ projectId: string; refreshKey: number }>) {
  const { data, error, reload } = useApi<Runs>(`/projects/${projectId}/release/runs`);
  const active = [...(data?.release ?? []), ...(data?.ci ?? [])].some((run) => run.status !== 'completed');

  useEffect(() => {
    if (refreshKey > 0) setTimeout(() => void reload(), 3000); // GitHub needs a moment to register a dispatched run.
  }, [refreshKey, reload]);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void reload(), 15_000);
    return () => clearInterval(timer);
  }, [active, reload]);

  return (
    <Card>
      <CardContent>
        <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
          <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Workflow runs{data ? ` · ${data.repo}` : ''}</Typography>
          <Tooltip title="Refresh"><IconButton onClick={() => void reload()} aria-label="Refresh runs"><Refresh fontSize="small" /></IconButton></Tooltip>
        </Stack>
        {error && <Alert severity="warning">{error}</Alert>}
        {!data && !error && <Skeleton variant="rounded" height={120} />}
        {data && (
          <Stack spacing={2.5}>
            <RunTable title="Releases (apps-release.yml)" runs={data.release} missing="No .github/workflows/apps-release.yml on GitHub yet. Push the repository root workflows." />
            <RunTable title="CI (apps-ci.yml): commits for this app, checks and test builds" runs={data.ci} missing="No .github/workflows/apps-ci.yml on GitHub yet." />
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
