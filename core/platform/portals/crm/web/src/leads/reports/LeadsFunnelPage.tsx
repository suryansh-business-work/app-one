/**
 * The leads funnel (Duncit `pages/leads-funnel`): tabs in the URL, the filters form, KPI tiles with hints (a missing
 * rate reads "Not enough data"), the funnel chart with Marketing and Sales brackets, the stage table, the lost and
 * by-type cards, the AI insights card (advice), and notices for truncation, unstaged leads and the bottleneck.
 */
import { Card, FunnelChart, ScrollBox, SectionHeader, Stat, StatusChip, useApi, usePortal, type FunnelPhase, type FunnelStage } from '@dashapp/platform-ui';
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
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { fixed, type Funnel } from '../../api.ts';
import { Empty, Problem, TONE_OF } from '../../common.tsx';
import { funnelInsights, funnelPath, type FunnelInsight, type FunnelReport, type LeadFilters } from './api.ts';
import { FilterBar } from './Filters.tsx';

const rate = (v: number | null | undefined): string => (v === null || v === undefined ? 'Not enough data' : `${Math.round(v * 100)}%`);
const cell = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
const toneOf = (tone: string): FunnelStage['tone'] => (tone === 'success' ? 'good' : tone === 'error' ? 'bad' : 'neutral');

/** The funnel steps (open stages and won, by "reached") and the phase brackets. */
export function chartOf(f: Funnel): { stages: FunnelStage[]; phases: FunnelPhase[] } {
  const steps = f.stages.filter((s) => s.outcome !== 'lost');
  const stages = steps.map((s) => ({ key: s.key, label: s.name, count: s.reached, tone: toneOf(s.tone) }));
  const phases: FunnelPhase[] = [];
  for (const phase of ['marketing', 'sales'] as const) {
    const of = steps.filter((s) => s.phase === phase);
    if (of.length > 0) phases.push({ label: phase === 'marketing' ? 'Marketing' : 'Sales', from: of[0]!.key, to: of[of.length - 1]!.key });
  }
  return { stages, phases };
}

function Insights({ filters }: Readonly<{ filters: LeadFilters }>) {
  const { org } = usePortal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [answer, setAnswer] = useState<FunnelInsight | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setAnswer(await funnelInsights(org.slug, filters));
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="AI insights" action={<Button onClick={() => void run()} disabled={busy}>{busy ? 'Reading the funnel…' : 'Get insights'}</Button>}>
      <Typography variant="caption" color="text.secondary">Advice from the AI, read from these numbers. Check it before acting.</Typography>
      {error && <Problem error={error} retry={() => void run()} />}
      {answer && (
        <Stack spacing={1.5} sx={{ mt: 1 }} aria-label="Insights">
          <Typography>{answer.summary}</Typography>
          {answer.bottleneck && <Typography variant="body2">Bottleneck: {answer.bottleneck}</Typography>}
          {answer.actions.map((a) => (
            <Box key={a.title}>
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                <StatusChip label={a.priority} tone={a.priority === 'HIGH' ? 'bad' : a.priority === 'MEDIUM' ? 'warn' : 'neutral'} />
                <Typography sx={{ fontWeight: 600 }}>{a.title}</Typography>
                {a.stage && <Typography variant="caption" color="text.secondary">{a.stage}</Typography>}
              </Stack>
              <Typography variant="body2">{a.detail}</Typography>
            </Box>
          ))}
          {answer.risks.length > 0 && (
            <Box>
              <Typography variant="subtitle2">Risks</Typography>
              {answer.risks.map((r) => <Typography key={r} variant="body2">• {r}</Typography>)}
            </Box>
          )}
        </Stack>
      )}
    </Card>
  );
}

