/**
 * The leads funnel: how far leads get through the pipeline — reached, here now, lost here, stale, conversion from
 * the stage before and from the top, and the bottleneck. A rate without enough data shows "—", never 0.
 */
import { Card, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { crmPath, filterQuery, fixed, percent, type FunnelAnswer } from './api.ts';
import { Empty, LeadTypeSelect, Loading, Problem, StageChip } from './common.tsx';

export function Funnel({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [type, setType] = useState('');
  const answer = useApi<FunnelAnswer>(`${crmPath(org.slug)}/funnel${filterQuery({ type })}`);
  const f = answer.data?.funnel;
  const top = Math.max(1, ...(f?.stages.map((s) => s.reached) ?? [1]));
  const bottleneck = f?.stages.find((s) => s.key === f.bottleneck);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How far leads get through the pipeline, from the stage moves people make." actions={<LeadTypeSelect all value={type} onChange={setType} />} />
      {answer.error && !f && <Problem error={answer.error} retry={answer.reload} />}
      {answer.loading && !f && <Loading />}
      {f && f.totals.leads === 0 && <Empty>No leads yet, so there is no funnel to show.</Empty>}
      {f && f.totals.leads > 0 && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 1.5 }}>
            <Stat label="Leads" value={f.totals.leads} />
            <Stat label="Open" value={f.totals.open} />
            <Stat label="Won" value={f.totals.won} hint={`Win rate ${percent(f.totals.winRate)}`} />
            <Stat label="Expected wins" value={fixed(f.totals.expectedWins)} hint="Open leads × stage probability" />
            <Stat label="Days to win" value={fixed(f.totals.avgDaysToWin)} hint={`${f.totals.winSamples} won leads`} />
            <Stat label="Stale" value={f.totals.stale} hint="Longer than the stage's target days" />
          </Box>
          {f.totals.unstaged > 0 && <Alert severity="warning">{f.totals.unstaged} leads are in a stage the pipeline no longer has. Move them from the pipeline board.</Alert>}
          {bottleneck && <Alert severity="info">Bottleneck: most leads stop at “{bottleneck.name}”.</Alert>}
          <Card title="Stages">
            <Table size="small" aria-label="Funnel">
              <TableHead>
                <TableRow>
                  <TableCell>Stage</TableCell>
                  <TableCell sx={{ width: '30%' }}>Reached</TableCell>
                  <TableCell align="right">Here now</TableCell>
                  <TableCell align="right">From previous</TableCell>
                  <TableCell align="right">From top</TableCell>
                  <TableCell align="right">Lost here</TableCell>
                  <TableCell align="right">Stale</TableCell>
                  <TableCell align="right">Avg days</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {f.stages.map((s) => (
                  <TableRow key={s.key}>
                    <TableCell>
                      <Stack direction="row" sx={{ gap: 0.5, alignItems: 'center' }}>
                        <StageChip name={s.name} tone={s.tone} />
                        {s.key === f.bottleneck && <StatusChip label="Bottleneck" tone="warn" />}
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                        <Box sx={{ flexGrow: 1, height: 8, bgcolor: 'action.hover', borderRadius: 4, overflow: 'hidden' }}>
                          <Box sx={{ width: `${(s.reached / top) * 100}%`, height: '100%', bgcolor: 'primary.main' }} />
                        </Box>
                        <Typography variant="body2">{s.reached}</Typography>
                      </Stack>
                    </TableCell>
                    <TableCell align="right">{s.current}</TableCell>
                    <TableCell align="right">{percent(s.conversionFromPrevious)}</TableCell>
                    <TableCell align="right">{percent(s.conversionFromTop)}</TableCell>
                    <TableCell align="right">{s.lostHere}</TableCell>
                    <TableCell align="right">{s.stale}</TableCell>
                    <TableCell align="right">{fixed(s.avgDaysInStage)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          {f.lost.length > 0 && (
            <Card title="Lost">
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                {f.lost.map((l) => <StatusChip key={l.key} label={`${l.name}: ${l.count}`} tone="bad" />)}
              </Stack>
            </Card>
          )}
        </>
      )}
    </Stack>
  );
}
