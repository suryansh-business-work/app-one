/** Members dashboard: how many people there are, by role, portal and department, and how many need attention. */
import { Card, SectionHeader, sectionPath, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useNavigate } from 'react-router-dom';
import { membersPath, type Person } from './api.ts';
import { Empty, Loading, Problem, useManager } from './common.tsx';

type Bar = { label: string; count: number };
export type Figures = {
  total: number; owners: number; admins: number; portals: Bar[]; departments: Bar[]; withoutPortals: number; suspended: number; invited: number; attention: number;
};

/** Counts over the people who are in (owners and admins open every portal); portals are those of `catalog` anyone opens. */
export function figures(people: Person[], catalog: ReadonlyArray<{ id: string; name: string }>): Figures {
  const active = people.filter((p) => p.status === 'active');
  const count = (test: (p: Person) => boolean) => active.filter(test).length;
  const having = (status: string) => people.filter((p) => p.status === status).length;
  const most = (bars: Bar[]) => bars.filter((b) => b.count > 0).sort((a, b) => b.count - a.count);
  const department = (p: Person) => p.department?.title ?? 'No department';
  const departments = [...new Set(active.map(department))];
  return {
    total: active.length,
    owners: count((p) => p.role === 'owner'),
    admins: count((p) => p.role === 'admin'),
    portals: most(catalog.map((a) => ({ label: a.name, count: count((p) => p.role !== 'member' || p.portals?.includes(a.id) === true) }))),
    departments: most(departments.map((label) => ({ label, count: count((p) => department(p) === label) }))),
    withoutPortals: count((p) => p.role === 'member' && p.portals?.length === 0),
    suspended: having('suspended'),
    invited: having('invited'),
    attention: count((p) => Boolean(p.issues?.length)),
  };
}

function Bars({ title, bars, total }: Readonly<{ title: string; bars: Bar[]; total: number }>) {
  return (
    <Box sx={{ flex: 1, width: '100%' }}>
      <Card title={title}>
        {bars.length === 0 ? <Empty>No members yet.</Empty> : (
          <Stack spacing={1}>
            {bars.map((b) => (
              <Box key={b.label}>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2">{b.label}</Typography>
                  <Typography variant="body2" color="text.secondary">{`${b.count} of ${total}`}</Typography>
                </Stack>
                <LinearProgress variant="determinate" value={(b.count / total) * 100} aria-label={`${title}: ${b.label}`} />
              </Box>
            ))}
          </Stack>
        )}
      </Card>
    </Box>
  );
}

export function UsersDashboard({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const manager = useManager();
  const go = useNavigate();
  const people = useApi<{ items: Person[] }>(membersPath(org.slug));
  if (people.error && !people.data) return <Problem error={people.error} retry={people.reload} />;
  if (!people.data) return <Loading />;
  const f = figures(people.data.items, session.apps);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="How many people are in the organization, in which roles and departments, and what they open."
        actions={<Button color="inherit" variant="outlined" onClick={() => go(sectionPath(org.slug, 'members'))}>Open members</Button>}
      />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' } }}>
        <Stat label="Members" value={f.total} />
        <Stat label="Owners" value={f.owners} />
        <Stat label="Admins" value={f.admins} />
        {manager && (
          <>
            <Stat label="Invited" value={f.invited} hint="Waiting to join" />
            <Stat label="Suspended" value={f.suspended} />
            <Stat label="No portal yet" value={f.withoutPortals} hint="Members who cannot open any portal" />
            <Stat label="Needs attention" value={f.attention} hint="Their name, phone or portals need a look" />
          </>
        )}
      </Box>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
        {manager && <Bars title="Portal access" bars={f.portals} total={f.total} />}
        <Bars title="Departments" bars={f.departments} total={f.total} />
      </Stack>
    </Stack>
  );
}
