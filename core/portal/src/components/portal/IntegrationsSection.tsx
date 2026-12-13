import { Alert, Button, Skeleton, Stack, Typography } from '@mui/material';
import type { IntegrationState } from '../../../server/integrations.ts';
import type { PortalDef } from '../../../server/portals/types.ts';
import { useApi } from '../../api.ts';
import { IntegrationGrid } from '../integrations/IntegrationGrid.tsx';

/** The integrations a portal manages, with the same tiles, configure dialog and tests as the app's Integrations tab. */
export function IntegrationsSection({ projectId, portal, onChanged }: Readonly<{ projectId: string; portal: PortalDef; onChanged: () => void }>) {
  const { data, error, reload, setData } = useApi<IntegrationState[]>(`/projects/${projectId}/integrations`);
  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={320} />;
  const replace = (state: IntegrationState) => {
    setData((current) => current?.map((item) => (item.id === state.id ? state : item)) ?? current);
    onChanged();
  };
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">
        Turn on what this app uses. Each service inherits the global settings or is customized for this app, separately for staging and production.
      </Typography>
      <IntegrationGrid target={{ scope: 'app', appId: projectId }} states={data} onChange={replace} only={portal.integrations}
        onStates={(list) => { setData(list); onChanged(); }} onReload={() => { void reload(); onChanged(); }} />
    </Stack>
  );
}
