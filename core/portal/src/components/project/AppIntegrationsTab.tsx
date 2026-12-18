import { Alert, Button, Skeleton, Stack, Typography } from '@mui/material';
import type { IntegrationState } from '../../../server/integrations.ts';
import { useApi } from '../../api.ts';
import { IntegrationGrid } from '../integrations/IntegrationGrid.tsx';
import { DnsPanel } from './DnsPanel.tsx';
import { EnvironmentPanel } from './EnvironmentPanel.tsx';

/** Per-app integrations: enable, inherit or customize each service per environment, then deliver the result. */
export function AppIntegrationsTab({ projectId, projectName }: Readonly<{ projectId: string; projectName: string }>) {
  const { data, error, reload, setData } = useApi<IntegrationState[]>(`/projects/${projectId}/integrations`);

  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={420} />;

  const replace = (state: IntegrationState) => setData((current) => current?.map((item) => (item.id === state.id ? state : item)) ?? current);
  // Changes to any integration refresh the environment summary.
  const refreshKey = data.map((s) => `${s.id}:${s.enabled ? 1 : 0}:${s.isDefault ? 1 : 0}:${s.mode}:${Object.values(s.envs).map((e) => e?.updatedAt ?? 0).join('.')}`).join('|');
  const dnsEnabled = data.some((s) => s.id === 'dns' && s.enabled);

  return (
    <Stack spacing={2.5}>
      <Typography variant="body2" color="text.secondary">
        Turn on what this app uses. Each service either inherits the global settings or is customized for this app, separately for staging and production.
      </Typography>
      <IntegrationGrid target={{ scope: 'app', appId: projectId }} states={data} onChange={replace} onStates={setData} onReload={() => void reload()} />
      <EnvironmentPanel projectId={projectId} refreshKey={refreshKey} />
      {dnsEnabled && <DnsPanel projectId={projectId} projectName={projectName} />}
    </Stack>
  );
}
