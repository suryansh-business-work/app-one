import { ApiError, Card, canManage, DashboardGrid, errorMessage, notifyError, notifySuccess, request, SectionHeader, useApi, useConfirm, usePortal, type DashboardWidget } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type ChartKind, type DashboardData, type DashboardDraft, type Widget } from './api.ts';
import { BehindButton } from './Behind.tsx';
import { DashboardForm, draftOf } from './DashboardForm.tsx';
import { ExportButton } from './Exports.tsx';
import { FigureBody } from './Figure.tsx';
import { ChartNotes, lastDay } from './Notes.tsx';
import { PeriodBar, periodQuery, viewerOffset, type Period } from './Period.tsx';
import { Loaded } from './Shared.tsx';
import { OWN_FIGURE } from './Watch.tsx';
import { WidgetForm } from './WidgetForm.tsx';

const SIZES: Record<ChartKind, { w: number; h: number; minW: number; minH: number }> = {
  number: { w: 3, h: 2, minW: 2, minH: 2 },
  line: { w: 6, h: 5, minW: 3, minH: 3 },
  bar: { w: 6, h: 5, minW: 3, minH: 3 },
  parts: { w: 4, h: 5, minW: 3, minH: 3 },
  list: { w: 4, h: 5, minW: 3, minH: 3 },
};

/** The period as the server reads it, with what it is compared with said out loud: left out, it is the dashboard's own. */
const queryOf = (p: Period) => `${periodQuery(p)}${p.compare === 'year' ? '' : '&compare=previous'}`;

/** What is open over the dashboard. */
type Opened = { kind: 'settings' } | { kind: 'figure'; widget?: Widget };

type ViewProps = Readonly<{ data: DashboardData; query: string; period: Period; onPeriod: (next: Period) => void; onBack: () => void; reload: () => void }>;

function DashboardView({ data, query, period, onPeriod, onBack, reload }: ViewProps) {
  const { org, session } = usePortal();
  const confirm = useConfirm();
  const manager = canManage(session, org);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [sending, setSending] = useState(false);
  const { dashboard, window, widgets, notes } = data;
  const path = analyticsApi(org.slug, `dashboards/${encodeURIComponent(dashboard.id)}`);

  const save = async (next: DashboardDraft) => {
    try {
      await request(path, { method: 'PUT', body: { version: dashboard.version, dashboard: next } });
    } catch (error) {
      // Somebody else was first: what they changed is loaded, and saving again goes on top of it.
      if (error instanceof ApiError && error.status === 409) reload();
      throw error;
    }
    setOpened(null);
    reload();
  };
  const withWidgets = (list: Widget[]) => ({ ...draftOf(dashboard), widgets: list });
  const saveWidget = (w: Widget) => {
    const known = dashboard.widgets.some((x) => x.id === w.id);
    return save(withWidgets(known ? dashboard.widgets.map((x) => (x.id === w.id ? w : x)) : [...dashboard.widgets, w]));
  };
  const removeWidget = async (id: string, title: string) => {
    if (!(await confirm({ title: `Take ${title} off this dashboard?`, confirmLabel: 'Take it off', destructive: true }))) return;
    try {
      await save(withWidgets(dashboard.widgets.filter((x) => x.id !== id)));
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
  const send = async () => {
    if (!(await confirm({ title: `Mail ${dashboard.name} now?`, message: `It goes to ${dashboard.mail.recipients.join(', ')}.`, confirmLabel: 'Send' }))) return;
    setSending(true);
    try {
      const { sent } = await request<{ sent: number }>(`${path}/send`, { method: 'POST' });
      notifySuccess(sent === 1 ? 'One mail is on its way.' : `${sent} mails are on their way.`);
    } catch (error) {
      notifyError(errorMessage(error));
    } finally {
      setSending(false);
    }
  };

  const frames: DashboardWidget[] = widgets.map((w) => ({
    id: w.id,
    title: w.title,
    ...SIZES[w.chart],
    render: () => (
      <Stack spacing={1}>
        <FigureBody title={w.title} reading={w} chart={w.chart} window={window} />
        <Stack direction="row" sx={{ flexWrap: 'wrap' }}>
          {w.metric && w.state === 'ok' && <BehindButton title={w.title} metric={w.metric} query={query} watched={w.metric.source === 'figures' ? { tile: w.metric.figure! } : { tile: OWN_FIGURE, figure: `${dashboard.id}/${w.id}` }} />}
          {w.metric && dashboard.mayEdit && <Button size="small" color="inherit" aria-label={`Change ${w.title}`} onClick={() => setOpened({ kind: 'figure', widget: dashboard.widgets.find((x) => x.id === w.id) })}>Change</Button>}
          {dashboard.mayEdit && <Button size="small" color="inherit" aria-label={`Take off ${w.title}`} onClick={() => void removeWidget(w.id, w.title)}>Take off</Button>}
        </Stack>
      </Stack>
    ),
  }));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={dashboard.name}
        description={dashboard.description || undefined}
        actions={(
          <>
            <Button color="inherit" onClick={onBack}>All dashboards</Button>
            <PeriodBar value={period} onChange={onPeriod} compares />
            <ExportButton what="dashboard" path={`${path}/export`} query={query} />
            {manager && dashboard.mail.recipients.length > 0 && widgets.length > 0 && <Button variant="outlined" color="inherit" disabled={sending} onClick={() => void send()}>{sending ? 'Sending…' : 'Mail it now'}</Button>}
            {dashboard.mayEdit && <Button variant="outlined" color="inherit" onClick={() => setOpened({ kind: 'settings' })}>Share and settings</Button>}
            {dashboard.mayEdit && <Button variant="contained" color="inherit" onClick={() => setOpened({ kind: 'figure' })}>Add a figure</Button>}
          </>
        )}
      />
      {widgets.length === 0
        ? <Card><Typography variant="body2" color="text.secondary">{dashboard.mayEdit ? 'This dashboard is empty. Add the first figure.' : 'There is nothing on this dashboard yet.'}</Typography></Card>
        : <DashboardGrid dashboardId={`analytics-${dashboard.id}`} exportName={dashboard.name} widgets={frames} />}
      <ChartNotes notes={notes} day={lastDay(window)} onChange={reload} />
      {opened?.kind === 'settings' && <DashboardForm title="Share and settings" draft={draftOf(dashboard)} onSave={save} onClose={() => setOpened(null)} />}
      {opened?.kind === 'figure' && <WidgetForm widget={opened.widget} query={query} onSave={saveWidget} onClose={() => setOpened(null)} />}
    </Stack>
  );
}

/** One dashboard over the period it opens with, or another one while it is open. */
export function DashboardPage({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org } = usePortal();
  const [chosen, setChosen] = useState<Period | null>(null);
  const state = useApi<DashboardData>(`${analyticsApi(org.slug, `dashboards/${encodeURIComponent(id)}/data`)}?${chosen ? queryOf(chosen) : `offset=${viewerOffset()}`}`);
  return (
    <Stack spacing={2}>
      <Loaded state={state}>
        {(data) => {
          const period: Period = chosen ?? { days: data.dashboard.days, platform: 'all', compare: data.dashboard.compare };
          return <DashboardView data={data} query={queryOf(period)} period={period} onPeriod={setChosen} onBack={onBack} reload={state.reload} />;
        }}
      </Loaded>
      {state.error && !state.data && <Button color="inherit" onClick={onBack} sx={{ alignSelf: 'flex-start' }}>All dashboards</Button>}
    </Stack>
  );
}
