/** What one person used of AI, in a drawer over the limits. */
import { Card, DetailDrawer, Stat, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { num, personPath, str, type Allowance, type PersonUsage } from './api.ts';
import { CallList } from './calls.tsx';
import { count, DailyBars, Figures, GroupTable, Loaded, ms, RangePicker, Rows, StateChip, usd, when } from './common.tsx';
import { RequestStatus } from './requestParts.tsx';

export const limitText = (a: Allowance) =>
  a.limitUsd === null && a.limitTokens === null ? 'No limit'
    : [a.limitUsd !== null ? usd(a.limitUsd) : null, a.limitTokens !== null ? `${count(a.limitTokens)} tokens` : null].filter(Boolean).join(' / ');

/** How much of an allowance is used, as a bar and in words. */
export function Usage({ a }: Readonly<{ a: Allowance }>) {
  return (
    <Box sx={{ minWidth: 140 }}>
      <Typography variant="body2">{`${usd(a.usedUsd)} of ${limitText(a)}`}</Typography>
      {a.state !== 'unlimited' && <LinearProgress variant="determinate" value={Math.min(100, a.percent)} color={a.percent >= 100 ? 'error' : a.percent >= 80 ? 'warning' : 'primary'} aria-label={`${a.percent}% used`} />}
    </Box>
  );
}

function Asked({ requests }: Readonly<{ requests: PortalRecord[] }>) {
  return (
    <Rows
      label="Requests of this person" rows={requests} id={(r) => r.id} empty="Never asked for more."
      cols={[
        { head: 'Sent', cell: (r) => when(r.createdAt) },
        { head: 'Asked for', num: true, cell: (r) => usd(num(r.values.requestedUsd)) },
        { head: 'Why', maxWidth: 260, cell: (r) => str(r.values.reason) },
        { head: 'Status', cell: (r) => <RequestStatus value={r.values.status} /> },
      ]}
    />
  );
}

/** Allowance, spend per day, features, models and apps, requests and the latest calls of one person. `actions` are the changes to their limit. */
export function PersonDrawer({ email, actions, onClose }: Readonly<{ email: string; actions: (a: Allowance) => ReactNode; onClose: () => void }>) {
  const { org } = usePortal();
  const [days, setDays] = useState(30);
  return (
    <DetailDrawer open onClose={onClose} title={email} subtitle="AI usage" width="md">
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}><RangePicker value={days} onChange={setDays} /></Stack>
        <Loaded<PersonUsage> path={personPath(org.slug, email, days)}>
          {(p) => (
            <>
              <Card title={p.name} action={actions(p.allowance)}>
                <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}><Usage a={p.allowance} /><StateChip state={p.allowance.state} /></Stack>
                <Typography variant="caption" color="text.secondary">{`Starts again ${when(p.resetsAt)}.`}</Typography>
              </Card>
              <Figures>
                <Stat label="Spent" value={usd(p.totals.costUsd)} />
                <Stat label="Calls" value={count(p.totals.calls)} hint={`${count(p.totals.failedCalls)} failed, ${count(p.totals.skippedCalls)} stopped`} />
                <Stat label="Tokens" value={count(p.totals.totalTokens)} />
                <Stat label="Average time" value={ms(p.totals.avgDurationMs)} />
              </Figures>
              <Card title="Cost per day"><DailyBars days={p.daily} /></Card>
              <Card title="By AI feature"><GroupTable rows={p.byFeature} label="This person by feature" first="Feature" /></Card>
              <Card title="By model"><GroupTable rows={p.byModel} label="This person by model" first="Model" /></Card>
              <Card title="By app"><GroupTable rows={p.byApp} label="This person by app" first="App" /></Card>
              <Card title="Requests for more"><Asked requests={p.requests} /></Card>
              <Card title="Latest calls"><CallList rows={p.latest} label="Latest calls of this person" /></Card>
            </>
          )}
        </Loaded>
      </Stack>
    </DetailDrawer>
  );
}
