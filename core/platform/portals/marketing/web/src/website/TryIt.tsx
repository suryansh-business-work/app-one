/** A visit that never happens: what one page shows on a phone or a computer at a moment, what stays away and why. */
import { Card, Form, formatDateTime, FormAutocomplete, FormDateTime, FormSelect, FormSubmit, FormText, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Empty, instant } from '../common.tsx';
import { visitSchema } from '../schemas.ts';
import { DEVICES, KINDS, tryVisit, type Visit, type WebCampaign } from './api.ts';
import { Preview } from './Preview.tsx';

/** `started`: a campaign to treat as started, to try a draft. */
export function TryIt({ campaigns, started, onOpen }: Readonly<{ campaigns: WebCampaign[]; started?: WebCampaign; onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const [seen, setSeen] = useState<Visit | null>(null);
  const first = started?.pages[0]?.replace(/\*$/, '');
  const form = useSchemaForm(visitSchema, {
    defaultValues: { page: first || '/', device: 'mobile', at: '', closed: [] as string[] },
    onSubmit: async (v) => setSeen(await tryVisit(org.slug, { ...v, at: instant(v.at), started: started?.id ?? '' })),
  });
  return (
    <Stack spacing={2}>
      <Card title="Try a visit">
        <Form form={form} label="Try a visit">
          <Typography variant="body2" color="text.secondary">
            {started && started.state !== 'live' ? 'As if this campaign were started. ' : ''}Nothing is shown to anybody and nothing is counted.
          </Typography>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
            <FormText name="page" label="Page" hint="A path like / or /sale" />
            <FormSelect name="device" label="Device" options={[{ value: 'mobile', label: DEVICES.mobile! }, { value: 'desktop', label: DEVICES.desktop! }]} />
            <FormDateTime name="at" label="At (optional)" hint="Empty: now" />
            <FormAutocomplete name="closed" multiple label="Closed a moment ago (optional)" options={campaigns.map((c) => ({ value: c.id, label: c.name }))} />
          </Box>
          <div><FormSubmit busyLabel="Looking…">See what shows</FormSubmit></div>
        </Form>
      </Card>
      {seen && (
        <Card title={`On ${seen.page}, ${formatDateTime(seen.at)}`}>
          {seen.off && <Alert severity="warning" sx={{ mb: 2 }}>Everything is switched off under Script and safety.</Alert>}
          {seen.shows.length === 0 && <Empty>Nothing shows.</Empty>}
          <Stack spacing={3}>
            {seen.shows.map((s) => (
              <Box key={s.id} component="section" aria-label={s.name}>
                <Typography variant="subtitle1" component="h3">{s.name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{KINDS[s.kind]}. {s.when}.</Typography>
                <Preview campaign={s.campaign} variant={s.campaign.variants.find((v) => v.id === s.campaign.winner) ?? s.campaign.variants[0]!} />
              </Box>
            ))}
          </Stack>
        </Card>
      )}
      {seen && seen.away.length > 0 && (
        <Card title="What stays away">
          <Stack component="ul" spacing={0.5} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {seen.away.map((a) => (
              <Box key={a.id} component="li" sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                <Button onClick={() => onOpen(a.id)} sx={{ minHeight: 44 }}>{a.name}</Button>
                <Typography variant="body2">{a.why}.</Typography>
              </Box>
            ))}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
