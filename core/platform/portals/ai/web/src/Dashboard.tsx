import { Card, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { overviewPath, type Overview } from './api.ts';
import { AdminsOnly, changeText, Columns, count, DailyBars, Empty, Figures, GroupTable, Loading, ms, pct, Problem, RangePicker, usd, useIsAdmin, when } from './common.tsx';

const RISK: Record<string, string> = { pending: 'Not checked yet', low: 'Low risk', medium: 'Medium risk', high: 'High risk' };

/** The organization's AI at a glance: spend, calls and failures against the previous period, where the money goes, uploads checked and automation runs. */
export function Dashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const [days, setDays] = useState(30);
  const { data, error, reload } = useApi<Overview>(admin ? overviewPath(org.slug, days) : null);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Spend, calls and failures, with the change against the period before." actions={admin && <RangePicker value={days} onChange={setDays} />} />
      {!admin ? <AdminsOnly what="the AI dashboard" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          {data.unpricedModels.length > 0 && (
            <Alert severity="warning">
              {`No price is set for ${data.unpricedModels.join(', ')}, so their calls count as $0. Add them under Models › Spend and rates.`}
            </Alert>
          )}
          <Figures>
            <Stat label="AI spend" value={usd(data.totals.costUsd)} hint={changeText(data.change.costUsd)} />
            <Stat label="Model calls" value={count(data.totals.calls)} hint={changeText(data.change.calls)} />
            <Stat label="Failed" value={pct(data.totals.errorRate)} hint={changeText(data.change.errorRatePoints, ' points')} />
            <Stat label="Stopped by a limit or switch" value={count(data.totals.skippedCalls)} />
            <Stat label="Tokens" value={count(data.totals.totalTokens)} hint={changeText(data.change.totalTokens)} />
            <Stat label="People using AI" value={count(data.totals.activeUsers)} hint={changeText(data.change.activeUsers)} />
            <Stat label="Average time" value={ms(data.totals.avgDurationMs)} hint={changeText(data.change.avgDurationMs)} />
          </Figures>
          <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
          <Columns>
            <Card title="By model"><GroupTable rows={data.byModel} label="Calls by model" first="Model" /></Card>
            <Card title="By AI feature"><GroupTable rows={data.byFeature} label="Calls by feature" first="Feature" /></Card>
          </Columns>
          <Columns>
            <Card title="By person"><GroupTable rows={data.byPerson} label="Calls by person" first="Person" /></Card>
            <Card title="Latest failures">
              {data.recentErrors.length === 0 ? <Empty>No failed calls in this period.</Empty> : (
                <List dense disablePadding aria-label="Latest failures">
                  {data.recentErrors.map((e) => (
                    <ListItem key={e.id} disableGutters>
                      <ListItemText primary={e.error || 'No reason given'} secondary={`${e.model} · ${e.task} · ${when(e.at)}`} />
                    </ListItem>
                  ))}
                </List>
              )}
            </Card>
          </Columns>
          <Columns>
            <Card title="Upload checks">
              <Figures>
                <Stat label="Checked" value={count(data.monitoring.scanned)} />
                <Stat label="Waiting for a person" value={count(data.monitoring.flagged)} />
                <Stat label="Blocked" value={count(data.monitoring.blocked)} />
                <Stat label="Check failed" value={count(data.monitoring.failed)} />
              </Figures>
              <Stack direction="row" sx={{ gap: 1, mt: 1, flexWrap: 'wrap' }}>
                {data.monitoring.byRisk.map((r) => <StatusChip key={r.key} label={`${RISK[r.key] ?? r.key}: ${r.count}`} tone={r.key === 'high' ? 'bad' : r.key === 'medium' ? 'warn' : 'neutral'} />)}
              </Stack>
            </Card>
            <Card title="Automation">
              <Figures>
                <Stat label="Flows on" value={`${data.automation.activeFlows} of ${data.automation.totalFlows}`} />
                <Stat label="Runs" value={count(data.automation.runs)} />
                <Stat label="Completed" value={count(data.automation.completed)} />
                <Stat label="Failed" value={count(data.automation.failed)} />
                <Stat label="Still going" value={count(data.automation.inProgress)} />
              </Figures>
            </Card>
          </Columns>
        </>
      )}
    </Stack>
  );
}
