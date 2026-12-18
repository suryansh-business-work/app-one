import { Card, ModuleSection, ScrollBox, TrendChart, usePortal, type Module } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import type { Board, Compare, Count, FigureFormat, Tile, Trend } from './api.ts';
import { changeLine, formatFigure } from './format.ts';
import { TargetButton, TargetLine } from './Targets.tsx';

/** What `useApi` answers. */
export type ApiState<T> = { data: T | null; error: Error | null; loading: boolean; reload: () => void };

/** A page's data: a skeleton while it first loads, the error with a retry, then the page. */
export function Loaded<T>({ state, children }: Readonly<{ state: ApiState<T>; children: (data: T) => ReactNode }>) {
  if (state.error && !state.data) {
    return (
      <Alert severity="error" action={<Button color="inherit" size="small" onClick={state.reload}>Retry</Button>}>
        {state.error.message}
      </Alert>
    );
  }
  if (!state.data) return <Skeleton variant="rounded" height={160} aria-label="Loading" />;
  return <>{children(state.data)}</>;
}

/** Said when a busy period was read only up to the cap. */
export function Truncated({ truncated }: Readonly<{ truncated: boolean }>) {
  return truncated ? <Alert severity="info">This period has more events than one read takes, so the figures cover its first 200,000. Choose a shorter period for exact numbers.</Alert> : null;
}

export const grid = { display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' } } as const;
export const halves = { display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' } } as const;

/**
 * A tile: its figure, how it moved against the compared period, and its target. `onTarget` lets owners and admins set
 * one; it runs after a change, for the page to load again.
 */
export function TileCard({ tile, compare, onTarget }: Readonly<{ tile: Tile; compare?: Compare; onTarget?: () => void }>) {
  const change = changeLine(tile, compare);
  const color = { good: 'success.main', bad: 'error.main', neutral: 'text.secondary' }[change.tone];
  return (
    <Paper variant="outlined" sx={{ p: 1.5, minWidth: 0 }} aria-label={tile.label}>
      <Typography variant="caption" color="text.secondary">{tile.label}</Typography>
      <Typography sx={{ fontSize: '1.375rem', fontWeight: 650, lineHeight: 1.3 }}>{formatFigure(tile.value, tile.format)}</Typography>
      <Typography variant="caption" component="p" sx={{ color }}>{change.text}</Typography>
      <TargetLine tile={tile} />
      {tile.hint && <Typography variant="caption" component="p" color="text.secondary">{tile.hint}</Typography>}
      {onTarget && <TargetButton tile={tile} onSaved={onTarget} />}
    </Paper>
  );
}

export function TileGrid({ tiles, compare, onTarget }: Readonly<{ tiles: Tile[]; compare?: Compare; onTarget?: () => void }>) {
  return <Box sx={grid}>{tiles.map((t) => <TileCard key={t.key} tile={t} compare={compare} onTarget={onTarget} />)}</Box>;
}

/** Chart values: percentages become fractions, durations minutes, as the shared chart expects. */
export function chartData(values: number[], format: FigureFormat): { data: number[]; format: 'number' | 'currency' | 'percent' } {
  if (format === 'percent') return { data: values.map((v) => v / 100), format: 'percent' };
  if (format === 'duration') return { data: values.map((v) => Math.round(v / 6000) / 10), format: 'number' };
  return { data: values, format: format === 'currency' ? 'currency' : 'number' };
}

export function TrendCard({ trend, description = '' }: Readonly<{ trend: Trend; description?: string }>) {
  const series = trend.series.map((s) => ({ key: s.key, label: s.label, data: chartData(s.values, trend.format).data }));
  const format = chartData([], trend.format).format;
  const unit = trend.format === 'duration' ? ' (minutes)' : '';
  return <TrendChart title={`${trend.title}${unit}`} description={description} labels={trend.buckets} series={series} format={format} />;
}

/** A ranked list of counts. */
export function CountList({ title, counts, empty = 'Nothing yet.', label = (k: string) => k }: Readonly<{ title: string; counts: Count[]; empty?: string; label?: (key: string) => string }>) {
  return (
    <Card title={title}>
      {counts.length === 0 ? (
        <Typography variant="body2" color="text.secondary">{empty}</Typography>
      ) : (
        <ScrollBox label={title}>
          <Table size="small" aria-label={title}>
            <TableBody>
              {counts.map((c) => (
                <TableRow key={c.key}>
                  <TableCell sx={{ overflowWrap: 'anywhere' }}>{label(c.key) || '—'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{c.count.toLocaleString()}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
    </Card>
  );
}

/** A dashboard from the server: tiles, trends, breakdowns and a ranked table. */
export function BoardView({ board, compare, onTarget }: Readonly<{ board: Board; compare?: Compare; onTarget?: () => void }>) {
  return (
    <>
      <TileGrid tiles={board.tiles} compare={compare} onTarget={onTarget} />
      <Box sx={halves}>
        {board.trends.map((t) => <TrendCard key={t.key} trend={t} />)}
        {board.breakdowns.map((b) => {
          const { data, format } = chartData(b.slices.map((s) => s.value), b.format);
          return (
            <TrendChart
              key={b.key}
              title={b.title}
              type="doughnut"
              axis="category"
              labels={b.slices.map((s) => s.label)}
              series={[{ key: b.key, label: b.title, data }]}
              format={format}
            />
          );
        })}
      </Box>
      {board.table && board.table.rows.length > 0 && (
        <Card title={board.table.title}>
          <ScrollBox label={board.table.title}>
            <Table size="small" aria-label={board.table.title}>
              <TableHead>
                <TableRow>
                  <TableCell />
                  {board.table.columns.map(([name]) => <TableCell key={name} align="right">{name}</TableCell>)}
                </TableRow>
              </TableHead>
              <TableBody>
                {board.table.rows.map(([name, values]) => (
                  <TableRow key={name}>
                    <TableCell>{name}</TableCell>
                    {values.map((v, i) => (
                      <TableCell key={board.table!.columns[i]?.[0] ?? i} align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatFigure(v, board.table!.columns[i]?.[1] ?? 'number')}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        </Card>
      )}
    </>
  );
}

/** A module of this portal's definition. */
export function useModule(id: string): Module | undefined {
  return usePortal().definition.modules.find((m) => m.id === id);
}

/** The records of a module, under a page's dashboard. */
export function Records({ id, title }: Readonly<{ id: string; title: string }>) {
  const module = useModule(id);
  return module ? <ModuleSection module={module} title={title} /> : null;
}
