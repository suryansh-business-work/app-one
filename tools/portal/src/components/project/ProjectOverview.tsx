import CheckCircle from '@mui/icons-material/CheckCircle';
import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { getDef } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import type { ProjectConfig } from '../../../server/projectConfig.ts';
import { useApi, vscodeUrl } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { monoFont } from '../../theme.ts';
import { BrandIcon } from '../integrations/BrandIcon.tsx';
import { StatusChip } from '../StatusChip.tsx';

function Row({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', py: 1.1, gap: 2, borderBottom: 1, borderColor: 'divider' }}>
      <Typography color="text.secondary" variant="body2">{label}</Typography>
      <Box sx={{ fontWeight: 600, fontSize: 14, textAlign: 'right', minWidth: 0, wordBreak: 'break-all' }}>{children}</Box>
    </Stack>
  );
}

export function ProjectOverview({ config, onOpenIntegrations }: Readonly<{ config: ProjectConfig; onOpenIntegrations: () => void }>) {
  const { project, folders } = config;
  const { data: integrations } = useApi<IntegrationState[]>(`/projects/${project.id}/integrations`);
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>
      <Card>
        <CardContent>
          <Typography variant="h6" component="h3" gutterBottom>Project</Typography>
          <Row label="Name">{project.displayName}</Row>
          <Row label="Folder name"><span style={{ fontFamily: monoFont }}>{project.slug}</span></Row>
          <Row label="Status"><StatusChip status={project.status} /></Row>
          <Row label="Created with">{project.agent === 'claude' ? 'Claude Code' : 'Codex'}</Row>
          <Row label="Started">{formatDateTime(project.startedAt)}</Row>
          <Row label="Finished">{project.endedAt ? formatDateTime(project.endedAt) : '—'}</Row>
          <Row label="Location"><span style={{ fontFamily: monoFont, fontSize: 12 }}>{project.projectDir}</span></Row>
        </CardContent>
      </Card>
      <Stack spacing={2}>
        <Card>
          <CardContent>
            <Typography variant="h6" component="h3" gutterBottom>Structure</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Folders the create-app skill is expected to create.</Typography>
            {folders.map((folder) => (
              <Stack key={folder.name} direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 0.75 }}>
                {folder.exists ? <CheckCircle color="success" fontSize="small" /> : <ErrorOutline color="warning" fontSize="small" />}
                <Typography sx={{ fontFamily: monoFont, flexGrow: 1 }}>{folder.name}/</Typography>
                {folder.exists ? (
                  <Button size="small" startIcon={<OpenInNew />} href={vscodeUrl(folder.path)}>Open</Button>
                ) : (
                  <Typography variant="caption" color="text.secondary">Missing</Typography>
                )}
              </Stack>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Integrations</Typography>
              {integrations && <Chip size="small" variant="outlined" color="primary" label={`${integrations.filter((s) => s.enabled).length} enabled`} />}
            </Stack>
            <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', gap: 0.75, mb: 2 }}>
              {integrations?.filter((s) => s.enabled).map((s) => {
                const def = getDef(s.id);
                return def ? <Chip key={s.id} size="small" avatar={<BrandIcon def={def} size={20} />} label={def.name} /> : null;
              })}
              {integrations && !integrations.some((s) => s.enabled) && <Typography variant="body2" color="text.secondary">No integrations enabled yet.</Typography>}
            </Stack>
            <Button variant="outlined" onClick={onOpenIntegrations}>Manage integrations</Button>
          </CardContent>
        </Card>
      </Stack>
    </Box>
  );
}
