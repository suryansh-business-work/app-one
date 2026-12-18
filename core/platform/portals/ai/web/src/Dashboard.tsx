import { DashboardGrid, sectionPath, Stat, StatusChip, usePortal, type DashboardWidget } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { Link } from 'react-router-dom';
import { overviewPath, type Group, type Overview } from './api.ts';
import { CallList } from './calls.tsx';
import { CallsTrend, changeText, CHANNELS, count, DailyBars, Figures, GroupTable, Loaded, ms, named, pct, PROVIDERS, RangePage, SpeedTrend, usd } from './common.tsx';

const RISK: Record<string, string> = { pending: 'Not checked yet', low: 'Low risk', medium: 'Medium risk', high: 'High risk' };

function Totals({ data }: Readonly<{ data: Overview }>) {
  const { totals, change } = data;
  return (
    <Figures>
      <Stat label="AI spend" value={usd(totals.costUsd)} hint={changeText(change.costUsd)} />
      <Stat label="Model calls" value={count(totals.calls)} hint={changeText(change.calls)} />
      <Stat label="Failed" value={pct(totals.errorRate)} hint={changeText(change.errorRatePoints, ' points')} />
      <Stat label="Stopped by a limit or switch" value={count(totals.skippedCalls)} />
      <Stat label="Tokens" value={count(totals.totalTokens)} hint={changeText(change.totalTokens)} />
      <Stat label="People using AI" value={count(totals.activeUsers)} hint={changeText(change.activeUsers)} />
      <Stat label="Average time" value={ms(totals.avgDurationMs)} hint={changeText(change.avgDurationMs)} />
    </Figures>
  );
}

function Uploads({ data }: Readonly<{ data: Overview['monitoring'] }>) {
  return (
    <>
      <Figures>
        <Stat label="Checked" value={count(data.scanned)} />
        <Stat label="Waiting for a person" value={count(data.flagged)} />
        <Stat label="Blocked" value={count(data.blocked)} />
        <Stat label="Check failed" value={count(data.failed)} />
      </Figures>
      <Stack direction="row" sx={{ gap: 1, mt: 1, flexWrap: 'wrap' }}>
        {data.byRisk.map((r) => <StatusChip key={r.key} label={`${RISK[r.key] ?? r.key}: ${r.count}`} tone={r.key === 'high' ? 'bad' : r.key === 'medium' ? 'warn' : 'neutral'} />)}
      </Stack>
    </>
  );
}

function Automation({ data }: Readonly<{ data: Overview['automation'] }>) {
  return (
    <Figures>
      <Stat label="Flows on" value={`${data.activeFlows} of ${data.totalFlows}`} />
      <Stat label="Runs" value={count(data.runs)} />
      <Stat label="Completed" value={count(data.completed)} />
      <Stat label="Failed" value={count(data.failed)} />
      <Stat label="Still going" value={count(data.inProgress)} />
    </Figures>
  );
}

function widgets(data: Overview, open: (section: string, label: string) => DashboardWidget['actions']): DashboardWidget[] {
  const ranking = (id: string, title: string, first: string, rows: Group[], actions?: DashboardWidget['actions']): DashboardWidget =>
    ({ id, title, w: 6, h: 4, actions, render: () => <GroupTable rows={rows} label={title} first={first} /> });
  return [
    { id: 'totals', title: 'In this period', w: 12, h: 4, render: () => <Totals data={data} /> },
    { id: 'cost', title: 'Cost per day', w: 12, h: 3, actions: open('models', 'Spend'), render: () => <DailyBars days={data.daily} /> },
    { id: 'calls', title: 'Calls', w: 6, h: 5, render: () => <CallsTrend days={data.daily} /> },
    { id: 'speed', title: 'Speed', w: 6, h: 5, render: () => <SpeedTrend days={data.daily} /> },
    ranking('models', 'Calls by model', 'Model', data.byModel),
    ranking('features', 'Calls by feature', 'Feature', data.byFeature, open('features-dashboard', 'All features')),
    ranking('people', 'Calls by person', 'Person', data.byPerson, open('limits', 'Limits')),
    ranking('apps', 'Calls by app', 'App', data.byApp),
    ranking('channels', 'Calls by channel', 'Channel', named(data.byChannel, CHANNELS)),
    ranking('providers', 'Calls by provider', 'Provider', named(data.byProvider, PROVIDERS)),
    { id: 'latest', title: 'Latest calls', w: 12, h: 5, actions: open('usage', 'Call log'), render: () => <CallList rows={data.latest} label="Latest calls" /> },
    { id: 'failures', title: 'Latest failures', w: 12, h: 4, actions: open('usage?status=failed', 'All failures'), render: () => <CallList rows={data.recentErrors} label="Latest failures" empty="No failed calls in this period." failures /> },
    { id: 'uploads', title: 'Upload checks', w: 6, h: 4, render: () => <Uploads data={data.monitoring} /> },
    { id: 'automation', title: 'Automation', w: 6, h: 4, render: () => <Automation data={data.automation} /> },
  ];
}

/** The organization's AI at a glance, kept fresh while it is open: spend, calls and speed against the previous period, where the money goes, the latest calls and failures. Everyone arranges it their own way. */
export function Dashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const open = (section: string, label: string) => <Button component={Link} color="inherit" to={`${sectionPath(org.slug, '')}/${section}`}>{label}</Button>;
  return (
    <RangePage title={title} description="Spend, calls and failures, with the change against the period before." what="the AI dashboard">
      {(days) => (
        <Loaded<Overview> path={overviewPath(org.slug, days)} everySeconds={60}>
          {(data) => (
            <>
              {data.unpricedModels.length > 0 && (
                <Alert severity="warning">
                  {`No price is set for ${data.unpricedModels.join(', ')}, so their calls count as $0. Add them under Models › Spend and rates.`}
                </Alert>
              )}
              <DashboardGrid dashboardId="ai-dashboard" exportName={title} widgets={widgets(data, open)} />
            </>
          )}
        </Loaded>
      )}
    </RangePage>
  );
}
