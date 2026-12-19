/** Members dashboard: how many people there are, by role, portal and department, who needs attention, and how that changes. */
import { SectionHeader, sectionPath, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useNavigate } from 'react-router-dom';
import { membersPath, type Person } from './api.ts';
import { Bars, type Bar } from './Bars.tsx';
import { Loading, Problem, useManager } from './common.tsx';
import { MemberTrends } from './MemberStats.tsx';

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
      {manager && <MemberTrends />}
    </Stack>
  );
}
