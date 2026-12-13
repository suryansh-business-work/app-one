/**
 * The leads dashboard (Duncit `pages/leads-dashboard`): tabs in the URL (All types, then one per lead type), the
 * filters, tiles, the trend in the bucket the server picks, by type, stages, priorities, quality bands, sources,
 * cities, follow-ups, ages, contact coverage, the WhatsApp audience, the types and owners tables; on a grid each
 * person can arrange and download.
 */
import { DashboardGrid, PartsChart, SectionHeader, Stat, TrendChart, useApi, usePortal, useTabParam, type DashboardWidget } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState, type ReactElement } from 'react';
import { fixed, percent } from '../../api.ts';
import { Bars, Empty, Loading, Problem, useLeadTypes } from '../../common.tsx';
import { BUCKET_LABEL, dashboardPath, sliceName, type DashboardAnswer, type LeadFilters, type Slice } from './api.ts';
import { FilterBar } from './Filters.tsx';

const ALL = 'all';
const bars = (slices: Slice[]) => slices.map((s) => ({ key: s.key, label: sliceName(s.key), count: s.count }));

/** The lead-type tabs kept in `?selectedtab=`. */
export function useTypeTabs(label: string): [string, ReactElement] {
  const types = useLeadTypes();
  const items = useMemo(() => [{ value: ALL }, ...types.map((t) => ({ value: t.value }))], [types]);
  const tab = useTabParam(items, ALL);
  const el = (
    <Tabs value={tab.value} onChange={(_, v: string) => tab.onChange(v)} variant="scrollable" scrollButtons="auto" aria-label={label}>
      <Tab value={ALL} label="All types" />
      {types.map((t) => <Tab key={t.value} value={t.value} label={t.label} />)}
    </Tabs>
  );
  return [tab.value === ALL ? '' : tab.value, el];
}

