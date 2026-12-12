import { Box, Button, Card, CardContent, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography, useTheme } from '@mui/material';
import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
import { useState } from 'react';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import type { ChartSpec } from '../../../server/portals/types.ts';
import { axisLabel, formatValue, seriesColor, statusColor, summarize } from './chartTheme.ts';

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Filler, Tooltip, Legend);

type Props = Readonly<{ spec: ChartSpec; height?: number }>;

/** Renders any server chart spec with Chart.js, with a text takeaway and a "View as table" alternative. */
export function SpecChart({ spec, height = 240 }: Props) {
  const theme = useTheme();
  const mode = theme.palette.mode;
  const [asTable, setAsTable] = useState(false);
  const summary = summarize(spec);
  const empty = summary === 'No data yet.';
  // A doughnut is only for up to five parts of a whole; otherwise fall back to bars (standards/ANALYTICS.md).
  const type = spec.type === 'doughnut' && spec.labels.length > 5 ? 'bar' : spec.type;
  const colorOf = (key: string, index: number) => (spec.status ? statusColor(mode, key) : seriesColor(mode, index));
  const fmt = (value: number) => formatValue(value, spec.format, spec.currency);
  const labels = spec.labels.map((label) => axisLabel(spec, label));
  const surface = theme.palette.background.paper;
  const text = theme.palette.text.secondary;
  const single = spec.series.length === 1;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const datasets = spec.series.map((series, index) => {
    const color = colorOf(series.key, index);
    if (type === 'line') return { label: series.label, data: series.data, borderColor: color, backgroundColor: `${color}1A`, borderWidth: 2, fill: true, tension: 0.3, pointRadius: 0, pointHoverRadius: 4 };
    if (type === 'doughnut') return { label: series.label, data: series.data, backgroundColor: spec.labels.map((_, i) => seriesColor(mode, i)), borderColor: surface, borderWidth: 2 };
    return { label: series.label, data: series.data, backgroundColor: color, borderColor: surface, borderWidth: spec.stacked ? 1 : 0, borderRadius: spec.stacked ? 0 : 4, borderSkipped: 'start' as const, maxBarThickness: 24 };
  });
  const valueAxis = { beginAtZero: true, stacked: spec.stacked, grid: { color: theme.palette.divider }, border: { display: false }, ticks: { color: text, precision: 0, callback: (value: string | number) => fmt(Number(value)) } };
  const categoryAxis = { stacked: spec.stacked, grid: { display: false }, ticks: { color: text, maxTicksLimit: spec.axis === 'date' ? 8 : 12, autoSkip: true } };
  let scales = {};
  if (type !== 'doughnut') scales = spec.horizontal ? { x: valueAxis, y: categoryAxis } : { x: categoryAxis, y: valueAxis };
  const options = {
    responsive: true, maintainAspectRatio: false, animation: reducedMotion ? (false as const) : undefined,
    indexAxis: spec.horizontal ? ('y' as const) : ('x' as const),
    interaction: { mode: type === 'doughnut' ? ('nearest' as const) : ('index' as const), intersect: false },
    plugins: {
      // Two or more series always get a legend; a single series is named by the title.
      legend: { display: type === 'doughnut' || !single, position: 'bottom' as const, labels: { color: text, boxWidth: 10, boxHeight: 10 } },
      tooltip: { callbacks: { label: (item: { dataset: { label?: string }; raw: unknown; label: string }) => `${type === 'doughnut' ? item.label : item.dataset.label ?? ''}: ${fmt(Number(item.raw))}` } },
    },
    scales,
  };
  const data = { labels, datasets };
  const aria = `${spec.title}. ${summary}`;

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', mb: 0.5 }}>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h3">{spec.title}</Typography>
            <Typography variant="caption" color="text.secondary">{spec.description}</Typography>
          </Box>
          {!empty && <Button variant="outlined" onClick={() => setAsTable(!asTable)}>{asTable ? 'Chart' : 'Table'}</Button>}
        </Stack>
        <Typography variant="body2" sx={{ mb: 1, fontWeight: 600 }}>{summary}</Typography>
        {empty && <Box sx={{ height: height / 2, display: 'grid', placeItems: 'center', border: 1, borderColor: 'divider', borderStyle: 'dashed', borderRadius: 1 }}><Typography color="text.secondary" variant="body2">{spec.status ? 'Enable an integration in a portal to see its health.' : 'Add records to see this chart.'}</Typography></Box>}
        {!empty && !asTable && (
          <Box sx={{ height }} role="img" aria-label={aria}>
            {type === 'line' && <Line data={data} options={options} />}
            {type === 'bar' && <Bar data={data} options={options} />}
            {type === 'doughnut' && <Doughnut data={data} options={{ ...options, cutout: '62%' }} />}
          </Box>
        )}
        {!empty && asTable && (
          <Box sx={{ maxHeight: height, overflowY: 'auto' }}>
            <Table stickyHeader>
              <TableHead><TableRow><TableCell>{spec.axis === 'date' ? 'Date' : 'Category'}</TableCell>{spec.series.map((s) => <TableCell key={s.key} align="right">{s.label}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {labels.map((label, i) => (
                  <TableRow key={spec.labels[i]}><TableCell>{label}</TableCell>{spec.series.map((s) => <TableCell key={s.key} align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(s.data[i] ?? 0)}</TableCell>)}</TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
        {spec.note && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>{spec.note}</Typography>}
      </CardContent>
    </Card>
  );
}
