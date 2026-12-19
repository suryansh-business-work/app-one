import { errorMessage, FormAutocomplete, FormDialog, FormSelect, FormText, request, useApi, useFormScope, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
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

const METRIC = y.object({
  source: y.string<Metric['source']>().defined(),
  portal: y.string().when('source', { is: 'records', then: (s) => s.required('Choose a portal.') }).defined(),
  module: y.string().when('source', { is: 'records', then: (s) => s.required('Choose what to count.') }).defined(),
  measure: y.string<Filled['measure']>().defined(),
  number: y.string().when('measure', { is: 'average', then: (s) => s.required('Choose a number.') }).defined(),
  field: y.string().defined(),
  value: y.string().defined(),
  event: y.string().when('source', { is: 'events', then: (s) => s.trim().required('Choose an event.') }).defined(),
  figure: y.string().when('source', { is: 'figures', then: (s) => s.required('Choose a figure.') }).defined(),
});
const schema = y.object({ title: y.string().trim().defined(), chart: y.string<ChartKind>().defined(), metric: METRIC });

/** What is counted, and how to empty the choices that hang on another one. */
function useMetric(): [Filled, (...keys: Array<keyof Filled>) => void] {
  const form = useFormScope();
  return [form.watch('metric'), (...keys) => keys.forEach((key) => form.setValue(`metric.${key}`, ''))];
}

function RecordChoices({ catalog }: Readonly<{ catalog: Catalog }>) {
  const [m, clear] = useMetric();
  const portal = catalog.portals.find((p) => p.id === m.portal);
  const module = portal?.modules.find((x) => x.id === m.module);
  const named = (list: Array<{ id: string; name: string }>) => list.map((x) => ({ value: x.id, label: x.name }));
  const field = module?.fields.find((f) => f.key === m.field);
  const split = m.measure === 'created' || m.measure === 'reached';
  const average = m.measure === 'average';
  if (catalog.portals.length === 0) return <Alert severity="info">None of the portals you may open has told Analytics about its records yet.</Alert>;
  return (
    <>
      <FormSelect name="metric.portal" label="Portal" options={named(catalog.portals)} onChange={() => clear('module', 'number', 'field', 'value')} />
      {portal && <FormSelect name="metric.module" label="What to count" options={named(portal.modules)} onChange={() => clear('number', 'field', 'value')} />}
      {module && (
        <>
          <FormSelect name="metric.measure" label="Which of them" options={MEASURES} hint={m.measure === 'reached' ? 'Added with the value, or changed to it, in the period.' : undefined} />
          {m.measure !== 'deleted' && module.numbers.length > 0 && <FormSelect name="metric.number" label="Figure" options={module.numbers} none={average ? 'Choose a number' : 'How many'} hint={average ? undefined : 'A number here is added up.'} />}
          {split && module.fields.length > 0 && <FormSelect name="metric.field" label="By" options={module.fields.map((f) => ({ value: f.key, label: f.label }))} none="Not split" onChange={() => clear('value')} />}
          {split && field && field.options.length > 0 && <FormSelect name="metric.value" label="Only" options={field.options} none={`Every ${field.label.toLowerCase()}`} />}
        </>
      )}
    </>
  );
}

function EventChoices({ catalog }: Readonly<{ catalog: Catalog }>) {
  const { org } = usePortal();
  const [m, clear] = useMetric();
  const known = useApi<FunnelSteps>(analyticsApi(org.slug, 'funnel-steps'));
  const names = (known.data?.events ?? []).map((e) => e.step.slice(e.step.indexOf(':') + 1));
  return (
    <>
      <FormAutocomplete name="metric.event" label="Event" hint="As your app sends it, like sign_up." freeSolo options={names.map((name) => ({ value: name, label: name }))} />
      <FormSelect name="metric.field" label="By" options={catalog.eventSplits} none="Not split" onChange={() => clear('value')} />
      {m.field && <FormText name="metric.value" label="Only" hint="Leave empty for all of them, split." />}
    </>
  );
}

/** The chosen chart, or a number where the figure cannot be drawn so. */
const drawnAs = (kind: ChartKind, m: Metric): ChartKind => (chartsFor(m).includes(kind) ? kind : 'number');

type Props = Readonly<{ widget?: Widget; query: string; onSave: (next: Widget) => Promise<void>; onClose: () => void }>;

/** Picks a figure and how it is drawn, with a look at it before it is saved. */
export function WidgetForm({ widget, query, onSave, onClose }: Props) {
  const { org } = usePortal();
  const catalog = useApi<Catalog>(analyticsApi(org.slug, 'metrics'));
  const form = useSchemaForm(schema, {
    defaultValues: { title: widget?.title ?? '', chart: widget?.chart ?? 'number', metric: { ...BLANK, ...widget?.metric } },
    onSubmit: (values) => {
      const sent = tidy(values.metric);
      return onSave({ id: widget?.id ?? '', title: values.title, chart: drawnAs(values.chart, sent), metric: sent });
    },
  });
  const { title, chart: drawn, metric } = form.watch();
  const chosen = tidy(metric);
  const charts = chartsFor(chosen);
  const chart = drawnAs(drawn, chosen);
  /** What "Show it" brought, for the choices it was asked with. */
  const [asked, setAsked] = useState<{ of: string; look?: ReadAnswer; problem?: string } | null>(null);
  const of = JSON.stringify(chosen);
  const { look, problem } = asked?.of === of ? asked : {};

  const preview = async () => {
    // Touched too, so that a message goes as soon as the choice is made.
    form.setValue('metric', metric, { shouldTouch: true, shouldValidate: true });
    if (!METRIC.isValidSync(metric)) return;
    try {
      setAsked({ of, look: await request<ReadAnswer>(`${analyticsApi(org.slug, 'metrics/read')}?${query}`, { method: 'POST', body: chosen }) });
    } catch (error) {
      setAsked({ of, problem: errorMessage(error) });
    }
  };

  return (
    <FormDialog title={widget ? 'Change the figure' : 'Add a figure'} disabled={!catalog.data} form={form} onClose={onClose}>
      <Loaded state={catalog}>
        {(c) => (
          <>
            <FormSelect name="metric.source" label="Count" options={SOURCES} onChange={(source) => form.setValue('metric', { ...BLANK, source: source as Metric['source'] })} />
            {metric.source === 'records' && <RecordChoices catalog={c} />}
            {metric.source === 'events' && <EventChoices catalog={c} />}
            {metric.source === 'figures' && <FormSelect name="metric.figure" label="Figure" options={c.figures} />}
            <TextField select label="Shown as" value={chart} onChange={(e) => form.setValue('chart', e.target.value as ChartKind)} helperText={charts.includes('parts') ? undefined : 'Split a figure to show it as parts or a list.'}>
              {CHARTS.filter((x) => charts.includes(x.value)).map((x) => <MenuItem key={x.value} value={x.value}>{x.label}</MenuItem>)}
            </TextField>
            <FormText name="title" label="Title" hint="Leave empty to name it after what it counts." />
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
