import { Box, Button, Card, CardContent, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography, useTheme } from '@mui/material';
import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip, type ScriptableContext } from 'chart.js';
import { useMemo, useState } from 'react';
import { Bar } from 'react-chartjs-2';
import { useNavigate } from 'react-router-dom';
import { useApi, type StandardStat } from '../api.ts';
import { accent } from '../theme.ts';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

type Metric = 'words' | 'sections';
const METRIC_LABEL: Record<Metric, string> = { words: 'Words', sections: 'Sections' };

function barFill(context: ScriptableContext<'bar'>): CanvasGradient | string {
  const { ctx, chartArea } = context.chart;
  if (!chartArea) return accent.main;
  const gradient = ctx.createLinearGradient(0, chartArea.bottom, 0, chartArea.top);
  gradient.addColorStop(0, `${accent.dark}33`);
  gradient.addColorStop(1, accent.light);
  return gradient;
}

/** Bar chart of how detailed each standard is, so thin standards stand out. */
export function StandardsChart() {
  const theme = useTheme();
  const navigate = useNavigate();
  const { data, error } = useApi<StandardStat[]>('/standards/stats');
  const [metric, setMetric] = useState<Metric>('words');
  const [asTable, setAsTable] = useState(false);

  const sorted = useMemo(() => [...(data ?? [])].sort((a, b) => a[metric] - b[metric]), [data, metric]);
  const thinnest = sorted[0];
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const chartData = {
    labels: sorted.map((s) => (s.title.length > 14 ? `${s.title.slice(0, 13)}…` : s.title)),
    datasets: [{ label: METRIC_LABEL[metric], data: sorted.map((s) => s[metric]), backgroundColor: barFill, borderRadius: 4, maxBarThickness: 22 }],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    animation: reducedMotion ? (false as const) : undefined,
    onClick: (_event: unknown, elements: Array<{ index: number }>) => {
      const target = elements[0] ? sorted[elements[0].index] : undefined;
      if (target) void navigate(`/standards?file=${encodeURIComponent(target.path)}`);
    },
    plugins: {
      tooltip: { callbacks: { title: (items: Array<{ dataIndex: number }>) => sorted[items[0]?.dataIndex ?? 0]?.title ?? '' } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: theme.palette.text.secondary, maxRotation: 60, minRotation: 45, font: { size: 11 } } },
      y: { beginAtZero: true, grid: { color: theme.palette.divider }, ticks: { color: theme.palette.text.secondary } },
    },
  };

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="h6" component="h3">Standards coverage</Typography>
          <ToggleButtonGroup size="small" exclusive value={metric} onChange={(_, value: Metric | null) => value && setMetric(value)} aria-label="Metric">
            <ToggleButton value="words">Words</ToggleButton>
            <ToggleButton value="sections">Sections</ToggleButton>
          </ToggleButtonGroup>
          <Box sx={{ flexGrow: 1 }} />
          <Button variant="outlined" size="small" onClick={() => setAsTable(!asTable)}>{asTable ? 'View as chart' : 'View as table'}</Button>
        </Stack>
        {error && <Typography color="error">{error}</Typography>}
        {!data && !error && <Skeleton variant="rounded" height={300} />}
        {data && thinnest && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {data.length} standards. Least detailed: <strong>{thinnest.title}</strong> ({thinnest[metric]} {METRIC_LABEL[metric].toLowerCase()}). Click a bar to open it.
          </Typography>
        )}
        {data && !asTable && (
          <Box sx={{ height: 300 }}>
            <Bar data={chartData} options={options} aria-label={`Bar chart of ${METRIC_LABEL[metric].toLowerCase()} per standard`} role="img" />
          </Box>
        )}
        {data && asTable && (
          <Box sx={{ maxHeight: 300, overflowY: 'auto' }}>
            <Table size="small" stickyHeader>
              <TableHead><TableRow><TableCell>Standard</TableCell><TableCell align="right">Words</TableCell><TableCell align="right">Sections</TableCell></TableRow></TableHead>
              <TableBody>
                {sorted.map((s) => (
                  <TableRow key={s.path} hover sx={{ cursor: 'pointer' }} onClick={() => void navigate(`/standards?file=${encodeURIComponent(s.path)}`)}>
                    <TableCell>{s.title}</TableCell>
                    <TableCell align="right">{s.words.toLocaleString()}</TableCell>
                    <TableCell align="right">{s.sections}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
