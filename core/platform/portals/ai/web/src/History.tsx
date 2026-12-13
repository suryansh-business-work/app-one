import { Card, SectionHeader, Stat, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { historyPath, subscriptionsPath, type History as Data, type Subscriptions } from './api.ts';
import { AdminsOnly, CHANNELS, Columns, count, DailyBars, Figures, GroupTable, Loading, pct, Problem, RangePicker, usd, useIsAdmin } from './common.tsx';

function UsageHistory({ days }: Readonly<{ days: number }>) {
  const { org } = usePortal();
  const [person, setPerson] = useState('');
  const [channel, setChannel] = useState('');
  const [app, setApp] = useState('');
  const filters = { person: useDebounced(person, 300), channel, app: useDebounced(app, 300) };
  const { data, error, reload } = useApi<Data>(historyPath(org.slug, days, filters));
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <TextField size="small" label="Person" placeholder="name@company.com" value={person} onChange={(e) => setPerson(e.target.value)} />
        <TextField size="small" select label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="">All channels</MenuItem>
          {Object.entries(CHANNELS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField size="small" label="App" placeholder="crm" value={app} onChange={(e) => setApp(e.target.value)} />
      </Stack>
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          <Figures>
            <Stat label="Spent" value={usd(data.totals.costUsd)} />
            <Stat label="Calls" value={count(data.totals.calls)} />
            <Stat label="Failed" value={pct(data.totals.errorRate)} />
            <Stat label="Stopped" value={count(data.totals.skippedCalls)} />
            <Stat label="People" value={count(data.totals.activeUsers)} />
          </Figures>
          <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
          <Columns>
            <Card title="By person"><GroupTable rows={data.byPerson} label="History by person" first="Person" /></Card>
            <Card title="By app"><GroupTable rows={data.byApp} label="History by app" first="App" /></Card>
          </Columns>
          <Columns>
            <Card title="By channel"><GroupTable rows={data.byChannel.map((g) => ({ ...g, name: CHANNELS[g.key] ?? g.key }))} label="History by channel" first="Channel" /></Card>
            <Card title="By device"><GroupTable rows={data.byDevice} label="History by device" first="Device" /></Card>
          </Columns>
          <Columns>
            <Card title="By AI feature"><GroupTable rows={data.byFeature} label="History by feature" first="Feature" /></Card>
            <Card title="By model"><GroupTable rows={data.byModel} label="History by model" first="Model" /></Card>
          </Columns>
        </>
      )}
    </Stack>
  );
}

function OwnSubscriptions({ days }: Readonly<{ days: number }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Subscriptions>(subscriptionsPath(org.slug, days));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <Stack spacing={1.5}>
      <Figures>
        <Stat label="Spent on own subscriptions" value={usd(data.totals.costUsd)} hint="Counted, never limited" />
        <Stat label="Calls" value={count(data.totals.calls)} />
        <Stat label="People" value={count(data.totals.activeUsers)} />
      </Figures>
      <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
      <Columns>
        <Card title="By person"><GroupTable rows={data.byPerson} label="Subscriptions by person" first="Person" empty="Nobody used their own AI app in this period." /></Card>
        <Card title="By model"><GroupTable rows={data.byModel} label="Subscriptions by model" first="Model" empty="Nobody used their own AI app in this period." /></Card>
      </Columns>
    </Stack>
  );
}

/** Usage history by person, app, device, feature and model, and the calls people make through their own AI subscriptions. */
export function History({ title }: Readonly<{ title: string }>) {
  const admin = useIsAdmin();
  const [days, setDays] = useState(30);
  const [tab, setTab] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What was used, by whom and where. Filter by person, channel or app." actions={admin && <RangePicker value={days} onChange={setDays} />} />
      {!admin ? <AdminsOnly what="usage history" /> : (
        <>
          <Tabs value={tab} onChange={(_, v: number) => setTab(v)} aria-label="History">
            <Tab label="Usage" />
            <Tab label="Own subscriptions" />
          </Tabs>
          {tab === 0 ? <UsageHistory days={days} /> : <OwnSubscriptions days={days} />}
        </>
      )}
    </Stack>
  );
}
