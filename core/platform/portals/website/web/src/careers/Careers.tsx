/** Job posts: totals, the list with each post's status, views and applications, and the editor of one post. */
import { DataTable, SectionHeader, Stat, StatusChip, useApi, type DataColumn, type Tone } from '@dashapp/platform-ui';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { removeJob, siteApi, txt, num, type JobList, type JobRow, type JobStatus } from '../api.ts';
import { Choice, Loaded, Nothing, RowMenu, useAct, useParam, useSite } from '../common.tsx';
import { EMPLOYMENT_TYPES, WORK_MODES } from '../schemas.ts';
import { JobEditor } from './JobEditor.tsx';

export const STATUS: Record<JobStatus, [string, Tone]> = {
  open: ['Open', 'good'], draft: ['Draft', 'neutral'], closed: ['Closed', 'warn'], expired: ['Expired', 'bad'],
};
const STATUSES = Object.entries(STATUS).map(([value, [label]]) => [value, label] as const);
const label = (options: ReadonlyArray<readonly [string, string]>, v: string) => options.find(([k]) => k === v)?.[1] ?? v;
const sum = (rows: readonly JobRow[], of: (r: JobRow) => number) => rows.reduce((total, r) => total + of(r), 0);
const views = (r: JobRow) => num(r.job, 'viewCount') ?? 0;

/** Where a post is on the organization's site; null while visitors cannot see it. */
export const liveUrl = (careersUrl: string | null, r: JobRow): string | null => (careersUrl && r.status === 'open' ? `${careersUrl}/${txt(r.job, 'slug')}` : null);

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
          return <JobEditor row={row} settings={data.settings} onClose={() => setJob(null)} onSaved={() => { state.reload(); setJob(null); }} />;
        }}
      </Loaded>
    );
  }

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Roles on the careers page. Applications arrive in Applications and go on to HR." actions={<Button variant="contained" onClick={() => setJob('new')}>New job post</Button>} />
      <Loaded state={state}>
        {(data) => (data.rows.length === 0
          ? <Nothing>No job posts yet. Post the first role to open the careers page.</Nothing>
          : <Jobs data={data} onOpen={setJob} onChanged={state.reload} />)}
      </Loaded>
    </Stack>
  );
}

function Jobs({ data, onOpen, onChanged }: Readonly<{ data: JobList; onOpen: (id: string) => void; onChanged: () => void }>) {
  const { org } = useSite();
  const act = useAct();
  const [status, setStatus] = useState('');
  const [department, setDepartment] = useState('');
  const { rows, careersUrl } = data;
  const departments = [...new Set(rows.map((r) => txt(r.job, 'department')))].sort((a, b) => a.localeCompare(b));
  const shown = useMemo(() => rows.filter((r) => (!status || r.status === status) && (!department || txt(r.job, 'department') === department)), [rows, status, department]);
  const remove = async (r: JobRow) => {
    const name = txt(r.job, 'title');
    const kept = r.applications ? ` Its ${r.applications === 1 ? 'application stays' : `${r.applications} applications stay`} in Applications.` : '';
    const ask = { title: `Delete ${name}?`, message: `The job page stops working.${kept}`, confirmLabel: 'Delete', destructive: true };
    if (await act(() => removeJob(org, r.job), { ask, done: `${name} is deleted` })) onChanged();
  };
  const columns: DataColumn<JobRow>[] = [
    {
      field: 'title', header: 'Role', hideable: false, value: (r) => txt(r.job, 'title'), render: (r) => (
        <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
          {r.imageUrl && <Avatar variant="rounded" src={r.imageUrl} alt="" sx={{ width: 36, height: 36 }} />}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{txt(r.job, 'title')}</Typography>
            <Typography variant="caption" color="text.secondary">{txt(r.job, 'department')} · {txt(r.job, 'location')}</Typography>
          </Box>
        </Stack>
      ),
    },
    { field: 'department', header: 'Department', hidden: true, value: (r) => txt(r.job, 'department') },
    { field: 'location', header: 'Location', hidden: true, value: (r) => txt(r.job, 'location') },
    { field: 'type', header: 'Type', value: (r) => `${label(EMPLOYMENT_TYPES, txt(r.job, 'employmentType'))} · ${label(WORK_MODES, txt(r.job, 'workMode'))}` },
    { field: 'status', header: 'Status', value: (r) => STATUS[r.status][0], render: (r) => <StatusChip label={STATUS[r.status][0]} tone={STATUS[r.status][1]} /> },
    { field: 'views', header: 'Views', type: 'number', align: 'right', value: views, render: (r) => `${views(r)}${num(r.job, 'uniqueViewCount') !== null ? ` (${num(r.job, 'uniqueViewCount')} unique)` : ''}` },
    { field: 'applications', header: 'Applications', type: 'number', align: 'right', value: (r) => r.applications, render: (r) => `${r.applications}${r.newApplications ? ` · ${r.newApplications} new` : ''}` },
    { field: 'hrEmail', header: 'HR contact', value: (r) => r.hrEmail, render: (r) => r.hrEmail || '—' },
    {
      field: 'actions', header: 'Actions', align: 'right', sortable: false, filterable: false, exportable: false, hideable: false, render: (r) => {
        const url = liveUrl(careersUrl, r);
        return (
          <RowMenu name={txt(r.job, 'title')} actions={[
            { label: 'Edit', onClick: () => onOpen(r.job.id) },
            ...(url ? [{ label: 'Open on the website', onClick: () => window.open(url, '_blank', 'noopener') }] : []),
            { label: 'Delete', onClick: () => void remove(r), danger: true },
          ]} />
        );
      },
    },
  ];
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1 }}>
        <Stat label="Open now" value={rows.filter((r) => r.status === 'open').length} hint={`Of ${rows.length} ${rows.length === 1 ? 'post' : 'posts'}`} />
        <Stat label="Views" value={sum(rows, views)} />
        <Stat label="All applications" value={sum(rows, (r) => r.applications)} />
        <Stat label="Not looked at" value={sum(rows, (r) => r.newApplications)} />
      </Box>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <div style={{ flex: '0 1 200px' }}><Choice label="Status" value={status} onChange={setStatus} options={STATUSES} allowEmpty="All" /></div>
        <div style={{ flex: '0 1 240px' }}><Choice label="Department" value={department} onChange={setDepartment} options={departments.map((d) => [d, d] as const)} allowEmpty="Every department" /></div>
      </Stack>
      <DataTable<JobRow> tableId="website-jobs" ariaLabel="Job posts" columns={columns} rows={shown} getRowId={(r) => r.job.id} rowLabel={(r) => txt(r.job, 'title')}
        onRowClick={(r) => onOpen(r.job.id)} emptyText="No job post matches." searchPlaceholder="Search job posts" />
    </>
  );
}
