import Refresh from '@mui/icons-material/Refresh';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import { useMemo } from 'react';
import { translateSummary } from '../i18n/definition.ts';
import { t } from '../i18n/texts.ts';
import { summaryPath, useApi } from '../api.ts';
import { ChartGrid } from '../charts/SpecChart.tsx';
import { KpiTiles } from '../charts/KpiTiles.tsx';
import { usePortal } from '../context.ts';
import type { Summary } from '../types.ts';
import { SectionHeader } from './SectionHeader.tsx';

/** The portal's dashboard: KPI tiles and charts, computed for the viewer's time zone and date. */
export function OverviewSection() {
  const { definition, org } = usePortal();
  const path = useMemo(() => summaryPath(org.slug), [org.slug]);
  const { data: summary, error, loading, reload } = useApi<Summary>(path);
  const data = useMemo(() => summary && translateSummary(summary, definition), [summary, definition]);

  return (
    <Stack spacing={1.5}>
      <SectionHeader
        title={definition.name} description={definition.description}
        actions={<Tooltip title={t('Refresh')}><IconButton aria-label={t('Refresh overview')} onClick={reload} disabled={loading}><Refresh fontSize="small" /></IconButton></Tooltip>}
      />
      {error && <Alert severity="error" action={<Button color="inherit" onClick={reload}>{t('Retry')}</Button>}>{error.message}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={320} />}
      {data && data.kpis.length > 0 && <KpiTiles kpis={data.kpis} />}
      {data && <ChartGrid charts={data.charts} />}
    </Stack>
  );
}
