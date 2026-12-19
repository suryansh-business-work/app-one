import Refresh from '@mui/icons-material/Refresh';
import { Alert, Box, Button, IconButton, Skeleton, Stack, Tooltip, Typography } from '@mui/material';
import type { ProjectConfig } from '../../../server/projectConfig.ts';
import { useApi } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { viewerTimeZone, type ProjectSummary } from '../portal/api.ts';
import { SpecChart } from '../portal/SpecChart.tsx';
import { AppBrief } from './AppBrief.tsx';
import { PortalCards } from './PortalCards.tsx';
import { EnabledIntegrations, ProjectFolders } from './ProjectStructure.tsx';

/**
 * The app overview: brief info, activity and integration-health charts, one card per portal with its headline numbers,
 * featured portal charts, then the scaffold structure and integrations.
 */
export function ProjectOverview({ config, onOpenIntegrations }: Readonly<{ config: ProjectConfig; onOpenIntegrations: () => void }>) {
  const projectId = config.project.id;
  const { data, error, loading, reload } = useApi<ProjectSummary>(`/projects/${projectId}/portals/summary?tz=${encodeURIComponent(viewerTimeZone)}`);
  const activity = data?.charts.find((chart) => chart.id === 'activity');
  const others = data?.charts.filter((chart) => chart.id !== 'activity') ?? [];

  return (
    <Stack spacing={2.5}>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>Could not load the app summary: {error}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '5fr 7fr' }, gap: 2, alignItems: 'stretch' }}>
        <AppBrief config={config} brief={data?.brief ?? null} />
        {activity ? <SpecChart spec={activity} height={300} /> : !error && <Skeleton variant="rounded" height={380} />}
      </Box>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Portals</Typography>
        {data && <Typography variant="caption" color="text.secondary">Updated {formatDateTime(data.generatedAt)}</Typography>}
        <Tooltip title="Refresh"><IconButton onClick={() => void reload()} disabled={loading} aria-label="Refresh overview"><Refresh fontSize="small" /></IconButton></Tooltip>
      </Stack>
      <PortalCards projectId={projectId} portals={data?.portals ?? null} />
      {others.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2 }}>
          {others.map((chart) => <SpecChart key={chart.id} spec={chart} />)}
        </Box>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2, alignItems: 'start' }}>
        <ProjectFolders config={config} />
        <EnabledIntegrations projectId={projectId} onManage={onOpenIntegrations} />
      </Box>
    </Stack>
  );
}
