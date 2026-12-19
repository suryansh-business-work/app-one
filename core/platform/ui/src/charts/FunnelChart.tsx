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
import { useState } from 'react';
import { numberText } from '../i18n/formats.ts';
import { t } from '../i18n/texts.ts';
import { paletteOf } from '../theme.ts';
import { seriesColor } from './chartTheme.ts';

export type FunnelTone = 'good' | 'bad' | 'neutral';
export type FunnelStage = { key: string; label: string; count: number; tone?: FunnelTone };
/** A bracket over consecutive stages ("Qualify", "Close"), drawn beside the funnel. */
export type FunnelPhase = { label: string; from: string; to: string };

export type FunnelRow = FunnelStage & { share: number; fromPrevious: number | null };

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** Each stage's share of the first stage and the step-on rate from the stage before. */
export function funnelRows(stages: readonly FunnelStage[]): FunnelRow[] {
  const top = stages[0]?.count ?? 0;
  return stages.map((stage, i) => {
    const before = i > 0 ? stages[i - 1]!.count : null;
    return { ...stage, share: top > 0 ? stage.count / top : 0, fromPrevious: before === null ? null : before > 0 ? stage.count / before : 0 };
  });
}

export type FunnelChartProps = Readonly<{
  title: string;
  stages: readonly FunnelStage[];
  phases?: readonly FunnelPhase[];
  /** "leads" in "1,240 leads". */
  unit?: string;
  onStageClick?: (stage: FunnelStage) => void;
}>;

/**
 * A funnel of stages narrowing by count, with each stage's share of the top and its step-on rate; won stages green,
 * lost ones red. Phases bracket groups of stages. "Table" shows the same numbers as a table.
 */
export function FunnelChart({ title, stages, phases = [], unit = '', onStageClick }: FunnelChartProps) {
  const theme = useTheme();
  const mode = theme.palette.mode === 'dark' ? 'dark' : 'light';
  const c = paletteOf(theme);
  const [asTable, setAsTable] = useState(false);
  const rows = funnelRows(stages);
  const max = Math.max(1, ...stages.map((s) => s.count));
  const colorOf = (row: FunnelRow, i: number) => (row.tone === 'good' ? c.success : row.tone === 'bad' ? c.error : seriesColor(i % 2, mode));
  const count = (n: number) => `${numberText(n)}${unit ? ` ${unit}` : ''}`;

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{title}</Typography>
        {rows.length > 0 && <Button size="small" color="inherit" onClick={() => setAsTable(!asTable)}>{asTable ? t('Chart') : t('Table')}</Button>}
      </Stack>
      {rows.length === 0 && <Typography variant="body2" color="text.secondary">{t('No stages yet.')}</Typography>}
      {rows.length > 0 && !asTable && (
        <Stack direction="row" sx={{ gap: 1 }}>
          <Stack component="ol" aria-label={title} sx={{ listStyle: 'none', m: 0, p: 0, gap: 0.5, flexGrow: 1, minWidth: 0 }}>
            {rows.map((row, i) => {
              const width = Math.max(8, (row.count / max) * 100);
              const label = row.fromPrevious === null
                ? t('{{stage}}: {{count}}, {{share}} of the top', { stage: row.label, count: count(row.count), share: pct(row.share) })
                : t('{{stage}}: {{count}}, {{share}} of the top, {{step}} from the stage before', { stage: row.label, count: count(row.count), share: pct(row.share), step: pct(row.fromPrevious) });
              const bar = (
                <Box sx={{ width: `${width}%`, mx: 'auto', bgcolor: colorOf(row, i), color: theme.palette.getContrastText(colorOf(row, i)), borderRadius: 0.75, px: 1, py: 0.5, minHeight: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, transition: 'width 200ms' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: 'inherit' }} noWrap>{numberText(row.count)}</Typography>
                </Box>
              );
              return (
                <Box component="li" key={row.key} data-stage={row.key}>
                  <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
                    <Typography variant="caption" sx={{ fontWeight: 600 }} noWrap>{row.label}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }} noWrap>
                      {pct(row.share)}{row.fromPrevious !== null && ` · ${t('{{share}} step', { share: pct(row.fromPrevious) })}`}
                    </Typography>
                  </Stack>
                  {onStageClick ? (
                    <Box component="button" type="button" aria-label={label} onClick={() => onStageClick(row)} sx={{ all: 'unset', display: 'block', width: '100%', cursor: 'pointer', borderRadius: 0.75, minHeight: 44, '&:focus-visible': { outline: `2px solid ${c.focus}`, outlineOffset: 2 } }}>{bar}</Box>
                  ) : (
                    <Box aria-label={label} role="img">{bar}</Box>
                  )}
                </Box>
              );
            })}
          </Stack>
          {phases.length > 0 && (
            <Box sx={{ display: 'grid', gridTemplateRows: `repeat(${rows.length}, 1fr)`, gap: 0.5, width: 92, flexShrink: 0 }} aria-label={t('Phases')}>
              {phases.map((phase) => {
                const from = rows.findIndex((r) => r.key === phase.from);
                const to = rows.findIndex((r) => r.key === phase.to);
                if (from < 0 || to < from) return null;
                return (
                  <Box key={phase.label} sx={{ gridRow: `${from + 1} / ${to + 2}`, borderLeft: 2, borderColor: c.borderStrong, pl: 0.75, display: 'flex', alignItems: 'center' }}>
                    <Typography variant="caption" color="text.secondary">{phase.label}</Typography>
                  </Box>
                );
              })}
            </Box>
          )}
        </Stack>
      )}
      {rows.length > 0 && asTable && (
        <Table size="small" aria-label={title}>
          <TableHead><TableRow><TableCell>{t('Stage')}</TableCell><TableCell align="right">{t('Count')}</TableCell><TableCell align="right">{t('Of top')}</TableCell><TableCell align="right">{t('From previous')}</TableCell></TableRow></TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell>{row.label}</TableCell>
                <TableCell align="right">{numberText(row.count)}</TableCell>
                <TableCell align="right">{pct(row.share)}</TableCell>
                <TableCell align="right">{row.fromPrevious === null ? '—' : pct(row.fromPrevious)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}
