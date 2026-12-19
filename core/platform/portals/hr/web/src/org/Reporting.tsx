/** Who reports to whom, from the employee records: a tree to fold and zoom, and everyone who stands outside it. */
import { descendants, Empty, sectionPath, TreeEditor, useApi, type TreeNode } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState, type MouseEvent } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { hrApi } from '../api.ts';
import { Loaded } from '../common.tsx';

type Person = { id: string; name: string; jobTitle: string | null; department: string | null; status: string; manager: string | null; team: string | null };

const SIZES = [50, 65, 80, 100, 125, 150];
const reportsText = (n: number) => `${n} ${n === 1 ? 'report' : 'reports'}`;

function Tree({ org, people }: Readonly<{ org: string; people: Person[] }>) {
  const navigate = useNavigate();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [size, setSize] = useState(100);
  const [find, setFind] = useState('');
  const { nodes, leads, alone } = useMemo(() => {
    const led = new Map<string, number>();
    for (const p of people) if (p.manager) led.set(p.manager, (led.get(p.manager) ?? 0) + 1);
    const placed = people.filter((p) => p.manager || led.has(p.id));
    return {
      leads: led,
      alone: people.filter((p) => !placed.includes(p)),
      nodes: placed.map((p): TreeNode => ({ id: p.id, parentId: p.manager, title: p.name, subtitle: [p.jobTitle, p.department, p.team].filter(Boolean).join(' · ') })),
    };
  }, [people]);

  const hidden = new Set([...folded].flatMap((id) => [...descendants(nodes, id)]));
  const words = find.trim().toLowerCase();
  const found = nodes.find((n) => words && n.title.toLowerCase().includes(words));
  const shown = nodes.filter((n) => !hidden.has(n.id) || (found && (n.id === found.id || descendants(nodes, n.id).has(found.id))));
  const profile = (id: string) => `${sectionPath(org, 'people')}?employee=${encodeURIComponent(id)}`;
  const fold = (event: MouseEvent, id: string) => {
    event.stopPropagation();
    setFolded((now) => new Set(now.has(id) ? [...now].filter((x) => x !== id) : [...now, id]));
  };
  const step = (by: number) => setSize(SIZES[SIZES.indexOf(size) + by]!);

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField label="Find someone" value={find} onChange={(e) => setFind(e.target.value)} helperText={words && !found ? 'Nobody in the chart has this name.' : undefined} sx={{ minWidth: 220 }} />
        <Button color="inherit" variant="outlined" onClick={() => setFolded(new Set())}>Open all</Button>
        <Button color="inherit" variant="outlined" onClick={() => setFolded(new Set(leads.keys()))}>Fold all</Button>
        <Button color="inherit" variant="outlined" disabled={size === SIZES[0]} onClick={() => step(-1)}>Smaller</Button>
        <Typography variant="body2" aria-live="polite">{size}%</Typography>
        <Button color="inherit" variant="outlined" disabled={size === SIZES.at(-1)} onClick={() => step(1)}>Larger</Button>
      </Stack>
      {nodes.length === 0 ? <Empty>Nobody reports to anyone yet. Set “Reports to” on the employee records.</Empty> : (
        <Box sx={{ zoom: size / 100, overflowX: 'auto' }}>
          <TreeEditor
            nodes={shown} selected={found?.id} onSelect={(n) => navigate(profile(n.id))}
            extra={(n) => leads.has(n.id) && (
              <Button size="small" color="inherit" aria-expanded={!folded.has(n.id)} aria-label={`${reportsText(leads.get(n.id)!)} of ${n.title}`} onClick={(e) => fold(e, n.id)}>
                {reportsText(leads.get(n.id)!)}
              </Button>
            )}
          />
        </Box>
      )}
      {alone.length > 0 && (
        <Stack component="section" spacing={1} aria-label="Outside the chart">
          <Typography variant="h3">Outside the chart</Typography>
          <Typography variant="body2" color="text.secondary">They report to nobody and nobody reports to them.</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {alone.map((p) => <li key={p.id}><Link variant="body2" component={RouterLink} to={profile(p.id)}>{p.name}</Link></li>)}
          </Box>
        </Stack>
      )}
    </Stack>
  );
}

export function Reporting({ org }: Readonly<{ org: string }>) {
  const state = useApi<{ people: Person[] }>(hrApi(org, 'reporting'));
  return <Loaded state={state}>{({ people }) => <Tree org={org} people={people} />}</Loaded>;
}
