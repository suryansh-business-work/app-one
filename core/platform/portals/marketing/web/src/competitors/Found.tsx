/** Businesses a search found that are not on the list yet: add them or take them away. */
import { Card, Form, FormSubmit, FormText, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty, Loading, plural, Problem, useRun } from '../common.tsx';
import { searchSchema } from '../schemas.ts';
import { candidatesPath, decideCandidate, discover, setupPath, type Candidates, type Setup } from './api.ts';

export function Found({ onAdded }: Readonly<{ onAdded: () => void }>) {
  const { org } = usePortal();
  const setup = useApi<Setup>(setupPath(org.slug));
  const list = useApi<Candidates>(candidatesPath(org.slug));
  const [said, setSaid] = useState('');
  const [busy, run] = useRun();
  const form = useSchemaForm(searchSchema, {
    defaultValues: { what: '', area: '' },
    values: setup.data ? { what: setup.data.what, area: setup.data.area } : undefined,
    onSubmit: async (values) => {
      const r = await discover(org.slug, values);
      setSaid(`${plural(r.found!, 'business', 'businesses')} found, ${r.added} new.`);
      list.reload();
    },
  });
  const error = setup.error ?? list.error;
  const retry = () => {
    setup.reload();
    list.reload();
  };
  if (!setup.data || !list.data) return error ? <Problem error={error} retry={retry} /> : <Loading />;
  const decide = async (id: string, decision: 'add' | 'dismiss') => {
    await run(() => decideCandidate(org.slug, id, decision), decision === 'add' ? 'Added to your competitors.' : 'It will not come back.');
    list.reload();
    onAdded();
  };
  return (
    <Stack spacing={2}>
      <Card title="Search for businesses like yours">
        {setup.data.connected.length === 0 && <Typography variant="body2" sx={{ mb: 1.5 }}>Connect a places search or a web search in the Integrations portal first.</Typography>}
        <Form form={form}>
          <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr auto' } }}>
            <FormText name="what" label="What to look for" />
            <FormText name="area" label="Where" />
            <FormSubmit busyLabel="Searching…" disabled={setup.data.connected.length === 0}>Search</FormSubmit>
          </Box>
        </Form>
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
