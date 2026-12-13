import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import type { IntegrationState } from '../../server/integrations.ts';
import { useApi } from '../api.ts';
import { IntegrationGrid } from '../components/integrations/IntegrationGrid.tsx';

/** Portal-wide integrations: shared accounts and the default staging and production settings every app can inherit. */
export function IntegrationsPage() {
  const { data, error, reload, setData } = useApi<IntegrationState[]>('/integrations');

  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={480} />;

  const replace = (state: IntegrationState) => setData((current) => current?.map((item) => (item.id === state.id ? state : item)) ?? current);

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h4" component="h2">Integrations</Typography>
        <Typography variant="body2" color="text.secondary">
          Global settings for every app. Store and tool accounts are shared; services have separate staging and production settings that each app inherits or customizes in its own Integrations tab. In each slot the default integration, when active, is the one in use. Secrets are encrypted and never shown again.
        </Typography>
      </Box>
      <IntegrationGrid target={{ scope: 'global' }} states={data} onChange={replace} onStates={setData} onReload={() => void reload()} />
    </Stack>
  );
}
