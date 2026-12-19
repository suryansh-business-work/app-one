import { errorMessage, FormDialog, request, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { analyticsApi, type Catalog, type ChartKind, type Choice, type FunnelSteps, type Metric, type ReadAnswer, type Widget } from './api.ts';
import { FigureBody } from './Figure.tsx';
import { Loaded } from './Shared.tsx';

const SOURCES: Choice[] = [
  { value: 'records', label: 'Records of a portal' },
  { value: 'events', label: 'Events of our apps and websites' },
  { value: 'figures', label: 'A figure of the ready dashboards' },
];
const MEASURES: Choice[] = [
  { value: 'created', label: 'Added in the period' },
  { value: 'reached', label: 'Reached a value, like a stage' },
  { value: 'average', label: 'Average of a number' },
  { value: 'deleted', label: 'Deleted in the period' },
];
const CHARTS: Array<{ value: ChartKind; label: string }> = [
  { value: 'number', label: 'A number' },
  { value: 'line', label: 'A line over time' },
  { value: 'bar', label: 'Bars over time' },
  { value: 'parts', label: 'Parts of a whole' },
  { value: 'list', label: 'A list, largest first' },
];
/** The choice that means "none": an empty value would hide the field's label. */
const NONE = 'none';

type Filled = Required<Metric>;
const BLANK: Filled = { source: 'records', portal: '', module: '', measure: 'created', number: '', field: '', value: '', event: '', figure: '' };

/** The ways a figure can be drawn: parts and lists only for one that is split. */
export function chartsFor(m: Metric): ChartKind[] {
  if (m.source === 'figures') return ['number'];
  return m.field && !m.value ? ['number', 'line', 'bar', 'parts', 'list'] : ['number', 'line', 'bar'];
}

/** The parts of a figure its source uses, without what an earlier choice left behind. */
export function tidy(m: Filled): Metric {
  if (m.source === 'figures') return { source: 'figures', figure: m.figure };
  if (m.source === 'events') return { source: 'events', event: m.event.trim(), field: m.field, value: m.field ? m.value.trim() : '' };
  const split = m.measure === 'created' || m.measure === 'reached';
  return {
    source: 'records', portal: m.portal, module: m.module, measure: m.measure,
    number: m.measure === 'deleted' ? '' : m.number,
    field: split ? m.field : '',
    value: split && m.field ? m.value : '',
  };
}

function Pick({ label, value, options, onChange, none, helperText }: Readonly<{ label: string; value: string; options: Choice[]; onChange: (value: string) => void; none?: string; helperText?: string }>) {
  return (
    <TextField select label={label} value={none ? value || NONE : value} onChange={(e) => onChange(e.target.value === NONE ? '' : e.target.value)} helperText={helperText}>
      {none && <MenuItem value={NONE}>{none}</MenuItem>}
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}

type Change = (next: Partial<Filled>) => void;

function RecordChoices({ catalog, metric: m, change }: Readonly<{ catalog: Catalog; metric: Filled; change: Change }>) {
  const portal = catalog.portals.find((p) => p.id === m.portal);
  const module = portal?.modules.find((x) => x.id === m.module);
  const named = (list: Array<{ id: string; name: string }>) => list.map((x) => ({ value: x.id, label: x.name }));
  const field = module?.fields.find((f) => f.key === m.field);
  const split = m.measure === 'created' || m.measure === 'reached';
  if (catalog.portals.length === 0) return <Alert severity="info">None of the portals you may open has told Analytics about its records yet.</Alert>;
  return (
    <>
      <Pick label="Portal" value={m.portal} options={named(catalog.portals)} onChange={(id) => change({ portal: id, module: '', number: '', field: '', value: '' })} />
      {portal && <Pick label="What to count" value={m.module} options={named(portal.modules)} onChange={(id) => change({ module: id, number: '', field: '', value: '' })} />}
      {module && (
        <>
          <Pick label="Which of them" value={m.measure} options={MEASURES} onChange={(measure) => change({ measure: measure as Filled['measure'] })} helperText={m.measure === 'reached' ? 'Added with the value, or changed to it, in the period.' : undefined} />
          {m.measure !== 'deleted' && module.numbers.length > 0 && <Pick label="Figure" value={m.number} options={module.numbers} none={m.measure === 'average' ? 'Choose a number' : 'How many'} onChange={(number) => change({ number })} helperText={m.measure === 'average' ? undefined : 'A number here is added up.'} />}
          {split && module.fields.length > 0 && <Pick label="By" value={m.field} options={module.fields.map((f) => ({ value: f.key, label: f.label }))} none="Not split" onChange={(key) => change({ field: key, value: '' })} />}
          {split && field && field.options.length > 0 && <Pick label="Only" value={m.value} options={field.options} none={`Every ${field.label.toLowerCase()}`} onChange={(value) => change({ value })} />}
        </>
      )}
    </>
  );
}

function EventChoices({ catalog, metric: m, change }: Readonly<{ catalog: Catalog; metric: Filled; change: Change }>) {
  const { org } = usePortal();
  const known = useApi<FunnelSteps>(analyticsApi(org.slug, 'funnel-steps'));
  const names = (known.data?.events ?? []).map((e) => e.step.slice(e.step.indexOf(':') + 1));
  return (
    <>
      <Autocomplete
        freeSolo
        options={names}
        inputValue={m.event}
        onInputChange={(_, event) => change({ event })}
        renderInput={(params) => <TextField {...params} label="Event" helperText="As your app sends it, like sign_up." />}
      />
      <Pick label="By" value={m.field} options={catalog.eventSplits} none="Not split" onChange={(field) => change({ field, value: '' })} />
      {m.field && <TextField label="Only" value={m.value} onChange={(e) => change({ value: e.target.value })} helperText="Leave empty for all of them, split." />}
    </>
  );
}

type Props = Readonly<{ widget?: Widget; query: string; onSave: (next: Widget) => Promise<void>; onClose: () => void }>;

/** Picks a figure and how it is drawn, with a look at it before it is saved. */
export function WidgetForm({ widget, query, onSave, onClose }: Props) {
  const { org } = usePortal();
  const catalog = useApi<Catalog>(analyticsApi(org.slug, 'metrics'));
  const [metric, setMetric] = useState<Filled>({ ...BLANK, ...widget?.metric });
  const [drawn, setDrawn] = useState<ChartKind>(widget?.chart ?? 'number');
  const [title, setTitle] = useState(widget?.title ?? '');
  const [look, setLook] = useState<ReadAnswer | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const change: Change = (next) => {
    setMetric({ ...metric, ...next });
    setLook(null);
    setProblem(null);
  };
  const chosen = tidy(metric);
  const charts = chartsFor(chosen);
  const chart = charts.includes(drawn) ? drawn : 'number';

  const preview = async () => {
    setProblem(null);
    try {
      setLook(await request<ReadAnswer>(`${analyticsApi(org.slug, 'metrics/read')}?${query}`, { method: 'POST', body: chosen }));
    } catch (error) {
      setProblem(errorMessage(error));
    }
  };
  const refused = (fields: Record<string, string>) => setProblem(Object.values(fields).join(' '));

  return (
    <FormDialog title={widget ? 'Change the figure' : 'Add a figure'} disabled={!catalog.data} onSubmit={() => onSave({ id: widget?.id ?? '', title: title.trim(), chart, metric: chosen })} onFieldErrors={refused} onClose={onClose}>
      <Loaded state={catalog}>
        {(c) => (
          <>
            <Pick label="Count" value={metric.source} options={SOURCES} onChange={(source) => change({ ...BLANK, source: source as Filled['source'] })} />
            {metric.source === 'records' && <RecordChoices catalog={c} metric={metric} change={change} />}
            {metric.source === 'events' && <EventChoices catalog={c} metric={metric} change={change} />}
            {metric.source === 'figures' && <Pick label="Figure" value={metric.figure} options={c.figures} onChange={(figure) => change({ figure })} />}
            <Pick label="Shown as" value={chart} options={CHARTS.filter((x) => charts.includes(x.value))} onChange={(kind) => setDrawn(kind as ChartKind)} helperText={charts.includes('parts') ? undefined : 'Split a figure to show it as parts or a list.'} />
            <TextField label="Title" value={title} onChange={(e) => setTitle(e.target.value)} helperText="Leave empty to name it after what it counts." />
            {problem && <Alert severity="error">{problem}</Alert>}
            <Button variant="outlined" color="inherit" onClick={() => void preview()} sx={{ alignSelf: 'flex-start' }}>Show it</Button>
            {look && (
              <Box component="section" aria-label="Preview" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2 }}>
                <FigureBody title={title.trim() || look.reading.label} reading={look.reading} chart={chart} window={look.window} />
              </Box>
            )}
          </>
        )}
      </Loaded>
    </FormDialog>
  );
}
