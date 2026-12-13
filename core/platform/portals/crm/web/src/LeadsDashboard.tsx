/** The leads dashboard: how many leads there are and how they break down, for one lead type or all of them. */
import { Card, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { crmPath, filterQuery, fixed, percent, type Dashboard, type Slice } from './api.ts';
import { Bars, Empty, LeadTypeSelect, Loading, Problem, sliceLabel } from './common.tsx';

const FOLLOW_UPS: Record<string, string> = { overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', none: 'None set' };
const PRIORITIES: Record<string, string> = { high: 'High', medium: 'Medium', low: 'Low' };

const rows = (slices: Slice[], names: Record<string, string> = {}) => slices.map((s) => ({ key: s.key, label: names[s.key] ?? sliceLabel(s.key), count: s.count }));

export function LeadsDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [type, setType] = useState('');
  const dash = useApi<Dashboard>(`${crmPath(org.slug)}/dashboard${filterQuery({ type })}`);
  const d = dash.data;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Counts across every lead, by type, stage, owner and source." actions={<LeadTypeSelect all value={type} onChange={setType} />} />
      {dash.error && !d && <Problem error={dash.error} retry={dash.reload} />}
      {dash.loading && !d && <Loading />}
      {d && d.totals.total === 0 && <Empty>No leads yet. Add one under Leads or import a file.</Empty>}
      {d && d.totals.total > 0 && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 1.5 }}>
            <Stat label="Leads" value={d.totals.total} />
            <Stat label="Open" value={d.totals.open} />
            <Stat label="Won" value={d.totals.won} hint={`Win rate ${percent(d.totals.winRate)}`} />
            <Stat label="Lost" value={d.totals.lost} />
            <Stat label="Overdue follow-ups" value={d.totals.overdueFollowUps} />
            <Stat label="Unassigned" value={d.totals.unassigned} />
            <Stat label="Qualified" value={d.totals.qualified} hint={`Average score ${fixed(d.totals.avgQualityScore)}`} />
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
            <Card title="By stage"><Bars label="Leads by stage" rows={d.stages.map((s) => ({ key: s.key, label: s.name, count: s.count }))} /></Card>
            <Card title="Follow-ups"><Bars label="Follow-ups" rows={rows(d.followUps, FOLLOW_UPS)} /></Card>
            <Card title="Priority"><Bars label="Priority" rows={rows(d.priorities, PRIORITIES)} /></Card>
            <Card title="Sources"><Bars label="Sources" rows={rows(d.sources)} /></Card>
            <Card title="Cities"><Bars label="Cities" rows={rows(d.cities)} /></Card>
            <Card title="Quality bands"><Bars label="Quality bands" rows={rows(d.qualityBands)} /></Card>
          </Box>
          <Card title="By lead type">
            <Table size="small" aria-label="By lead type">
              <TableHead>
                <TableRow>
                  <TableCell>Type</TableCell>
                  <TableCell align="right">Leads</TableCell>
                  <TableCell align="right">Open</TableCell>
                  <TableCell align="right">Won</TableCell>
                  <TableCell align="right">Lost</TableCell>
                  <TableCell align="right">Conversion</TableCell>
                  <TableCell align="right">Avg score</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {d.byType.map((t) => (
                  <TableRow key={t.leadType}>
                    <TableCell>{t.label}</TableCell>
                    <TableCell align="right">{t.total}</TableCell>
                    <TableCell align="right">{t.open}</TableCell>
                    <TableCell align="right">{t.won}</TableCell>
                    <TableCell align="right">{t.lost}</TableCell>
                    <TableCell align="right">{percent(t.conversionRate)}</TableCell>
                    <TableCell align="right">{fixed(t.avgQualityScore)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Card title="Owners">
            {d.owners.length === 0 ? <Empty>No owners assigned.</Empty> : (
              <Table size="small" aria-label="Owners">
                <TableHead>
                  <TableRow>
                    <TableCell>Owner</TableCell>
                    <TableCell align="right">Leads</TableCell>
                    <TableCell align="right">Open</TableCell>
                    <TableCell align="right">Won</TableCell>
                    <TableCell align="right">Overdue</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {d.owners.map((o) => (
                    <TableRow key={o.owner}>
                      <TableCell>{o.owner || 'Unassigned'}</TableCell>
                      <TableCell align="right">{o.total}</TableCell>
                      <TableCell align="right">{o.open}</TableCell>
                      <TableCell align="right">{o.won}</TableCell>
                      <TableCell align="right">{o.overdue}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </>
      )}
    </Stack>
  );
}
