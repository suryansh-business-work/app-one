/** Businesses a search found that are not on the list yet: add them or take them away. */
import { Card, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty, Loading, plural, Problem, useRun } from '../common.tsx';
import { candidatesPath, decideCandidate, discover, setupPath, type Candidates, type Setup } from './api.ts';

export function Found({ onAdded }: Readonly<{ onAdded: () => void }>) {
  const { org } = usePortal();
  const setup = useApi<Setup>(setupPath(org.slug));
  const list = useApi<Candidates>(candidatesPath(org.slug));
  const [words, setWords] = useState<{ what?: string; area?: string }>({});
  const [said, setSaid] = useState('');
  const [busy, run] = useRun();
  const error = setup.error ?? list.error;
  const retry = () => {
    setup.reload();
    list.reload();
  };
  if (!setup.data || !list.data) return error ? <Problem error={error} retry={retry} /> : <Loading />;
  const { what, area } = { what: setup.data.what, area: setup.data.area, ...words };
  const search = async () => {
    await run(async () => {
      const r = await discover(org.slug, { what, area });
      setSaid(`${plural(r.found!, 'business', 'businesses')} found, ${r.added} new.`);
    });
    list.reload();
  };
  const decide = async (id: string, decision: 'add' | 'dismiss') => {
    await run(() => decideCandidate(org.slug, id, decision), decision === 'add' ? 'Added to your competitors.' : 'It will not come back.');
    list.reload();
    onAdded();
  };
  return (
    <Stack spacing={2}>
      <Card title="Search for businesses like yours">
        {setup.data.connected.length === 0 && <Typography variant="body2" sx={{ mb: 1.5 }}>Connect a places search or a web search in the Integrations portal first.</Typography>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
          <TextField size="small" label="What to look for" value={what} onChange={(e) => setWords({ ...words, what: e.target.value })} />
          <TextField size="small" label="Where" value={area} onChange={(e) => setWords({ ...words, area: e.target.value })} />
          <Button variant="contained" disabled={busy || !what.trim() || setup.data.connected.length === 0} onClick={() => void search()}>Search</Button>
        </Stack>
        <Typography role="status" variant="body2" sx={{ mt: 1.5 }}>{said}</Typography>
      </Card>
      {list.data.items.length === 0 && <Empty>Nobody is waiting for a decision.</Empty>}
      {list.data.items.map((c) => (
        <Card key={c.id}>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Box sx={{ flexGrow: 1, minWidth: 200 }}>
              <Typography variant="h3" component="h3">{c.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {[c.category, c.place, c.rating !== null && `${c.rating} stars from ${plural(c.reviews ?? 0, 'rating', 'ratings')}`].filter(Boolean).join(' · ')}
              </Typography>
              {c.website && <Link variant="body2" href={c.website} target="_blank" rel="noopener noreferrer">{c.website}</Link>}
            </Box>
            <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void decide(c.id, 'add')} aria-label={`Add ${c.name}`}>Add</Button>
            <Button color="inherit" disabled={busy} onClick={() => void decide(c.id, 'dismiss')} aria-label={`Not a competitor: ${c.name}`}>Not a competitor</Button>
          </Stack>
        </Card>
      ))}
    </Stack>
  );
}
