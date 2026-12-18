/** Monitors: which websites and APIs answer, how fast, their uptime day by day, and each one's checks and incidents. */
import { DetailDrawer, formatDateTime, KeyValues, PanelSection, SectionHeader, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { checkMonitor, monitorPath, monitorsPath, str, type MonitorDetail, type MonitorRow } from './api.ts';
import { EmbeddedModule, Loaded, percent, Rows, Stats, Status, UptimeBars, useAct } from './common.tsx';

const LIVE = ['monitors', 'incidents'];

const stateOf = (m: MonitorRow) => (m.values.enabled !== true ? 'paused' : m.state.up === null ? 'waiting' : m.state.up ? 'operational' : 'down');
const speed = (ms: number | null) => (ms === null ? '—' : `${ms} ms`);

export function Monitors({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [opened, setOpened] = useState<MonitorRow | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Each address is asked again and again. When it stops answering an incident opens, and it closes by itself when the address answers again." />
      <Loaded<{ items: MonitorRow[]; max: number }> path={monitorsPath(org.slug)} live={LIVE}>
        {({ items, max }) => {
          const count = (state: string) => items.filter((m) => stateOf(m) === state).length;
          return (
            <>
              <Stats items={[['Working', count('operational')], ['Down', count('down')], ['Paused', count('paused')], ['Monitors', items.length, `Up to ${max}`]]} />
              <Rows
                label="Uptime" head={['Monitor', 'State', '24 hours', '30 days', 'Answers in', 'Last 90 days', 'More']} empty="Nothing is checked yet. Add the first monitor below."
                rows={items.map((m) => {
                  const name = str(m.values.name);
                  return {
                    key: m.id,
                    cells: [
                      <div key="name">{name}<Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>{str(m.values.url)}</Typography></div>,
                      <div key="state"><Status value={stateOf(m)} /><Typography variant="caption" color="text.secondary" component="div">{m.state.error}</Typography></div>,
                      percent(m.uptime.day), percent(m.uptime.month), speed(m.averageMs),
                      <Stack key="days" sx={{ minWidth: 200 }}><UptimeBars label={`${name}, day by day`} days={m.days} /></Stack>,
                      <Button key="open" color="inherit" aria-label={`Details: ${name}`} onClick={() => setOpened(m)}>Details</Button>,
                    ],
                  };
                })}
              />
            </>
          );
        }}
      </Loaded>
      <EmbeddedModule module="monitors" title="All monitors" />
      <DetailDrawer open={opened !== null} onClose={() => setOpened(null)} title={str(opened?.values.name)} subtitle={str(opened?.values.url)}>
        {opened && <Loaded<MonitorDetail> path={monitorPath(org.slug, opened.id)} live={LIVE}>{(d, reload) => <Detail detail={d} reload={reload} />}</Loaded>}
      </DetailDrawer>
    </Stack>
  );
}

function Detail({ detail: { monitor: m, checks, incidents }, reload }: Readonly<{ detail: MonitorDetail; reload: () => void }>) {
  const { org } = usePortal();
  const { busy, act } = useAct();
  const { state, uptime } = m;
  return (
    <>
      <PanelSection title="Now" action={<Button variant="outlined" color="inherit" disabled={busy} onClick={() => void act(() => checkMonitor(org.slug, m.id).then(reload), 'Checked.')}>{busy ? 'Checking…' : 'Check now'}</Button>}>
        <KeyValues
          items={[
            ['State', <Status key="s" value={stateOf(m)} />],
            ['Since', state.since && formatDateTime(state.since)],
            ['Last check', state.checkedAt && formatDateTime(state.checkedAt)],
            ['Answer', state.error ?? (state.status && `${state.status} in ${speed(state.ms)}`)],
            ['Certificate', state.certificate && `${state.certificate.daysLeft} days left, until ${formatDateTime(state.certificate.validTo)}`],
            ['Certificate from', state.certificate?.issuer],
          ]}
        />
      </PanelSection>
      <PanelSection title="Uptime">
        <KeyValues items={[['24 hours', percent(uptime.day)], ['7 days', percent(uptime.week)], ['30 days', percent(uptime.month)], ['90 days', percent(uptime.quarter)]]} />
      </PanelSection>
      <PanelSection title="Incidents">
        <Rows label="Incidents" head={['Incident', 'State']} empty="No incident so far." rows={incidents.map((i) => ({ key: i.id, cells: [str(i.values.title), <Status key="s" value={i.values.status} />] }))} />
      </PanelSection>
      <PanelSection title="Last checks">
        <Rows
          label="Last checks" head={['When', 'Result', 'Took']} empty="Not checked yet."
          rows={checks.map((c) => ({ key: c.at, cells: [formatDateTime(c.at), c.error ?? `Answered ${c.status}`, speed(c.ms)] }))}
        />
      </PanelSection>
    </>
  );
}
