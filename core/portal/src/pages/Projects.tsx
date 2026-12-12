import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Tune from '@mui/icons-material/Tune';
import { Alert, Button, IconButton, Paper, Skeleton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi, vscodeUrl, type JobDetail } from '../api.ts';
import { DeleteProjectDialog } from '../components/project/DeleteProjectDialog.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { formatDateTime } from '../dates.tsx';
import { monoFont } from '../theme.ts';

export function ProjectsPage() {
  const navigate = useNavigate();
  const { data, error, reload } = useApi<JobDetail[]>('/jobs');
  const [toDelete, setToDelete] = useState<JobDetail | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hasRunning = data?.some((job) => job.status === 'running') ?? false;

  useEffect(() => {
    if (!hasRunning) return;
    const timer = setInterval(() => void reload(), 5000);
    return () => clearInterval(timer);
  }, [hasRunning, reload]);

  const open = (job: JobDetail) => void navigate(`/projects/${job.id}`);

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Typography variant="h4" component="h2" sx={{ flexGrow: 1 }}>Projects</Typography>
        <Button variant="contained" component={Link} to="/create">Create app</Button>
      </Stack>
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={200} />}
      {data && data.length === 0 && <Alert severity="info">No projects yet. Create your first app to see it here.</Alert>}
      {data && data.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Project</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Agent</TableCell>
                <TableCell>Started</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((job) => (
                <TableRow
                  key={job.id} hover tabIndex={0} aria-label={`Configure ${job.displayName}`}
                  onClick={() => open(job)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') open(job);
                  }}
                  sx={{ cursor: 'pointer', '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 } }}
                >
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{job.displayName}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont }}>{job.projectDir}</Typography>
                  </TableCell>
                  <TableCell><StatusChip status={job.status} /></TableCell>
                  <TableCell>{job.agent === 'claude' ? 'Claude Code' : 'Codex'}</TableCell>
                  <TableCell>{formatDateTime(job.startedAt)}</TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }} onClick={(event) => event.stopPropagation()}>
                      <Tooltip title="Configure">
                        <IconButton size="small" component={Link} to={`/projects/${job.id}`} aria-label={`Configure ${job.displayName}`}><Tune fontSize="small" /></IconButton>
                      </Tooltip>
                      {job.projectExists && (
                        <Tooltip title="Open in VS Code">
                          <IconButton size="small" href={vscodeUrl(job.projectDir)} aria-label={`Open ${job.displayName} in VS Code`}><OpenInNew fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                      <Tooltip title={job.status === 'running' ? 'Cancel the run before deleting' : 'Delete project'}>
                        <span>
                          <IconButton size="small" color="error" onClick={() => setToDelete(job)} disabled={job.status === 'running'} aria-label={`Delete ${job.displayName}`}>
                            <DeleteOutline fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <DeleteProjectDialog
        key={toDelete?.id ?? 'none'}
        project={toDelete}
        onClose={() => setToDelete(null)}
        onDeleted={(result) => {
          setNotice(`${toDelete?.displayName ?? 'Project'} ${result.folderDeleted ? 'and its folder were deleted' : 'was removed from the portal'}.`);
          setToDelete(null);
          void reload();
        }}
      />
    </Stack>
  );
}
