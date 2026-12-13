/** Job posts: the list with each post's status, views and applications, and the editor for a new or saved post. */
import { SectionHeader, StatusChip, useApi, type Tone } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { siteApi, txt, num, type JobList, type JobStatus } from '../api.ts';
import { Loaded, useParam, useSite } from '../common.tsx';
import { EMPLOYMENT_TYPES, WORK_MODES } from '../schemas.ts';
import { JobEditor } from './JobEditor.tsx';

export const STATUS: Record<JobStatus, [string, Tone]> = {
  open: ['Open', 'good'], draft: ['Draft', 'neutral'], closed: ['Closed', 'warn'], expired: ['Expired', 'bad'],
};
const label = (options: ReadonlyArray<readonly [string, string]>, v: string) => options.find(([k]) => k === v)?.[1] ?? v;

export function Careers({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const [job, setJob] = useParam('job');
  const state = useApi<JobList>(siteApi(org, 'careers/jobs'));

  if (job) {
    return (
      <Loaded state={state}>
        {(data) => {
          const row = job === 'new' ? null : data.rows.find((r) => r.job.id === job) ?? null;
          if (job !== 'new' && !row) return <Typography>This job post no longer exists.</Typography>;
          return <JobEditor job={row?.job ?? null} settings={data.settings} onClose={() => setJob(null)} onSaved={() => { state.reload(); setJob(null); }} />;
        }}
      </Loaded>
    );
  }

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Roles on the careers page. Applications arrive in Applications and go on to HR." actions={<Button variant="contained" onClick={() => setJob('new')}>New job post</Button>} />
      <Loaded state={state}>
        {(data) => data.rows.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}>
            <Typography color="text.secondary">No job posts yet. Post the first role to open the careers page.</Typography>
          </Paper>
        ) : (
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Role</TableCell><TableCell>Type</TableCell><TableCell>Status</TableCell>
                  <TableCell align="right">Views</TableCell><TableCell align="right">Applications</TableCell><TableCell>HR contact</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.rows.map((r) => {
                  const [statusLabel, tone] = STATUS[r.status];
                  return (
                    <TableRow key={r.job.id} hover onClick={() => setJob(r.job.id)} sx={{ cursor: 'pointer' }}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{txt(r.job, 'title')}</Typography>
                        <Typography variant="caption" color="text.secondary">{txt(r.job, 'department')} · {txt(r.job, 'location')}</Typography>
                      </TableCell>
                      <TableCell>{label(EMPLOYMENT_TYPES, txt(r.job, 'employmentType'))} · {label(WORK_MODES, txt(r.job, 'workMode'))}</TableCell>
                      <TableCell><StatusChip label={statusLabel} tone={tone} /></TableCell>
                      <TableCell align="right">{num(r.job, 'viewCount') ?? 0}{num(r.job, 'uniqueViewCount') !== null ? ` (${num(r.job, 'uniqueViewCount')} unique)` : ''}</TableCell>
                      <TableCell align="right">{r.applications}{r.newApplications ? ` · ${r.newApplications} new` : ''}</TableCell>
                      <TableCell>{r.hrEmail || '—'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Paper>
        )}
      </Loaded>
    </Stack>
  );
}
