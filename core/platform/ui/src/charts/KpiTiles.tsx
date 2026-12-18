import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Typography from '@mui/material/Typography';
import { formatValue } from '../format.ts';
import type { KpiValue } from '../types.ts';

/** Headline numbers as stat tiles: label, compact value and what it counts. */
export function KpiTiles({ kpis }: Readonly<{ kpis: KpiValue[] }>) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(200px, 100%), 1fr))', gap: 2 }}>
      {kpis.map((kpi) => (
        <Card key={kpi.id}>
          <CardContent>
            <Typography variant="body2" color="text.secondary" noWrap title={kpi.label}>{kpi.label}</Typography>
            <Typography component="p" sx={{ fontSize: '1.625rem', lineHeight: 1.3, fontWeight: 700, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums', my: 0.5 }} title={formatValue(kpi.value, kpi.format, kpi.currency)}>
              {formatValue(kpi.value, kpi.format, kpi.currency, true)}
            </Typography>
            <Typography variant="caption" component="p">{kpi.hint}</Typography>
          </CardContent>
        </Card>
      ))}
    </Box>
  );
}
