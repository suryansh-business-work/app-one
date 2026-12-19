/** Who tracks time now. No screenshots and no app names here: those are on the page of a day, where every look is written down. */
import { Card, type DataColumn, DataTable, Empty, relativeText, sectionPath, Stat, t, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useNavigate } from 'react-router-dom';
import { api, type Live as Now, type LivePerson } from './api.ts';
import { clock, Frame, hours, Loaded, presenceText, STATE, StateOf, useFresh, word } from './common.tsx';

const workOf = (p: LivePerson) => (p.session ? [p.session.project || t('No project'), p.session.task, p.session.note].filter(Boolean).join(' · ') : '');
const seenText = (p: LivePerson) => (p.lastSeenAt ? relativeText(new Date(p.lastSeenAt)) : t('Never connected'));

function People({ people }: Readonly<{ people: LivePerson[] }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const columns: DataColumn<LivePerson>[] = [
    { field: 'name', header: t('Person'), hideable: false, minWidth: 140 },
    { field: 'state', header: t('Now'), value: (p) => word(STATE, p.state)[0], render: (p) => <StateOf online={p.online} state={p.state} /> },
    { field: 'presence', header: t('Status'), value: (p) => [presenceText(p.presence.state), p.presence.note].filter(Boolean).join(' · ') },
    {
      field: 'session', header: t('Works on'), value: workOf, minWidth: 180,
      render: (p) => (p.session ? <>{workOf(p)}<Typography variant="caption" component="div" color="text.secondary">{t('since {{time}} ({{zone}})', { time: clock(p.session.startedAt, p.timeZone), zone: p.timeZone })}</Typography></> : '—'),
    },
    {
      field: 'today.workedMs', header: t('Worked today'), type: 'number', align: 'right',
      render: (p) => (p.today && p.today.targetMs > 0 ? t('{{worked}} of {{target}}', { worked: hours(p.today.workedMs), target: hours(p.today.targetMs) }) : hours(p.today?.workedMs ?? 0)),
    },
    { field: 'lastSeenAt', header: t('Last heard of'), type: 'number', filterable: false, render: seenText, exportValue: seenText },
    { field: 'appVersion', header: t('App'), hidden: true },
  ];
  return (
    <DataTable
      tableId="tracker-live" ariaLabel={t('People now')} columns={columns} rows={people} getRowId={(p) => p.email} rowLabel={(p) => p.name}
      onRowClick={(p) => void navigate(`${sectionPath(org.slug, 'activity')}?person=${encodeURIComponent(p.email)}`)}
    />
  );
}

function Team() {
  const { org } = usePortal();
  const state = useApi<Now>(api(org.slug, 'team/live'));
  useFresh(['tracker'], state.reload, 30_000);
  return (
    <Loaded state={state}>{({ people }) => {
      const count = (test: (p: LivePerson) => boolean) => people.filter(test).length;
      if (people.length === 0) return <Card><Empty>{t('Nobody has tracking access yet. An owner or admin gives it on the People page.')}</Empty></Card>;
      return (
        <Stack spacing={2}>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <Stat label={t('Recording')} value={count((p) => p.state === 'recording')} />
            <Stat label={t('Paused or away')} value={count((p) => p.state === 'paused' || p.state === 'idle')} />
            <Stat label={t('Not recording')} value={count((p) => !['recording', 'paused', 'idle'].includes(p.state))} />
            <Stat label={t('Never connected')} value={count((p) => !p.connected)} />
          </Box>
          <People people={people} />
        </Stack>
      );
    }}</Loaded>
  );
}

export function Live({ title }: Readonly<{ title: string }>) {
  return <Frame title={title} need="lead" description={t('Who records time now, and on what. It updates by itself.')}>{() => <Team />}</Frame>;
}
