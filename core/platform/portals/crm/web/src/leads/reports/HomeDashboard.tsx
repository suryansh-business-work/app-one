/**
 * The CRM home dashboard (Duncit `pages/dashboard`): a range filter (today, week, month, year, all, custom), KPI
 * cards (a count per lead type, total, won rate, services offered), leads per stage, priorities, categories and the
 * services offered, on a grid each person can arrange, reset and download as PNG; then your own recent activity.
 */
import { DashboardGrid, PartsChart, SectionHeader, Stat, TrendChart, useApi, usePortal, type DashboardWidget } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { useState } from 'react';
import { Empty, Loading, Problem, useParam } from '../../common.tsx';
import { filterErrors, homePath, RANGES, sliceName, type HomeAnswer } from './api.ts';
import { MyActivityCard } from './MyActivityCard.tsx';

/** The range filter: toggle buttons, with From and To for a custom range. */
export function RangeFilter({ range, from, to, onRange, onFrom, onTo }: Readonly<{
  range: string; from: string; to: string;
  onRange: (v: string) => void; onFrom: (v: string) => void; onTo: (v: string) => void;
}>) {
  const errors = filterErrors({ from, to });
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ alignItems: { sm: "center" } }}>
      <ToggleButtonGroup size="small" exclusive value={range} onChange={(_, v: string | null) => v && onRange(v)} aria-label="Range">
        {RANGES.map((r) => <ToggleButton key={r.value} value={r.value}>{r.label}</ToggleButton>)}
      </ToggleButtonGroup>
      {range === 'custom' && (
        <>
          <TextField size="small" type="date" label="From" value={from} onChange={(e) => onFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} error={!!errors.from} helperText={errors.from} />
          <TextField size="small" type="date" label="To" value={to} onChange={(e) => onTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} error={!!errors.to} helperText={errors.to} />
        </>
      )}
    </Stack>
  );
}

export function HomeDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [rangeParam, setRange] = useParam('range');
  const range = rangeParam || 'all';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const ready = range !== 'custom' || (from !== '' && to !== '' && Object.keys(filterErrors({ from, to })).length === 0);
  const home = useApi<HomeAnswer>(ready ? homePath(org.slug, range, from, to) : null);
  const d = home.data;

  const widgets: DashboardWidget[] = d ? [
    {
      id: 'kpis', title: 'Key numbers', w: 12, h: 2, minW: 4, minH: 2, render: () => (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1.5 }}>
          {d.totals.byType.filter((t) => t.count > 0).map((t) => <Stat key={t.leadType} label={`${t.label} leads`} value={t.count} />)}
          <Stat label="Total leads" value={d.totals.total} />
          <Stat label="Won rate" value={`${d.totals.conversionRate.toFixed(0)}%`} hint={`${d.totals.won} won`} />
          <Stat label="Services offered" value={d.totals.uniqueServices} />
        </Box>
      ),
    },
    {
      id: 'stage-chart', title: 'Leads by stage', w: 8, h: 6, minW: 4, minH: 3, render: () => (
        <TrendChart title="Leads by stage" type="bar" axis="category" labels={d.stages.map((s) => s.name)} series={[{ key: 'total', label: 'Leads', data: d.stages.map((s) => s.total) }]} />
      ),
    },
    {
      id: 'priority-chart', title: 'Priority', w: 4, h: 6, minW: 3, minH: 3, render: () => (
        <PartsChart title="Priority" parts={d.priorities.map((p) => ({ label: sliceName(p.key), value: p.count }))} />
      ),
    },
    {
      id: 'super-category-chart', title: 'By category', w: 12, h: 6, minW: 4, minH: 3, render: () => (
        d.categories.length === 0 ? <Empty>No categories yet.</Empty>
          : <TrendChart title="By category" type="bar" axis="category" labels={d.categories.map((c) => c.label)} series={[{ key: 'total', label: 'Leads', data: d.categories.map((c) => c.total) }]} />
      ),
    },
    {
      id: 'services-chart', title: 'Services offered', w: 12, h: 6, minW: 4, minH: 3, render: () => (
        d.services.length === 0 ? <Empty>No services on the leads yet.</Empty>
          : <PartsChart title="Services offered" kind="polar" parts={d.services.slice(0, 12).map((s) => ({ label: s.label, value: s.count }))} />
      ),
    },
  ] : [];

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Your leads at a glance for the range you pick." />
      <RangeFilter range={range} from={from} to={to} onRange={(v) => setRange(v === 'all' ? null : v)} onFrom={setFrom} onTo={setTo} />
      {!ready && <Empty>Pick a From and To day for a custom range.</Empty>}
      {home.error && !d && <Problem error={home.error} retry={home.reload} />}
      {home.loading && !d && <Loading />}
      {d && d.totals.total === 0 && <Empty>No leads in this range.</Empty>}
      {d && d.totals.total > 0 && <DashboardGrid dashboardId="crm-home" widgets={widgets} exportName="CRM home" org={org.slug} />}
      <MyActivityCard />
    </Stack>
  );
}
