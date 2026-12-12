/**
 * Members dashboard: who is in the organization, with which role, and which portals they open. Read-only: members
 * and their portal access are managed in the super-admin.
 */
import { Card, orgApi, SectionHeader, Stat, StatusChip, useApi, useDebounced, usePortal, type Member } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty, Loading, Problem, text } from './common.tsx';

const ROLE: Record<string, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };

export type Figures = { total: number; roles: Record<string, number>; portals: Array<{ id: string; count: number }>; withoutPortals: number };

/** Counts by role and by portal (most used first); portals are those of `catalog` that anyone opens. */
export function figures(members: Member[], catalog: string[]): Figures {
  const roles: Record<string, number> = { owner: 0, admin: 0, member: 0 };
  const per = new Map<string, number>();
  let withoutPortals = 0;
  for (const m of members) {
    roles[m.role] = (roles[m.role] ?? 0) + 1;
    if (m.portals.length === 0) withoutPortals += 1;
    for (const p of m.portals) per.set(p, (per.get(p) ?? 0) + 1);
  }
  const portals = catalog.filter((id) => per.has(id)).map((id) => ({ id, count: per.get(id)! })).sort((a, b) => b.count - a.count);
  return { total: members.length, roles, portals, withoutPortals };
}

export function UsersDashboard({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const members = useApi<{ items: Member[] }>(`${orgApi(org.slug)}/members`);
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim().toLowerCase(), 200);
  const [role, setRole] = useState('');

  if (members.loading && !members.data) return <Loading />;
  if (members.error && !members.data) return <Problem error={members.error} retry={members.reload} />;
  const all = members.data?.items ?? [];
  const names = new Map(session.apps.map((a) => [a.id, a.name]));
  const f = figures(all, session.apps.map((a) => a.id));
  const shown = all.filter((m) => (!search || m.email.toLowerCase().includes(search)) && (!role || m.role === role));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Who is in the organization and what they open. Invite people and change their access in the super-admin."
        actions={<Button component="a" href={session.superadmin.url} color="inherit" variant="outlined">Open {session.superadmin.name}</Button>}
      />
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' } }}>
        <Stat label="Members" value={f.total} />
        <Stat label="Owners" value={f.roles.owner} />
        <Stat label="Admins" value={f.roles.admin} />
        <Stat label="No portal yet" value={f.withoutPortals} hint="Members who cannot open any portal" />
      </Box>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Box sx={{ flex: 1, width: '100%' }}>
          <Card title="Portal access">
            {f.portals.length === 0 ? <Empty>Nobody opens a portal yet.</Empty> : (
              <Stack spacing={1} aria-label="Portal access">
                {f.portals.map((p) => (
                  <Box key={p.id}>
                    <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                      <Typography variant="body2">{names.get(p.id) ?? p.id}</Typography>
                      <Typography variant="body2" color="text.secondary">{p.count} of {f.total}</Typography>
                    </Stack>
                    <LinearProgress variant="determinate" value={f.total ? (p.count / f.total) * 100 : 0} aria-label={`${names.get(p.id) ?? p.id} access`} />
                  </Box>
                ))}
              </Stack>
            )}
          </Card>
        </Box>
        <Box sx={{ flex: 2, width: '100%' }}>
          <Card title="Everyone">
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
              <TextField label="Search by email" value={q} onChange={text(setQ)} size="small" />
              <TextField select label="Role" value={role} onChange={text(setRole)} size="small" sx={{ minWidth: 140 }}>
                <MenuItem value="">Any</MenuItem>
                {Object.entries(ROLE).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
              </TextField>
            </Stack>
            {shown.length === 0 ? <Empty>{all.length === 0 ? 'No members yet.' : 'Nobody matches.'}</Empty> : (
              <Table size="small" aria-label="Members">
                <TableHead>
                  <TableRow>
                    <TableCell>Email</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell>Portals</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown.map((m) => (
                    <TableRow key={m.email}>
                      <TableCell>{m.email}</TableCell>
                      <TableCell><StatusChip label={ROLE[m.role] ?? m.role} tone={m.role === 'member' ? 'neutral' : 'info'} /></TableCell>
                      <TableCell>{m.portals.length === 0 ? '—' : m.portals.map((p) => names.get(p) ?? p).join(', ')}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </Box>
      </Stack>
    </Stack>
  );
}
