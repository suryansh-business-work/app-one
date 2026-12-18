import Refresh from '@mui/icons-material/Refresh';
import { Alert, Box, Button, Card, CardContent, IconButton, Skeleton, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import type { PortalDef } from '../../../server/portals/types.ts';
import { useApi } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { portalApi, viewerTimeZone, type PortalInsights, type PortalState } from './api.ts';
import { HealthChips } from './HealthChips.tsx';
import { KpiTiles } from './KpiTiles.tsx';
import { SpecChart } from './SpecChart.tsx';

type Props = Readonly<{ projectId: string; portal: PortalDef; state: PortalState; onOpenSection: (section: string) => void }>;

/** A portal's dashboard: KPIs and charts from its definition, plus the health of its integrations. */
export function OverviewSection({ projectId, portal, state, onOpenSection }: Props) {
  const [days, setDays] = useState(30);
  const { data, error, loading, reload } = useApi<PortalInsights>(`${portalApi(projectId, portal.id)}/insights?days=${days}&tz=${encodeURIComponent(viewerTimeZone)}`);
  const hasIntegrations = state.integrations.length > 0;

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>{portal.description}</Typography>
        <ToggleButtonGroup size="small" exclusive value={days} onChange={(_, value: number | null) => value && setDays(value)} aria-label="Date range for trends">
          {[7, 30, 90].map((value) => <ToggleButton key={value} value={value}>{value} days</ToggleButton>)}
        </ToggleButtonGroup>
        {data && <Typography variant="caption" color="text.secondary">Updated {formatDateTime(data.generatedAt)}</Typography>}
        <Tooltip title="Refresh"><IconButton onClick={() => void reload()} disabled={loading} aria-label="Refresh overview"><Refresh fontSize="small" /></IconButton></Tooltip>
      </Stack>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={360} />}
      {data && <KpiTiles kpis={data.kpis} />}
      {hasIntegrations && (
        <Card>
          <CardContent>
            <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Integrations</Typography>
              <Button variant="outlined" onClick={() => onOpenSection(portal.sections.find((s) => s.kind === 'integrations')?.id ?? 'integrations')}>Manage</Button>
            </Stack>
            <HealthChips items={state.integrations} />
          </CardContent>
        </Card>
      )}
      {data && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2 }}>
          {data.charts.map((chart) => <SpecChart key={chart.id} spec={chart} />)}
        </Box>
      )}
    </Stack>
  );
}
