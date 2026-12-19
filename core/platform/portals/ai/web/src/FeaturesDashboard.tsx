import { Card, DataTable, DetailHero, DetailPage, FormDialog, KeyValues, sectionPath, Stat, StatusChip, usePortal, type DataColumn } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { featurePath, featuresPath, switchFeature, type FeatureArea, type FeatureDetail as Detail, type FeatureRow, type FeaturesDashboard as Dash } from './api.ts';
import { CallLog } from './calls.tsx';
import { CallsTrend, Columns, count, DailyBars, Figures, GroupTable, Loaded, ms, OpenName, RangePage, Rows, usd, useAreas, useOpened, when, type Col } from './common.tsx';

/** Switching a feature on or off, with what it means for people. */
function SwitchDialog({ feature, onDone, onClose }: Readonly<{ feature: FeatureRow; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const off = feature.enabled;
  return (
    <FormDialog
      title={off ? `Switch off ${feature.name}?` : `Switch on ${feature.name}?`}
      description={off
        ? 'Apps that ask this portal before a call are refused, and the call is logged as stopped. You can switch it on again at any time.'
        : 'Calls of this feature reach the model again and cost money again.'}
      submitLabel={off ? 'Switch off' : 'Switch on'}
      busyLabel={off ? 'Switching off…' : 'Switching on…'}
      danger={off}
      onClose={onClose}
      onSubmit={async () => {
        await switchFeature(org.slug, feature.id, !off);
        onDone();
      }}
    >
      {off && <Alert severity="warning">A portal that does not ask first keeps calling the model: the switch does not reach into other portals.</Alert>}
      {off && feature.whenOff && <Alert severity="info">{`While it is off: ${feature.whenOff}`}</Alert>}
    </FormDialog>
  );
}

function Prompts({ feature }: Readonly<{ feature: FeatureRow }>) {
  const { org } = usePortal();
  if (feature.prompts.length === 0) return null;
  return (
    <Stack component="span" direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      {feature.prompts.map((p) => {
        const text = `${p.title || 'Missing prompt'} (${p.role || '—'}${p.edited ? ', edited' : ''})`;
        return p.inLibrary ? <Link key={p.id} to={`${sectionPath(org.slug, 'prompts')}?prompt=${encodeURIComponent(p.id)}`}>{text}</Link> : <span key={p.id}>{text}</span>;
      })}
    </Stack>
  );
}

/** One feature: what it does, its prompts, what it used per day, model and person, and all its calls. */
export function FeatureDetail({ id, days, onSwitch }: Readonly<{ id: string; days: number; onSwitch: (f: FeatureRow, reload: () => void) => void }>) {
  const { org } = usePortal();
  const areas = useAreas();
  return (
    <Loaded<Detail> path={featurePath(org.slug, id, days)}>
      {({ feature: f, ...data }, reload) => (
        <DetailPage
          backTo={sectionPath(org.slug, 'features-dashboard')}
          backLabel="Back to all features"
          hero={(
            <DetailHero
              title={f.name}
              subtitle={f.key}
              chips={<StatusChip label={f.enabled ? 'On' : 'Off'} tone={f.enabled ? 'good' : 'bad'} />}
              actions={<Button variant="outlined" color={f.enabled ? 'error' : 'inherit'} onClick={() => onSwitch(f, reload)}>{f.enabled ? 'Switch off' : 'Switch on'}</Button>}
            />
          )}
        >
          <Card>
            <KeyValues
              items={[
                ['Area', areas.label(f.area)],
                ['Model', f.model],
                ['Last switched', f.switchedBy ? `${f.switchedBy} · ${when(f.switchedAt)}` : null],
                ['Last call', when(f.lastCalledAt)],
                ['What it does', f.description],
                ['When switched off', f.whenOff],
                ['Prompts', <Prompts key="prompts" feature={f} />],
              ]}
            />
          </Card>
          <Figures>
            <Stat label="Calls" value={count(f.calls)} />
            <Stat label="Failed" value={count(f.failedCalls)} />
            <Stat label="Stopped" value={count(f.skippedCalls)} />
            <Stat label="Tokens" value={count(f.totalTokens)} hint={`${count(f.promptTokens)} in, ${count(f.completionTokens)} out`} />
            <Stat label="Cost" value={usd(f.costUsd)} />
            <Stat label="Average time" value={ms(f.avgDurationMs)} />
          </Figures>
          <Columns>
            <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
            <CallsTrend days={data.daily} />
          </Columns>
          <Columns>
            <Card title="By model"><GroupTable rows={data.byModel} label="Feature calls by model" first="Model" /></Card>
            <Card title="By person"><GroupTable rows={data.byPerson} label="Feature calls by person" first="Person" /></Card>
          </Columns>
          <Card title="Calls"><CallLog days={days} filters={{ feature: f.id }} tableId="ai.feature-calls" /></Card>
        </DetailPage>
      )}
    </Loaded>
  );
}

/** The five features that lead by one figure. */
function Top({ rows, label, of, show }: Readonly<{ rows: FeatureRow[]; label: string; of: (f: FeatureRow) => number; show: (n: number) => string }>) {
  const top = rows.filter((f) => of(f) > 0).sort((a, b) => of(b) - of(a)).slice(0, 5);
  return <Rows label={label} rows={top} id={(f) => f.id} empty="No calls in this period." cols={[{ head: 'Feature', cell: (f) => f.name }, { head: label, num: true, cell: (f) => show(of(f)) }]} />;
}

type Open = { feature: FeatureRow; done: () => void };

function FeatureList({ data, onOpen, onSwitch }: Readonly<{ data: Dash; onOpen: (id: string) => void; onSwitch: (f: FeatureRow) => void }>) {
  const areas = useAreas();
  const { totals } = data;
  const areaCols: Col<FeatureArea>[] = [
    { head: 'Area', cell: (a) => areas.label(a.area) },
    { head: 'Features', num: true, cell: (a) => a.features },
    { head: 'On', num: true, cell: (a) => a.enabled },
    { head: 'Calls', num: true, cell: (a) => count(a.calls) },
    { head: 'Failed', num: true, cell: (a) => count(a.failedCalls) },
    { head: 'Tokens', num: true, cell: (a) => count(a.totalTokens) },
    { head: 'Cost', num: true, cell: (a) => usd(a.costUsd) },
  ];
  const columns: DataColumn<FeatureRow>[] = [
    { field: 'name', header: 'Feature', hideable: false, render: (f) => <OpenName name={f.name} hint={f.key} onOpen={() => onOpen(f.id)} /> },
    { field: 'key', header: 'Key', hidden: true },
    { field: 'area', header: 'Area', type: 'enum', options: areas.options, render: (f) => areas.label(f.area) },
    { field: 'model', header: 'Model' },
    { field: 'calls', header: 'Calls', type: 'number' },
    { field: 'failedCalls', header: 'Failed', type: 'number' },
    { field: 'skippedCalls', header: 'Stopped', type: 'number', hidden: true },
    { field: 'totalTokens', header: 'Tokens', type: 'number' },
    { field: 'costUsd', header: 'Cost', type: 'number', render: (f) => usd(f.costUsd) },
    { field: 'avgDurationMs', header: 'Avg time', type: 'number', render: (f) => ms(f.avgDurationMs) },
    { field: 'lastCalledAt', header: 'Last call', type: 'datetime' },
    { field: 'enabled', header: 'On', type: 'boolean', render: (f) => <Switch checked={f.enabled} onChange={() => onSwitch(f)} slotProps={{ input: { 'aria-label': `${f.name} on` } }} /> },
  ];
  const off = data.features.filter((f) => !f.enabled);
  return (
    <>
      <Figures>
        <Stat label="Features" value={count(totals.featuresTotal)} hint={`${totals.featuresEnabled} on, ${totals.featuresUsed} used`} />
        <Stat label="Calls" value={count(totals.calls)} />
        <Stat label="Failed" value={count(totals.failedCalls)} />
        <Stat label="Stopped" value={count(totals.skippedCalls)} />
        <Stat label="Tokens" value={count(totals.totalTokens)} />
        <Stat label="Cost" value={usd(totals.costUsd)} hint={totals.unpricedCalls ? `${totals.unpricedCalls} calls have no price` : undefined} />
        <Stat label="Average time" value={ms(totals.avgDurationMs)} />
      </Figures>
      {off.length > 0 && <Alert severity="info">{`Switched off: ${off.map((f) => f.name).join(', ')}.`}</Alert>}
      <Columns>
        <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
        <CallsTrend days={data.daily} />
      </Columns>
      <Columns>
        <Card title="Most called"><Top rows={data.features} label="Calls" of={(f) => f.calls} show={count} /></Card>
        <Card title="Most expensive"><Top rows={data.features} label="Cost" of={(f) => f.costUsd} show={usd} /></Card>
      </Columns>
      <Card title="By area"><Rows label="Features by area" rows={data.areas} cols={areaCols} id={(a) => a.area} empty="No features yet." /></Card>
      <Card title="Features">
        <DataTable<FeatureRow>
          tableId="ai.features" ariaLabel="Features" columns={columns} rows={data.features} getRowId={(f) => f.id}
          searchPlaceholder="Name, key or model" defaultSort={{ field: 'costUsd', dir: 'desc' }}
          emptyText="No AI features yet. A portal's first AI call adds one, or add one under AI features › Features."
        />
      </Card>
    </>
  );
}

/** Every AI feature with its switch and what it used over the range, totals and areas on top; one feature opens on its own page. */
export function FeaturesDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [open, setOpen] = useOpened('feature');
  const [switching, setSwitching] = useState<Open | null>(null);
  return (
    <RangePage title={title} description="Every place the organization uses AI: switch features off, and see what each one costs." what="AI features" opened={open !== null}>
      {(days) => (
        <>
          {open ? <FeatureDetail id={open} days={days} onSwitch={(feature, done) => setSwitching({ feature, done })} /> : (
            <Loaded<Dash> path={featuresPath(org.slug, days)}>
              {(data, reload) => <FeatureList data={data} onOpen={setOpen} onSwitch={(feature) => setSwitching({ feature, done: reload })} />}
            </Loaded>
          )}
          {switching && <SwitchDialog feature={switching.feature} onClose={() => setSwitching(null)} onDone={() => { setSwitching(null); switching.done(); }} />}
        </>
      )}
    </RangePage>
  );
}
