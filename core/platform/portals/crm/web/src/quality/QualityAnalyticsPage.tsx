/**
 * Leads → Lead quality: how the scored leads stand, overall or for one lead type (a tab kept in the URL). Per-type
 * cards with the average score; the score distribution, bands and 12-week trend; the best leads; cities; conversion
 * by band; research against hand-added leads; the evidence most often missing; the research queue and duplicates.
 */
import { Card, DataTable, formatDateTime, ScoreRing, SectionHeader, Stat, StatusChip, TrendChart, useApi, usePortal, useTabParam, type DataColumn } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router-dom';
import { Empty, Loading, Problem, QualificationChip, useLeadTypes } from '../common.tsx';
import { HorizontalBarChart } from '../shared/HorizontalBarChart.tsx';
import { analyticsPath, type Analytics, type Overview } from './api.ts';
import { ORIGINS, RESEARCH_STATUS } from './labels.ts';

const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}%`);
const num = (n: number | null | undefined) => (n === null || n === undefined ? '—' : String(n));
const ALL = 'all';
const PARAM = 'type';

type TopLead = Analytics['topLeads'][number];
type City = Analytics['cities'][number];
type Conversion = Analytics['conversion'][number];
type Missing = Analytics['missingEvidence'][number];

function Tiles({ o }: Readonly<{ o: Overview }>) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
      <Stat label="Leads" value={o.total} hint={`${o.scored} scored`} />
      <Stat label="Average score" value={num(o.averageScore)} />
      <Stat label="Qualified" value={o.qualified} hint={`${pct(o.qualifiedRate)} of scored`} />
      <Stat label="Not qualified" value={o.notQualified} />
      <Stat label="Pending verification" value={o.pendingVerification} />
      <Stat label="Failed a gate" value={o.failedGateLeads} />
      <Stat label="Items to verify" value={o.pendingItems} />
    </Box>
  );
}

function TypeCard({ o, onOpen }: Readonly<{ o: Overview & { leadType: string; label: string }; onOpen: () => void }>) {
  return (
    <Card title={o.label} action={<Link component="button" variant="body2" onClick={onOpen}>Open</Link>}>
      <Stack direction="row" sx={{ gap: 2, alignItems: 'center' }}>
        <ScoreRing score={o.averageScore} size={64} label={`${o.label} average score`} />
        <Box>
          <Typography variant="body2">{o.total} leads · {o.scored} scored</Typography>
          <Typography variant="body2" color="text.secondary">{o.qualified} qualified ({pct(o.qualifiedRate)}) · {o.notQualified} not qualified · {o.pendingVerification} pending</Typography>
          <Typography variant="body2" color="text.secondary">{o.failedGateLeads} failed a gate · {o.pendingItems} items to verify</Typography>
        </Box>
      </Stack>
    </Card>
  );
}

function Body({ a, onType }: Readonly<{ a: Analytics; onType: (t: string) => void }>) {
  const org = usePortal().org.slug;
  if (a.empty) return <Empty>No leads have been scored yet. Scores appear here once leads are added or rescored.</Empty>;

  const topColumns: DataColumn<TopLead>[] = [
    { field: 'name', header: 'Lead', sortable: true, render: (l) => <Link component={RouterLink} to={`/o/${encodeURIComponent(org)}/pipeline?lead=${encodeURIComponent(l.id)}`}>{l.name || 'Unnamed lead'}</Link> },
    { field: 'leadTypeLabel', header: 'Type', sortable: true },
    { field: 'city', header: 'City', sortable: true },
    { field: 'score', header: 'Score', type: 'number', sortable: true, render: (l) => (l.score === null ? '—' : `${l.score}/100`) },
    { field: 'classification', header: 'Band', sortable: true, render: (l) => (l.classification ? <StatusChip label={l.classification} /> : '—') },
    { field: 'qualification', header: 'Qualification', sortable: true, render: (l) => <QualificationChip value={l.qualification} /> },
  ];
  const cityColumns: DataColumn<City>[] = [
    { field: 'city', header: 'City', sortable: true },
    { field: 'leads', header: 'Leads', type: 'number', sortable: true },
    { field: 'averageScore', header: 'Average score', type: 'number', sortable: true },
    { field: 'qualified', header: 'Qualified', type: 'number', sortable: true },
    { field: 'qualifiedRate', header: 'Qualified rate', type: 'number', sortable: true, render: (c) => pct(c.qualifiedRate) },
  ];
  const conversionColumns: DataColumn<Conversion>[] = [
    { field: 'label', header: 'Band', sortable: true },
    { field: 'leads', header: 'Leads', type: 'number', sortable: true },
    { field: 'won', header: 'Won', type: 'number', sortable: true },
    { field: 'ratePct', header: 'Conversion', type: 'number', sortable: true, render: (c) => pct(c.ratePct) },
  ];
  const missingColumns: DataColumn<Missing>[] = [
    { field: 'criterion', header: 'Criterion', sortable: true },
    { field: 'leadTypeLabel', header: 'Lead type', sortable: true },
    { field: 'leads', header: 'Leads missing it', type: 'number', sortable: true },
  ];

  return (
    <Stack spacing={2}>
      <Tiles o={a.totals} />
      {!a.leadType && a.byType.length > 0 && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, gap: 1.5 }} aria-label="By lead type">
          {a.byType.map((t) => <TypeCard key={t.leadType} o={t} onOpen={() => onType(t.leadType)} />)}
        </Box>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}>
        <TrendChart title="Score distribution" type="bar" axis="category" labels={a.distribution.map((d) => d.key)} series={[{ key: 'leads', label: 'Leads', data: a.distribution.map((d) => d.count) }]} />
        <HorizontalBarChart
          title="Classifications"
          description="Scored leads in each classification."
          rows={a.classifications}
          seriesLabel="Leads"
          categoryLabel="Classification"
          summary={`Scored leads by classification. ${a.classifications.map((c) => `${c.label}: ${c.count}`).join(', ')}`}
          emptyText="No scored leads yet."
        />
      </Box>
      <TrendChart
        title="Weekly trend"
        type="line"
        axis="date"
        labels={a.trend.map((t) => t.week)}
        series={[
          { key: 'leads', label: 'Leads added', data: a.trend.map((t) => t.leads) },
          { key: 'average', label: 'Average score', data: a.trend.map((t) => t.averageScore ?? 0) },
        ]}
      />
      <Card title="Top leads">
        <DataTable tableId="crm-quality-top" ariaLabel="Top leads" columns={topColumns} rows={a.topLeads} getRowId={(l) => l.id} defaultSort={{ field: 'score', dir: 'desc' }} savedViews={false} defaultPageSize={10} emptyText="No scored leads." />
      </Card>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}>
        <Card title="Cities">
          <DataTable tableId="crm-quality-cities" ariaLabel="Cities" columns={cityColumns} rows={a.cities} getRowId={(c) => c.city} defaultSort={{ field: 'leads', dir: 'desc' }} savedViews={false} defaultPageSize={10} emptyText="No cities yet." />
        </Card>
        <Card title="Conversion by band">
          <DataTable tableId="crm-quality-conversion" ariaLabel="Conversion by band" columns={conversionColumns} rows={a.conversion} getRowId={(c) => c.label} savedViews={false} defaultPageSize={10} emptyText="No closed leads yet." />
        </Card>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 1.5 }}>
        <Card title="Where leads came from">
          <Stack spacing={1}>
            {a.origins.map((o) => (
              <Stack key={o.origin} direction="row" sx={{ justifyContent: 'space-between', gap: 1 }} aria-label={ORIGINS[o.origin] ?? o.origin}>
                <Typography variant="body2">{ORIGINS[o.origin] ?? o.origin}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {o.leads} leads · average {num(o.averageScore)} · {o.qualified} qualified ({pct(o.qualifiedRate)})
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Card>
        <Card title="Research queue">
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 1.5 }}>
            {a.researchQueue.map((r) => (
              <Stat key={r.status} label={RESEARCH_STATUS[r.status] ?? r.status} value={r.count} hint={r.averageScore === null ? undefined : `average score ${r.averageScore}`} />
            ))}
            <Stat label="Possible duplicates" value={a.duplicateLeads} hint="Leads sharing a phone, email or website" />
          </Box>
        </Card>
      </Box>
      <Card title="Evidence most often missing">
        <DataTable tableId="crm-quality-missing" ariaLabel="Evidence most often missing" columns={missingColumns} rows={a.missingEvidence} getRowId={(m) => `${m.leadType}:${m.criterion}`} defaultSort={{ field: 'leads', dir: 'desc' }} savedViews={false} defaultPageSize={10} emptyText="Nothing missing." />
      </Card>
    </Stack>
  );
}

export function QualityAnalyticsPage({ title }: Readonly<{ title: string }>) {
  const org = usePortal().org.slug;
  const types = useLeadTypes();
  const items = [{ value: ALL, label: 'All types' }, ...types.map((t) => ({ value: t.value, label: t.label }))];
  const tab = useTabParam(items, ALL, PARAM);
  const leadType = tab.value === ALL ? '' : tab.value;
  const { data, error, loading, reload } = useApi<Analytics>(analyticsPath(org, leadType));

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How the leads score against the published quality model." />
      {types.length > 0 && (
        <Tabs value={tab.value} onChange={(_, v: string) => tab.onChange(v)} variant="scrollable" scrollButtons="auto" aria-label="Lead types" sx={{ borderBottom: 1, borderColor: 'divider' }}>
          {items.map((i) => <Tab key={i.value} value={i.value} label={i.label} />)}
        </Tabs>
      )}
      {loading && !data ? (
        <Loading />
      ) : error || !data ? (
        <Problem error={error ?? new Error('Could not load the analytics.')} retry={reload} />
      ) : (
        <>
          <Typography variant="caption" color="text.secondary">Updated {formatDateTime(data.generatedAt)}</Typography>
          <Body a={data} onType={tab.onChange} />
        </>
      )}
    </Stack>
  );
}
