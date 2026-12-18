import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { ArcElement, Chart as ChartJS, Legend, RadialLinearScale, Tooltip } from 'chart.js';
import { useState } from 'react';
import { Doughnut, PolarArea } from 'react-chartjs-2';
import { numberText } from '../i18n/formats.ts';
import { t } from '../i18n/texts.ts';
import { paletteOf } from '../theme.ts';
import { seriesColor } from './chartTheme.ts';

ChartJS.register(ArcElement, RadialLinearScale, Tooltip, Legend);

export type ChartPart = { label: string; value: number; color?: string };

/** "New is the largest part, 42% of 120." */
export function partsSummary(parts: readonly ChartPart[]): string {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  if (total <= 0) return t('No data yet.');
  const top = parts.reduce((a, b) => (b.value > a.value ? b : a));
  return t('{{label}} is the largest part, {{share}}% of {{total}}.', { label: top.label, share: Math.round((top.value / total) * 100), total: numberText(total) });
}

export type PartsChartProps = Readonly<{
  title: string;
  parts: readonly ChartPart[];
  /** Doughnut (default) for parts of a whole; polar when the sizes matter more than the whole. */
  kind?: 'doughnut' | 'polar';
  height?: number;
  format?: (value: number) => string;
}>;

/** A doughnut or polar-area chart of parts, with a one-line takeaway and a "Table" alternative. */
export function PartsChart({ title, parts, kind = 'doughnut', height = 260, format = (v) => numberText(v) }: PartsChartProps) {
  const theme = useTheme();
  const mode = theme.palette.mode === 'dark' ? 'dark' : 'light';
  const c = paletteOf(theme);
  const [asTable, setAsTable] = useState(false);
  const summary = partsSummary(parts);
  const empty = summary === t('No data yet.');
  const colors = parts.map((p, i) => p.color ?? seriesColor(i, mode));
  const data = { labels: parts.map((p) => p.label), datasets: [{ label: title, data: parts.map((p) => p.value), backgroundColor: colors, borderColor: c.card, borderWidth: 2 }] };
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'bottom' as const, labels: { color: c.textSecondary, boxWidth: 8, boxHeight: 8 } },
      tooltip: { callbacks: { label: (item: { label: string; raw: unknown }) => `${item.label}: ${format(Number(item.raw))}` } },
    },
  };

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{title}</Typography>
        {!empty && <Button size="small" color="inherit" onClick={() => setAsTable(!asTable)}>{asTable ? t('Chart') : t('Table')}</Button>}
      </Stack>
      <Typography variant="body2" sx={{ my: 0.5 }}>{summary}</Typography>
      {!empty && !asTable && (
        <Box sx={{ height, position: 'relative' }}>
          {kind === 'polar'
            ? <PolarArea aria-label={`${title}. ${summary}`} data={data} options={{ ...options, scales: { r: { grid: { color: c.border }, ticks: { display: false } } } }} />
            : <Doughnut aria-label={`${title}. ${summary}`} data={data} options={{ ...options, cutout: '62%' }} />}
        </Box>
      )}
      {!empty && asTable && (
        <Table size="small" aria-label={title}>
          <TableHead><TableRow><TableCell>{t('Part')}</TableCell><TableCell align="right">{t('Value')}</TableCell></TableRow></TableHead>
          <TableBody>
            {parts.map((p) => <TableRow key={p.label}><TableCell>{p.label}</TableCell><TableCell align="right">{format(p.value)}</TableCell></TableRow>)}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}