function TypesTable({ rows }: Readonly<{ rows: DashboardAnswer['byType'] }>) {
  const [q, setQ] = useState('');
  const shown = rows.filter((r) => r.label.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => b.total - a.total);
  return (
    <Stack spacing={1}>
      <TextField size="small" label="Search types" value={q} onChange={(e) => setQ(e.target.value)} />
      <Table size="small" aria-label="Lead types">
        <TableHead>
          <TableRow>
            <TableCell>Type</TableCell><TableCell align="right">Total</TableCell><TableCell align="right">Open</TableCell>
            <TableCell align="right">Won</TableCell><TableCell align="right">Lost</TableCell><TableCell align="right">Conversion</TableCell>
            <TableCell align="right">Avg quality</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {shown.map((t) => (
            <TableRow key={t.leadType}>
              <TableCell>{t.label}</TableCell><TableCell align="right">{t.total}</TableCell><TableCell align="right">{t.open}</TableCell>
              <TableCell align="right">{t.won}</TableCell><TableCell align="right">{t.lost}</TableCell>
              <TableCell align="right">{percent(t.conversionRate)}</TableCell><TableCell align="right">{fixed(t.avgQualityScore)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Stack>
  );
}

function OwnersTable({ rows }: Readonly<{ rows: DashboardAnswer['owners'] }>) {
  if (rows.length === 0) return <Empty>No owners assigned.</Empty>;
  return (
    <Table size="small" aria-label="Owners">
      <TableHead>
        <TableRow>
          <TableCell>Owner</TableCell><TableCell align="right">Total</TableCell><TableCell align="right">Open</TableCell>
          <TableCell align="right">Won</TableCell><TableCell align="right">Overdue</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((o) => (
          <TableRow key={o.id}>
            <TableCell>{o.name || o.id}{o.legacy ? ' (old owner)' : ''}</TableCell><TableCell align="right">{o.total}</TableCell>
            <TableCell align="right">{o.open}</TableCell><TableCell align="right">{o.won}</TableCell><TableCell align="right">{o.overdue}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function widgetsOf(d: DashboardAnswer): DashboardWidget[] {
  const t = d.totals;
  const list: DashboardWidget[] = [
    {
      id: 'tiles', title: 'Totals', w: 12, h: 3, minW: 4, minH: 2, render: () => (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1.5 }}>
          <Stat label="Grand total" value={d.grandTotal} hint="Every lead, the WhatsApp audience included (those are leads with a WhatsApp number)." />
          <Stat label="Total" value={t.total} />
          <Stat label="Open" value={t.open} />
          <Stat label="Won" value={t.won} />
          <Stat label="Lost" value={t.lost} />
          <Stat label="Conversion rate" value={percent(t.conversionRate)} hint="Won out of every lead." />
          <Stat label="Win rate" value={percent(t.winRate)} hint="Won out of the leads that closed." />
          <Stat label="Unassigned" value={t.unassigned} />
          <Stat label="High priority" value={t.highPriority} />
          <Stat label="Overdue follow-ups" value={t.overdueFollowUps} />
          <Stat label="Scored" value={t.scored} />
          <Stat label="Qualified" value={t.qualified} />
          <Stat label="Average quality" value={fixed(t.avgQualityScore)} />
        </Box>
      ),
    },
    {
      id: 'trend', title: 'Trend', w: 8, h: 6, minW: 4, minH: 3, render: () => (
        <Stack spacing={0.5}>
          <Typography variant="caption" color="text.secondary">{BUCKET_LABEL[d.trendBucket]}</Typography>
          <TrendChart
            title="Leads added"
            type="bar"
            axis="category"
            labels={d.trend.map((p) => p.period)}
            series={[
              ...(d.trend[0]?.byType ?? []).map((bt, i) => ({ key: bt.leadType, label: d.byType.find((x) => x.leadType === bt.leadType)?.label ?? bt.leadType, data: d.trend.map((p) => p.byType[i]?.count ?? 0) })),
              { key: 'won', label: 'Won', data: d.trend.map((p) => p.won) },
            ]}
          />
        </Stack>
      ),
    },
    {
      id: 'by-type', title: 'By type', w: 4, h: 6, minW: 3, minH: 3, render: () => (
        <PartsChart title="By type" parts={[...d.byType.filter((x) => x.total > 0).map((x) => ({ label: x.label, value: x.total })), ...(d.whatsapp ? [{ label: 'WhatsApp leads', value: d.whatsapp.total }] : [])]} />
      ),
    },
    { id: 'stages', title: 'Stages', w: 6, h: 6, minW: 3, minH: 3, render: () => <Bars label="Stages" rows={d.stages.map((s) => ({ key: s.key, label: s.name, count: s.count }))} /> },
    { id: 'priorities', title: 'Priorities', w: 3, h: 6, minW: 3, minH: 3, render: () => <PartsChart title="Priorities" parts={d.priorities.map((p) => ({ label: sliceName(p.key), value: p.count }))} /> },
    { id: 'quality', title: 'Quality', w: 3, h: 6, minW: 3, minH: 3, render: () => <PartsChart title="Quality" parts={d.qualityBands.map((p) => ({ label: sliceName(p.key), value: p.count }))} /> },
    { id: 'sources', title: 'Sources', w: 6, h: 5, minW: 3, minH: 3, render: () => <Bars label="Sources" rows={bars(d.sources)} /> },
    { id: 'cities', title: 'Cities', w: 6, h: 5, minW: 3, minH: 3, render: () => <Bars label="Cities" rows={bars(d.cities)} /> },
    { id: 'follow-ups', title: 'Follow-ups', w: 4, h: 4, minW: 3, minH: 3, render: () => <Bars label="Follow-ups" rows={bars(d.followUps)} /> },
    { id: 'ages', title: 'Ages', w: 4, h: 4, minW: 3, minH: 3, render: () => <Bars label="Ages" rows={bars(d.ages)} /> },
    {
      id: 'contact', title: 'Contact coverage', w: 4, h: 4, minW: 3, minH: 3, render: () => (
        <Bars label="Contact coverage" rows={[
          { key: 'phone', label: `With phone (of ${t.total})`, count: d.contact.withPhone },
          { key: 'email', label: `With email (of ${t.total})`, count: d.contact.withEmail },
          { key: 'instagram', label: `With Instagram (of ${t.total})`, count: d.contact.withInstagram },
          { key: 'website', label: `With website (of ${t.total})`, count: d.contact.withWebsite },
        ]} />
      ),
    },
  ];
  if (d.whatsapp) {
    const w = d.whatsapp;
    list.push({
      id: 'whatsapp', title: 'WhatsApp audience', w: 12, h: 4, minW: 4, minH: 3, render: () => (
        <Stack spacing={1}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1.5 }}>
            <Stat label="WhatsApp leads" value={w.total} />
            <Stat label="Replied" value={w.replied} />
            <Stat label="Converted" value={w.converted} />
            <Stat label="Not interested" value={w.notInterested} />
          </Box>
          <Bars label="WhatsApp by stage" rows={w.byStage.map((s) => ({ key: s.key, label: s.name, count: s.count }))} />
        </Stack>
      ),
    });
  }
  list.push(
    { id: 'types-table', title: 'Lead types', w: 12, h: 5, minW: 4, minH: 3, render: () => <TypesTable rows={d.byType} /> },
    { id: 'owners-table', title: 'Owners', w: 12, h: 5, minW: 4, minH: 3, render: () => <OwnersTable rows={d.owners} /> },
  );
  return list;
}

export function LeadsDashboardPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [type, tabs] = useTypeTabs('Lead types');
  const [filters, setFilters] = useState<LeadFilters>({});
  const dash = useApi<DashboardAnswer>(dashboardPath(org.slug, { ...filters, type }));
  const d = dash.data;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How many leads there are and how they break down." />
      {tabs}
      <FilterBar value={filters} onApply={setFilters} priority />
      {dash.error && !d && <Problem error={dash.error} retry={dash.reload} />}
      {dash.loading && !d && <Loading />}
      {d && d.totals.total === 0 && <Empty>No leads match these filters.</Empty>}
      {d && d.totals.total > 0 && <DashboardGrid dashboardId="crm-leads-dashboard" widgets={widgetsOf(d)} exportName="Leads dashboard" org={org.slug} />}
    </Stack>
  );
}
