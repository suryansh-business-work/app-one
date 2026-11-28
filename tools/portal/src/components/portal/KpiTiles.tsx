import { Box, Card, CardContent, Typography } from '@mui/material';
import type { KpiValue } from '../../../server/portals/types.ts';
import { formatValue } from './chartTheme.ts';

/** Headline numbers as stat tiles: label, compact value and what it counts. */
export function KpiTiles({ kpis }: Readonly<{ kpis: KpiValue[] }>) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 2 }}>
      {kpis.map((kpi) => (
        <Card key={kpi.id}>
          <CardContent>
            <Typography variant="body2" color="text.secondary">{kpi.label}</Typography>
            <Typography variant="h5" component="p" sx={{ my: 0.5 }} title={formatValue(kpi.value, kpi.format, kpi.currency)}>
              {formatValue(kpi.value, kpi.format, kpi.currency, true)}
            </Typography>
            <Typography variant="caption" color="text.secondary">{kpi.hint}</Typography>
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}
