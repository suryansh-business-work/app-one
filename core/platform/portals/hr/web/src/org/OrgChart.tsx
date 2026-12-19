/** The org chart: one team as a tree of seats, all teams in a table, and who reports to whom. `?structure=` opens a team, `?seat=` a seat in it. */
import { Empty, SectionHeader, UrlTabs } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { text, useEvery, type Rec } from '../api.ts';
import { Choice, Loaded, NoAccess, useHr } from '../common.tsx';
import { Reporting } from './Reporting.tsx';
import { Seats } from './Seats.tsx';
import { ShareDialog } from './ShareDialog.tsx';
import { RemoveTeamDialog, TeamDialog } from './TeamDialogs.tsx';
import { Teams } from './Teams.tsx';

const BY_NAME = { sort: { field: 'name', dir: 'asc' } } as const;

export function OrgChart({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [, setParams] = useSearchParams();
  const teams = useEvery(org, 'team-structures', BY_NAME, canAct);
  const [creating, setCreating] = useState(false);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  const open = (structure: string) => setParams({ structure });
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The seats each team has, filled or open, who reports to whom and what they cost."
        actions={<Button variant="outlined" color="inherit" onClick={() => setCreating(true)}>New team structure</Button>} />
      <Loaded state={teams}>
        {(all) => (
          <UrlTabs label="Org chart" items={[
            { value: 'chart', label: 'Chart', content: all.length === 0 ? <Empty>No team structures yet. Create one to start the org chart.</Empty> : <Chart org={org} teams={all} onOpen={open} reload={teams.reload} /> },
            { value: 'teams', label: 'All teams', content: <Teams org={org} onOpen={open} />, disabled: all.length === 0 },
            { value: 'reporting', label: 'Reporting lines', content: <Reporting org={org} /> },
          ]} />
        )}
      </Loaded>
      {creating && <TeamDialog org={org} onClose={() => setCreating(false)} onDone={(rec) => { setCreating(false); teams.reload(); open(rec.id); }} />}
    </Stack>
  );
}

function Chart({ org, teams, onOpen, reload }: Readonly<{ org: string; teams: Rec[]; onOpen: (id: string) => void; reload: () => void }>) {
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<'edit' | 'share' | 'remove' | null>(null);
  const team = teams.find((s) => s.id === params.get('structure')) ?? teams.find((s) => s.values.active !== false) ?? teams[0]!;
  const select = (seat: string | null) => setParams({ structure: team.id, ...(seat ? { seat } : {}) }, { replace: true });
  const close = () => setDialog(null);
  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
        <Box sx={{ width: { sm: 360 } }}>
          <Choice label="Team structure" value={team.id} onChange={onOpen}
            options={teams.map((s) => ({ value: s.id, label: `${text(s, 'name')}${s.values.active === false ? ' (not current)' : ''}` }))} />
        </Box>
        <Button color="inherit" onClick={() => setDialog('edit')}>Edit team</Button>
        <Button color="inherit" onClick={() => setDialog('share')}>Share</Button>
        <Button color="error" onClick={() => setDialog('remove')}>Remove team</Button>
      </Stack>
      {text(team, 'description') && <Typography color="text.secondary">{text(team, 'description')}</Typography>}
      <Seats key={team.id} org={org} structure={team.id} selected={params.get('seat')} onSelect={select} />
      {dialog === 'edit' && <TeamDialog org={org} team={team} onClose={close} onDone={() => { close(); reload(); }} />}
      {dialog === 'share' && <ShareDialog org={org} team={team} onClose={close} />}
      {dialog === 'remove' && <RemoveTeamDialog org={org} team={team} onClose={close} onDone={() => { close(); setParams({}); reload(); }} />}
    </Stack>
  );
}
