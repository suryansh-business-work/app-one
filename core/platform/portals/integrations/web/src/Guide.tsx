import { SectionHeader } from '@dashapp/platform-ui';
import { Box, Card, Stack, Typography } from '@mui/material';

const FLOWS = [
  {
    portal: 'Communications',
    what: 'Messages (WhatsApp, SMS, email)',
    how: 'Create a message with status Queued. Integrations sends it through the default connection for its channel and sets it to Sent or Failed.',
  },
  {
    portal: 'CRM',
    what: 'Calls',
    how: 'Log a call with status Queued. Your phone rings first, then the customer; the call shows Initiated, then Completed or Failed.',
  },
  {
    portal: 'Marketing',
    what: 'Social posts',
    how: 'Set a post to Queued. It is published to the chosen network and the post link is saved on it.',
  },
  {
    portal: 'Any portal',
    what: 'Maps',
    how: 'Address fields and map views use the default map connection: Google Maps, Mapbox, or Leaflet with OpenStreetMap.',
  },
];

const STEPS = [
  ['Connect', 'Pick a provider, follow its "Before you start" steps and paste the keys. Sign-in providers open their consent screen.'],
  ['Test', 'Test checks the keys with the provider. Send test sends one real message, call or post.'],
  ['Choose', 'One connection per channel is the default. Limit a connection to some portals if, say, only Support may use a number.'],
  ['Send', 'Portals never hold provider keys. They queue a request over the event bus; Integrations sends it and reports back.'],
] as const;

/** How the other portals use the connections made here. */
export function Guide({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Keys stay here, encrypted. Other portals ask Integrations to send, and see the result on their own records." />
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' } }}>
        {STEPS.map(([name, text], i) => (
          <Card key={name} variant="outlined" sx={{ p: 1.25 }}>
            <Typography variant="caption" color="primary" sx={{ fontWeight: 700 }}>
              {i + 1}
            </Typography>
            <Typography variant="subtitle2">{name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {text}
            </Typography>
          </Card>
        ))}
      </Box>
      <Card variant="outlined">
        {FLOWS.map((f) => (
          <Box key={f.what} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '180px 1fr' }, gap: { xs: 0.25, sm: 1.5 }, px: 1.5, py: 1, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
            <Box>
              <Typography variant="subtitle2">{f.what}</Typography>
              <Typography variant="caption" color="text.secondary">
                {f.portal}
              </Typography>
            </Box>
            <Typography variant="body2" color="text.secondary">
              {f.how}
            </Typography>
          </Box>
        ))}
      </Card>
      <Typography variant="body2" color="text.secondary">
        Every send is logged under Deliveries with the provider's reference, or its error in its own words.
      </Typography>
    </Stack>
  );
}
