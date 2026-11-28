import ArrowOutward from '@mui/icons-material/ArrowOutward';
import { Alert, Box, Button, Card, CardContent, Stack, Typography, useTheme } from '@mui/material';
import { Link } from 'react-router-dom';
import { PORTALS, portalPath } from '../../../server/portals/registry.ts';
import type { PortalSummary } from '../../../server/portals/summary.ts';
import { formatValue, seriesColor } from '../portal/chartTheme.ts';
import { HealthChips } from '../portal/HealthChips.tsx';
import { PortalIcon } from '../portal/icons.tsx';

/** A 30-day sparkline of records added, drawn as thin columns in the portal's series colour. */
function Sparkline({ data, color, label }: Readonly<{ data: number[]; color: string; label: string }>) {
  const max = Math.max(1, ...data);
  return (
    <Box role="img" aria-label={label} sx={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: 28 }}>
      {data.map((value, i) => <Box key={i} sx={{ flex: 1, height: `${Math.max(value ? 12 : 4, (value / max) * 100)}%`, bgcolor: value ? color : 'divider', borderRadius: '2px 2px 0 0' }} />)}
    </Box>
  );
}

/** One card per portal: what it is for, its headline numbers, integration health and recent activity. */
export function PortalCards({ projectId, portals }: Readonly<{ projectId: string; portals: PortalSummary[] | null }>) {
  const mode = useTheme().palette.mode;
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 2 }}>
      {PORTALS.map((portal, index) => {
        const summary = portals?.find((item) => item.id === portal.id);
        const added = summary ? summary.activity.reduce((total, value) => total + value, 0) : 0;
        return (
          <Card key={portal.id} sx={{ display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 34, height: 34, borderRadius: 1, display: 'grid', placeItems: 'center', border: 1, borderColor: 'divider', bgcolor: 'action.hover' }}><PortalIcon icon={portal.icon} fontSize="small" /></Box>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600 }}>{portal.name}</Typography>
                  <Typography variant="caption" color="text.secondary">{portal.tagline}</Typography>
                </Box>
              </Stack>
              {summary?.error && <Alert severity="error" sx={{ py: 0 }}>{summary.error}</Alert>}
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
                {(summary?.kpis ?? []).slice(0, 3).map((kpi) => (
                  <Box key={kpi.id} title={kpi.hint}>
                    <Typography variant="h6" component="p" sx={{ lineHeight: 1.2 }}>{formatValue(kpi.value, kpi.format, kpi.currency, true)}</Typography>
                    <Typography variant="caption" color="text.secondary">{kpi.label}</Typography>
                  </Box>
                ))}
              </Box>
              {summary && summary.integrations.length > 0 && <HealthChips items={summary.integrations} />}
              {summary && (
                <Box>
                  <Sparkline data={summary.activity} color={seriesColor(mode, index)} label={`${added} records added to ${portal.name} in the last 30 days`} />
                  <Typography variant="caption" color="text.secondary">{added} added in 30 days · {summary.records} total</Typography>
                </Box>
              )}
              <Box sx={{ flexGrow: 1 }} />
              <Button variant="outlined" endIcon={<ArrowOutward />} component={Link} to={portalPath(projectId, portal.id)} sx={{ alignSelf: 'flex-start' }}>Open {portal.name}</Button>
            </CardContent>
          </Card>
        );
      })}
    </Box>
  );
}
