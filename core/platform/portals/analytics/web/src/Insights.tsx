import { SectionHeader, StatusChip, useApi, usePortal, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { analyticsApi, type Insight, type InsightsAnswer } from './api.ts';
import { BehindButton } from './Behind.tsx';
import { Explain } from './Explain.tsx';
import { formatFigure } from './format.ts';
import { PeriodBar, usePeriod } from './Period.tsx';
import { halves, Loaded } from './Shared.tsx';

/** What an insight is, in two or three words, and whether it is good news. */
export function badgeOf(i: Insight): { label: string; tone: Tone } {
  if (i.kind === 'target') return { label: 'Target missed', tone: 'bad' };
  const tone = i.good === null ? 'neutral' : i.good ? 'good' : 'warn';
  if (i.kind === 'new') return { label: 'New', tone };
  return { label: Number(i.value) > Number(i.previous) ? 'Up' : 'Down', tone };
}

/** "From 40 to 60 (+50%)", "20, below its target of 35". */
export function sentenceOf(i: Insight): string {
  const [now, before] = [formatFigure(i.value, i.format), formatFigure(i.previous, i.format)];
  if (i.kind === 'target') return `${now}, where the target for this time is ${formatFigure(i.target, i.format)}. It was ${before} before.`;
  if (i.kind === 'new') return `${now} now, none in the period before.`;
  const change = i.format === 'percent' || i.change === null ? '' : ` (${i.change > 0 ? '+' : ''}${formatFigure(i.change, 'percent')})`;
  return `From ${before} to ${now}${change}.`;
}

/** What moved, found without anybody asking: missed targets first, then bad news, then the largest changes. */
export function Insights({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const state = useApi<InsightsAnswer>(`${analyticsApi(org.slug, 'insights')}?${query}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What changed enough to look at: in the figures of the dashboards and in the records of the portals you may open." actions={<PeriodBar value={period} onChange={setPeriod} compares />} />
      <Loaded state={state}>
        {(d) => d.insights.length === 0 ? (
          <Typography variant="body2" color="text.secondary">Nothing moved enough to tell you about, and no target was missed. Records are compared once both periods were counted in full.</Typography>
        ) : (
          <Stack spacing={2}>
            <Explain key={query} path={`${analyticsApi(org.slug, 'insights/explain')}?${query}`} label="Sum it up" />
            <Box sx={halves}>
              {d.insights.map((i) => {
                const badge = badgeOf(i);
                return (
                  <Paper key={JSON.stringify(i.metric)} variant="outlined" component="article" aria-label={i.title} sx={{ p: 2, minWidth: 0 }}>
                    <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                      <Typography variant="subtitle2" component="h2" sx={{ flexGrow: 1, overflowWrap: 'anywhere' }}>{i.title}</Typography>
                      <StatusChip label={badge.label} tone={badge.tone} />
                    </Stack>
                    <Typography variant="body2" sx={{ my: 0.5 }}>{sentenceOf(i)}</Typography>
                    <BehindButton title={i.title} metric={i.metric} query={query} watched={i.metric.source === 'figures' ? { tile: i.metric.figure! } : undefined} />
                  </Paper>
                );
              })}
            </Box>
          </Stack>
        )}
      </Loaded>
    </Stack>
  );
}
