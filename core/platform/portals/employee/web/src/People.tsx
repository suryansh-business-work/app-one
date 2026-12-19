/** People: everyone who works here, found by name, department or team, with what each one shows. Chat and calls are not here. */
import { DetailDrawer, KeyValues, SectionHeader, useApi, useParam, usePortal } from '@dashapp/platform-ui';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TablePagination from '@mui/material/TablePagination';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Links, placeOf, WORK_FROM } from './about.tsx';
import { Empty, Loaded, Said } from './common.tsx';
import { directoryPath, photoUrl, type Colleague, type Directory } from './people.ts';

const PAGE = 24;

/** Colleagues whose name, job, team, department, place or email has every word of the search. */
export function found(items: Colleague[], search: string, department: string, team: string): Colleague[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((p) => {
    const all = [p.name, p.email, p.jobTitle, p.department, p.team, p.location, p.city].join(' ').toLowerCase();
    return (!department || p.department === department) && (!team || p.team === team) && words.every((w) => all.includes(w));
  });
}

type PickProps = Readonly<{ label: string; value: string | null; options: string[]; onChange: (value: string) => void }>;
function Pick({ label, value, options, onChange }: PickProps) {
  if (options.length === 0) return null;
  return (
    <TextField select label={label} value={options.find((o) => o === value) ?? ''} onChange={(e) => onChange(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} sx={{ minWidth: 180 }}>
      <MenuItem value="">All</MenuItem>
      {options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
    </TextField>
  );
}

const nameOf = (p: Colleague) => p.name ?? p.email;

function Face({ person, size }: Readonly<{ person: Colleague; size: number }>) {
  const { org } = usePortal();
  return <Avatar src={photoUrl(org.slug, person.email, person.photo)} alt="" sx={{ width: size, height: size }}>{nameOf(person).slice(0, 1).toUpperCase()}</Avatar>;
}

export function People({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const state = useApi<Directory>(directoryPath(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Everyone who works here. Your photo, bio and links are on My record." />
      <Loaded state={state}>{(all) => <Board all={all} />}</Loaded>
    </Stack>
  );
}

function Board({ all }: Readonly<{ all: Directory }>) {
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useParam('department');
  const [team, setTeam] = useParam('team');
  const [email, setEmail] = useParam('person');
  const [page, setPage] = useState(0);
  const rows = found(all.items, search, department ?? '', team ?? '');
  const at = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE) - 1));
  const person = all.items.find((p) => p.email === email);
  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField label="Search people" type="search" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ flex: 1, maxWidth: { sm: 360 } }} />
        <Pick label="Department" value={department} options={all.departments} onChange={setDepartment} />
        <Pick label="Team" value={team} options={all.teams} onChange={setTeam} />
      </Stack>
      <Typography variant="body2" color="text.secondary" role="status">{`${rows.length} ${rows.length === 1 ? 'person' : 'people'}`}</Typography>
      {rows.length === 0 && <Empty>Nobody matches this search.</Empty>}
      <Box component="ul" aria-label="People" sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' }}>
        {rows.slice(at * PAGE, (at + 1) * PAGE).map((p) => (
          <Paper key={p.email} component="li" variant="outlined">
            <ButtonBase onClick={() => setEmail(p.email)} sx={{ width: '100%', height: '100%', p: 2, gap: 1.5, justifyContent: 'flex-start', textAlign: 'left', borderRadius: 'inherit' }}>
              <Face person={p} size={48} />
              <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography component="span" variant="subtitle2" sx={{ display: 'block' }}>{nameOf(p)}</Typography>
                {p.jobTitle && <Typography component="span" variant="body2" sx={{ display: 'block' }}>{p.jobTitle}</Typography>}
                <Typography component="span" variant="body2" color="text.secondary">{[p.department, p.team].filter(Boolean).join(' · ')}</Typography>
              </Box>
            </ButtonBase>
          </Paper>
        ))}
      </Box>
      {rows.length > PAGE && (
        <TablePagination component="div" count={rows.length} page={at} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, next) => setPage(next)} />
      )}
      <DetailDrawer open={Boolean(person)} onClose={() => setEmail('')} title={person ? nameOf(person) : ''} subtitle={person?.jobTitle ?? undefined}>
        {person && <About person={person} />}
      </DetailDrawer>
    </>
  );
}

function About({ person: p }: Readonly<{ person: Colleague }>) {
  return (
    <Stack spacing={2}>
      <Face person={p} size={96} />
      <Said>{p.bio}</Said>
      <KeyValues
        items={[
          ['Email', <Link key="mail" variant="body2" href={`mailto:${p.email}`}>{p.email}</Link>],
          ['Department', p.department], ['Team', p.team], ['Manager', p.manager], ['Office', p.location],
          ['Works from', WORK_FROM[p.workFrom ?? '']], ['Place', placeOf(p)],
        ]}
      />
      <Links links={p.links} />
    </Stack>
  );
}
