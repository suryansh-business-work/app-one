/** Who worked on one project, on which task and when. Screenshots are on the person's own day, where every look is written down. */
import { Card, type DataColumn, DataTable, Empty, formatDate, PartsChart, sectionPath, t, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Part, type ProjectTime } from './api.ts';
import { hours, inHours, Loaded, moment, type Range } from './common.tsx';

type Session = ProjectTime['sessions'][number];

/** Hours by name, the longest first. */
export function sums(rows: ReadonlyArray<{ label: string; ms: number }>) {
  const all = new Map<string, number>();
  for (const { label, ms } of rows) all.set(label, (all.get(label) ?? 0) + ms);
  return [...all].map(([label, ms]) => ({ label, value: inHours(ms) })).sort((a, b) => b.value - a.value);
}

function Log({ time }: Readonly<{ time: ProjectTime }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const columns: DataColumn<Session>[] = [
    { field: 'name', header: t('Person'), hideable: false, minWidth: 140 },
    { field: 'day', header: t('Day'), type: 'date', render: (s) => formatDate(s.day) },
    { field: 'startedAt', header: t('Started'), type: 'number', filterable: false, render: (s) => moment(s.startedAt), exportValue: (s) => moment(s.startedAt) },
    { field: 'endedAt', header: t('Ended'), type: 'number', filterable: false, render: (s) => (s.endedAt ? moment(s.endedAt) : t('now')), exportValue: (s) => moment(s.endedAt) },
    { field: 'task', header: t('Task'), minWidth: 140 },
    { field: 'note', header: t('Note'), minWidth: 140 },
    { field: 'activeMs', header: t('Worked'), type: 'number', align: 'right', render: (s) => hours(s.activeMs), exportValue: (s) => inHours(s.activeMs) },
  ];
  const unit = (h: number) => hours(h * 3_600_000);
  const people = [...time.sessions.map((s) => ({ label: s.name, ms: s.activeMs })), ...time.away.map((a) => ({ label: a.name, ms: a.ms }))];
  const tasks = [...time.sessions.map((s) => ({ label: s.task || t('No task'), ms: s.activeMs })), ...time.away.map((a) => ({ label: t('Away from the computer'), ms: a.ms }))];
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: 'repeat(2, minmax(0, 1fr))' } }}>
        <Card><PartsChart title={t('Hours per person')} parts={sums(people)} format={unit} /></Card>
        <Card><PartsChart title={t('Hours per task')} parts={sums(tasks)} format={unit} /></Card>
      </Box>
      <DataTable
        tableId="tracker-project-time" ariaLabel={t('Sessions of {{project}}', { project: time.project.name })} columns={columns} rows={time.sessions} getRowId={(s) => `${s.email}|${s.id}`} rowLabel={(s) => `${s.name}, ${formatDate(s.day)}`}
        onRowClick={(s) => void navigate(`${sectionPath(org.slug, 'activity')}?person=${encodeURIComponent(s.email)}&month=${s.day.slice(0, 7)}&day=${s.day}`)}
      />
    </Stack>
  );
}

/** `projects`: the ones somebody worked on in these days. */
export function ProjectLog({ range, projects }: Readonly<{ range: Range; projects: readonly Part[] }>) {
  const { org } = usePortal();
  const [asked, setAsked] = useState('');
  const project = projects.find((p) => p.id === asked)?.id ?? projects[0]?.id;
  const state = useApi<ProjectTime>(project ? api(org.slug, 'reports/project', { ...range, project }) : null);
  if (!project) return <Card><Empty>{t('Nobody worked on a project in these days.')}</Empty></Card>;
  return (
    <Stack spacing={2}>
      <TextField select label={t('Project')} value={project} onChange={(e) => setAsked(e.target.value)} sx={{ maxWidth: 360 }}>
        {projects.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
      </TextField>
      <Loaded state={state}>{(time) => <Log time={time} />}</Loaded>
    </Stack>
  );
}
