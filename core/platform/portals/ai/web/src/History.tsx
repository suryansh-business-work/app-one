import { Card, DayBars, Stat, useDebounced, usePortal, UrlTabs } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { historyPath, subscriptionsPath, type History as Data, type OwnTools, type Subscriptions, type ToolGroup } from './api.ts';
import { CHANNELS, Columns, count, DailyBars, Empty, Figures, GroupTable, Loaded, named, pct, RangePage, Rows, usd, when } from './common.tsx';

function UsageHistory({ days }: Readonly<{ days: number }>) {
  const { org } = usePortal();
  const [person, setPerson] = useState('');
  const [channel, setChannel] = useState('');
  const [app, setApp] = useState('');
  const filters = { person: useDebounced(person, 300), channel, app: useDebounced(app, 300) };
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <TextField label="Person" placeholder="name@company.com" value={person} onChange={(e) => setPerson(e.target.value)} />
        <TextField select label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} sx={{ minWidth: 160 }}>
          <MenuItem value="">All channels</MenuItem>
          {Object.entries(CHANNELS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
        </TextField>
        <TextField label="App" placeholder="crm" value={app} onChange={(e) => setApp(e.target.value)} />
      </Stack>
      <Loaded<Data> path={historyPath(org.slug, days, filters)}>
        {(data) => (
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
              <Card title="By channel"><GroupTable rows={named(data.byChannel, CHANNELS)} label="History by channel" first="Channel" /></Card>
              <Card title="By device"><GroupTable rows={data.byDevice} label="History by device" first="Device" /></Card>
            </Columns>
            <Columns>
              <Card title="By AI feature"><GroupTable rows={data.byFeature} label="History by feature" first="Feature" /></Card>
              <Card title="By model"><GroupTable rows={data.byModel} label="History by model" first="Model" /></Card>
            </Columns>
          </>
        )}
      </Loaded>
    </Stack>
  );
}

function ToolTable({ rows, label, first }: Readonly<{ rows: ToolGroup[]; label: string; first: string }>) {
  return (
    <Rows
      label={label} rows={rows} id={(r) => r.key} empty="No AI app used a tool in this period."
      cols={[
        { head: first, cell: (r) => r.key },
        { head: 'Calls', num: true, cell: (r) => count(r.calls) },
        { head: 'Failed', num: true, cell: (r) => count(r.failedCalls) },
        { head: 'People', num: true, cell: (r) => count(r.people) },
        { head: 'Last call', cell: (r) => when(r.lastAt) },
      ]}
    />
  );
}

/** What people's own AI apps read and changed in the portals through the MCP tools. */
function Tools({ tools }: Readonly<{ tools: OwnTools }>) {
  return (
    <>
      <Figures>
        <Stat label="Tool calls" value={count(tools.calls)} hint="Through the portals' MCP tools" />
        <Stat label="Failed" value={count(tools.failedCalls)} />
        <Stat label="Changes made" value={count(tools.writes)} />
        <Stat label="People" value={count(tools.people)} />
      </Figures>
      <Card title="Tool calls per day">
        {tools.calls === 0 ? <Empty>No AI app used a tool in this period.</Empty> : (
          <DayBars label="Tool calls per day" bars={tools.daily.map((d) => ({ key: d.date, text: `${d.date}: ${count(d.calls)} calls`, parts: [{ value: d.calls, color: 'primary.main' }] }))} />
        )}
      </Card>
      <Columns>
        <Card title="By person"><ToolTable rows={tools.byPerson} label="Tool calls by person" first="Person" /></Card>
        <Card title="By AI app"><ToolTable rows={tools.byClient} label="Tool calls by AI app" first="AI app" /></Card>
      </Columns>
      <Columns>
        <Card title="By portal"><ToolTable rows={tools.byApp} label="Tool calls by portal" first="Portal" /></Card>
        <Card title="By tool"><ToolTable rows={tools.byTool} label="Tool calls by tool" first="Tool" /></Card>
      </Columns>
    </>
  );
}

const NOBODY = 'Nobody reported model usage of their own AI app in this period.';

function OwnApps({ days }: Readonly<{ days: number }>) {
  const { org } = usePortal();
  return (
    <Loaded<Subscriptions> path={subscriptionsPath(org.slug, days)}>
      {(data) => (
        <Stack spacing={1.5}>
          <Tools tools={data.tools} />
          <Figures>
            <Stat label="Spent on own subscriptions" value={usd(data.totals.costUsd)} hint="Counted, never limited" />
            <Stat label="Model calls" value={count(data.totals.calls)} />
          </Figures>
          <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
          <Columns>
            <Card title="Model usage by person"><GroupTable rows={data.byPerson} label="Subscriptions by person" first="Person" empty={NOBODY} /></Card>
            <Card title="Model usage by model"><GroupTable rows={data.byModel} label="Subscriptions by model" first="Model" empty={NOBODY} /></Card>
          </Columns>
        </Stack>
      )}
    </Loaded>
  );
}

/** Usage history by person, app, device, feature and model, and what people's own AI apps did. */
export function History({ title }: Readonly<{ title: string }>) {
  return (
    <RangePage title={title} description="What was used, by whom and where. Filter by person, channel or app." what="usage history">
      {(days) => (
        <UrlTabs
          label="History"
          items={[
            { value: 'usage', label: 'Usage', content: <UsageHistory days={days} /> },
            { value: 'own', label: 'Own AI apps', content: <OwnApps days={days} /> },
          ]}
        />
      )}
    </RangePage>
  );
}
