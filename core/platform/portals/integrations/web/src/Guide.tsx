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
    how: 'Address fields and map views use the default map connection: Google Maps, Mapbox, MapTiler, HERE, TomTom, or Leaflet with OpenStreetMap.',
  },
];

const STEPS = [
  ['Connect', 'Pick a group on the left, then a provider. Follow its "Before you start" steps and paste the keys; sign-in providers open their consent screen.'],
  ['Test', 'Test checks the keys with the provider; every test is kept in the Test log. Send test, Upload or Try a prompt does one real thing.'],
  ['Choose', 'Each slot (WhatsApp, SMS, storage…) uses one connection: its default, while switched on and working. Making another the default replaces it, so two never send.'],
  ['Move', 'Download one connection or all of them as a file, keys sealed by a passphrase, and upload it into another organization.'],
  ['Ask', 'Missing a provider? Request an integration; the platform team answers under Requests.'],
] as const;

/** How the other portals use the connections made here. */
export function Guide({ title }: Readonly<{ title: string }>) {
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Keys stay here, encrypted. Other portals ask Integrations to send, upload or ask, and see the result on their own records." />
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(5, 1fr)' } }}>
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
        Every send, upload and prompt is logged under Deliveries with the provider's reference, or its error in its own words. Storage, app store, code, DNS, analytics and AI
        connections are kept and tested here, ready for the portals that use them.
      </Typography>
    </Stack>
  );
}
