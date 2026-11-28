import CheckCircle from '@mui/icons-material/CheckCircle';
import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import { getDef } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import type { ProjectConfig } from '../../../server/projectConfig.ts';
import { useApi, vscodeUrl } from '../../api.ts';
import { monoFont } from '../../theme.ts';
import { BrandIcon } from '../integrations/BrandIcon.tsx';

/** The scaffold folders the create-app skill makes, each with an Open in VS Code link. */
export function ProjectFolders({ config }: Readonly<{ config: ProjectConfig }>) {
  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h3" gutterBottom>Structure</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Folders the create-app skill is expected to create.</Typography>
        {config.folders.map((folder) => (
          <Stack key={folder.name} direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 0.75 }}>
            {folder.exists ? <CheckCircle color="success" fontSize="small" /> : <ErrorOutline color="warning" fontSize="small" />}
            <Typography sx={{ fontFamily: monoFont, flexGrow: 1 }}>{folder.name}/</Typography>
            {folder.exists ? <Button size="small" startIcon={<OpenInNew />} href={vscodeUrl(folder.path)}>Open</Button> : <Typography variant="caption" color="text.secondary">Missing</Typography>}
          </Stack>
        ))}
      </CardContent>
    </Card>
  );
}

/** Every integration the app has enabled, across all portals. */
export function EnabledIntegrations({ projectId, onManage }: Readonly<{ projectId: string; onManage: () => void }>) {
  const { data: integrations } = useApi<IntegrationState[]>(`/projects/${projectId}/integrations`);
  const enabled = integrations?.filter((state) => state.enabled) ?? [];
  return (
    <Card>
      <CardContent>
        <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
          <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Integrations</Typography>
          {integrations && <Chip size="small" variant="outlined" color="primary" label={`${enabled.length} enabled`} />}
        </Stack>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mb: 2 }}>
          {enabled.map((state) => {
            const def = getDef(state.id);
            return def ? <Chip key={state.id} size="small" avatar={<BrandIcon def={def} size={20} />} label={def.name} /> : null;
          })}
          {integrations && enabled.length === 0 && <Typography variant="body2" color="text.secondary">No integrations enabled yet.</Typography>}
        </Stack>
        <Button variant="outlined" onClick={onManage}>Manage integrations</Button>
      </CardContent>
    </Card>
  );
}
