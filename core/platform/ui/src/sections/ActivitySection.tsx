import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { translateSummary } from '../i18n/definition.ts';
import { t } from '../i18n/texts.ts';
import { orgApi, useApi } from '../api.ts';
import { ChartGrid } from '../charts/SpecChart.tsx';
import { usePortal } from '../context.ts';
import { formatValue } from '../format.ts';
import type { Activity } from '../types.ts';
import { SectionHeader } from './SectionHeader.tsx';

const RANGES = [7, 30, 90] as const;

/** Analytics: events per portal and per day, and totals per portal. */
export function ActivitySection({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const [days, setDays] = useState<number>(30);
  const { data, error, reload } = useApi<Activity>(`${orgApi(org.slug)}/activity?days=${days}`);
  const totals = data ? [...data.totals].sort((a, b) => b.count - a.count) : [];
  const all = totals.reduce((sum, row) => sum + row.count, 0);

  return (
    <Stack spacing={1.5}>
      <SectionHeader
        title={title} description={t('Activity across every portal of {{org}}.', { org: org.name })}
        actions={(
          <ToggleButtonGroup exclusive value={days} onChange={(_, value: number | null) => value && setDays(value)} aria-label={t('Date range')}>
            {RANGES.map((value) => <ToggleButton key={value} value={value}>{t('{{count}} days', { count: value })}</ToggleButton>)}
          </ToggleButtonGroup>
        )}
      />
      {error && <Alert severity="error" action={<Button color="inherit" onClick={reload}>{t('Retry')}</Button>}>{error.message}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={320} />}
      {data && <ChartGrid charts={translateSummary({ kpis: [], charts: data.charts }, definition).charts} />}
      {data && (
        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', overflowX: 'auto' }}>
          <Table aria-label={t('Events per portal')}>
            <TableHead>
              <TableRow><TableCell>{t('Portal')}</TableCell><TableCell align="right">{t('Events')}</TableCell><TableCell align="right">{t('Share')}</TableCell></TableRow>
            </TableHead>
            <TableBody>
              {totals.length === 0 && (
                <TableRow><TableCell colSpan={3}><Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>{t('No activity in the last {{count}} days.', { count: days })}</Typography></TableCell></TableRow>
              )}
              {totals.map((row) => (
                <TableRow key={row.source}>
                  <TableCell sx={{ fontWeight: 600 }}>{t(row.name || row.source)}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{formatValue(row.count, 'number')}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.secondary' }}>{formatValue(all ? row.count / all : null, 'percent')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </Stack>
  );
}