export function LeadsFunnelPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [filters, setFilters] = useState<LeadFilters>({});
  const all: LeadFilters = filters;
  const type = all.type ?? '';
  const res = useApi<FunnelReport>(funnelPath(org.slug, all));
  const r = res.data;
  const f = r?.funnel;
  const bottleneck = f?.bottleneck ? f.stages.find((s) => s.key === f.bottleneck)?.name ?? f.bottleneck : null;
  const chart = f ? chartOf(f) : null;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How far leads get, where they stop and how long they wait." />
      <FilterBar value={filters} onApply={setFilters} />
      {res.error && !r && <Problem error={res.error} retry={res.reload} />}
      {res.loading && !r && (
        <Stack spacing={1} aria-label="Loading the funnel">
          <Skeleton variant="rounded" height={80} />
          <Skeleton variant="rounded" height={240} />
        </Stack>
      )}
      {f && f.totals.leads === 0 && <Empty>No leads yet, so there is no funnel to show.</Empty>}
      {r && f && chart && f.totals.leads > 0 && (
        <>
          {r.truncated && <Alert severity="warning">Only the newest {r.maxLeads.toLocaleString()} leads are counted. Narrow the filters for exact numbers.</Alert>}
          {f.totals.unstaged > 0 && <Alert severity="info">{f.totals.unstaged} leads are in a stage the pipeline no longer has.</Alert>}
          {bottleneck && <Alert severity="info">Bottleneck: most leads stop at “{bottleneck}”.</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1.5 }}>
            <Stat label="Leads" value={f.totals.leads} hint="Leads in these filters." />
            <Stat label="Open" value={f.totals.open} hint="Not won or lost yet." />
            <Stat label="Won" value={f.totals.won} />
            <Stat label="Lost" value={f.totals.lost} />
            <Stat label="Win rate" value={rate(f.totals.winRate)} hint="Won out of the leads that closed." />
            <Stat label="Conversion" value={rate(f.totals.conversionRate)} hint="Won out of every lead." />
            <Stat label="Expected wins" value={f.totals.expectedWins.toFixed(1)} hint="Each open lead's stage win chance, added up." />
            <Stat label="Days to win" value={f.totals.avgDaysToWin === null ? 'Not enough data' : fixed(f.totals.avgDaysToWin)} hint="Average days from added to won." />
            <Stat label="Stale" value={f.totals.stale} hint="Open leads past their stage's target days." />
          </Box>
          <Card title="Funnel">
            <FunnelChart title="Leads funnel" stages={chart.stages} phases={chart.phases} unit="leads" />
          </Card>
          <Card title="Stages">
            <ScrollBox label="Funnel stages">
              <Table size="small" aria-label="Funnel stages">
                <TableHead>
                  <TableRow>
                    <TableCell>Stage</TableCell><TableCell>Phase</TableCell><TableCell align="right">Here now</TableCell>
                    <TableCell align="right">Reached</TableCell><TableCell align="right">From previous</TableCell>
                    <TableCell align="right">Drop-off</TableCell><TableCell align="right">Lost here</TableCell>
                    <TableCell align="right">Stale</TableCell><TableCell align="right">Days in stage</TableCell><TableCell align="right">Win chance</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {f.stages.map((s) => (
                    <TableRow key={s.key}>
                      <TableCell><StatusChip label={s.name} tone={TONE_OF[s.tone] ?? 'neutral'} /></TableCell>
                      <TableCell>{s.phase === 'marketing' ? 'Marketing' : 'Sales'}</TableCell>
                      <TableCell align="right">{s.current}</TableCell><TableCell align="right">{s.reached}</TableCell>
                      <TableCell align="right">{cell(s.conversionFromPrevious)}</TableCell><TableCell align="right">{s.dropOff}</TableCell>
                      <TableCell align="right">{s.lostHere}</TableCell><TableCell align="right">{s.stale}</TableCell>
                      <TableCell align="right">{fixed(s.avgDaysInStage)}</TableCell><TableCell align="right">{`${s.probability}%`}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Card>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
            <Card title="Lost">
              {f.lost.length === 0 ? <Typography color="text.secondary">None lost.</Typography> : (
                <Stack spacing={0.5} aria-label="Lost stages">
                  {f.lost.map((l) => <Typography key={l.key}>{l.name}: {l.count}</Typography>)}
                </Stack>
              )}
            </Card>
            {!type && (
              <Card title="By type">
                <ScrollBox label="Funnel by type">
                  <Table size="small" aria-label="Funnel by type">
                    <TableHead><TableRow><TableCell>Type</TableCell><TableCell align="right">Leads</TableCell><TableCell align="right">Won</TableCell><TableCell align="right">Lead to win</TableCell></TableRow></TableHead>
                    <TableBody>
                      {r.byType.filter((t) => t.leads > 0).map((t) => (
                        <TableRow key={t.leadType}><TableCell>{t.label}</TableCell><TableCell align="right">{t.leads}</TableCell><TableCell align="right">{t.won}</TableCell><TableCell align="right">{cell(t.conversionRate)}</TableCell></TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              </Card>
            )}
          </Box>
          <Insights filters={all} />
        </>
      )}
    </Stack>
  );
}
