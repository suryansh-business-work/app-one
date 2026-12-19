import {
  Card, type DataColumn, DataTable, FormDialog, FormText, Loading, Problem, request, rules, SectionHeader, tokens, useApi, useFormField, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { at, flowPage, type Catalog, type Draft, type Drawing, type Flow, type FlowFigures, type FlowList, type FlowRow, type Template } from './api.ts';
import { Canvas } from './Canvas.tsx';
import { percent, Status, statusOf, useOpened } from './common.tsx';
import { Workflow } from './Workflow.tsx';

type How = 'blank' | 'template' | 'ai';
const NEW = y.object({
  how: y.string<How>().defined(),
  name: rules.text().when('how', ([how], name) => (how === 'blank' ? name.required('Give it a name.') : name)),
  text: y.string().trim().when('how', ([how], text) => (how === 'ai' ? text.min(10, 'Say it in at least 10 characters.') : text)),
  template: y.mixed<Template>().nullable().when('how', ([how], template) => (how === 'template' ? template.required('Pick a template.') : template)),
});

function Templates({ org }: Readonly<{ org: string }>) {
  const { value: picked, onChange: onPick, error: wrong } = useFormField<Template | null>('template');
  const { data, error, reload } = useApi<{ items: Template[] }>(at(org, 'flow-templates'));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 1 }}>
        {data.items.map((t) => (
          <ButtonBase
            key={t.id} aria-pressed={picked?.id === t.id} onClick={() => onPick(t)}
            sx={{ display: 'block', textAlign: 'left', p: 1.25, border: 1, borderColor: picked?.id === t.id ? tokens.accent : 'divider', borderRadius: 1 }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{t.name}</Typography>
            <Typography variant="caption" color="text.secondary" component="div">{t.description}</Typography>
          </ButtonBase>
        ))}
      </Box>
      {wrong && <FormHelperText error>{wrong}</FormHelperText>}
      {picked && <Typography variant="body2">{`It needs: ${picked.needs.join(' ')}`}</Typography>}
    </>
  );
}

function Preview({ org, drawing }: Readonly<{ org: string; drawing: Drawing }>) {
  const { data } = useApi<Catalog>(at(org, 'flow-catalog'));
  return data && <Canvas key={JSON.stringify(drawing)} drawing={drawing} catalog={data} selected={null} onSelect={() => undefined} height={320} />;
}

/** A new draft: from a template, drawn by AI from a description, or empty. */
function NewWorkflow({ org, onClose }: Readonly<{ org: string; onClose: () => void }>) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft | null>(null);
  const form = useSchemaForm(NEW, {
    defaultValues: { how: 'template' as How, name: '', text: '', template: null as Template | null },
    onSubmit: async ({ name, text = '', template: picked }) => {
      if (toDraw) {
        const made = await request<Draft>(at(org, 'flow-drafts'), { method: 'POST', body: { request: text } });
        setDraft(made);
        form.setValue('name', name || made.name);
        return;
      }
      const from = { blank: {}, template: { template: picked?.id }, ai: { drawing: draft?.drawing, description: draft?.description, goal: text.slice(0, 200) } }[how];
      const flow = await request<Flow>(at(org, 'flows'), { method: 'POST', body: { name, ...from } });
      navigate(flowPage(org, flow.workflow.id));
    },
  });
  const [how, template] = form.watch(['how', 'template']);
  /** AI draws first; the draft is made once the person has seen it. */
  const toDraw = how === 'ai' && !draft;
  const shown = { blank: undefined, template: template?.drawing, ai: draft?.drawing }[how];
  return (
    <FormDialog
      title="New workflow" description="It starts as a draft: nothing runs until it is live." maxWidth="lg"
      submitLabel={toDraw ? 'Draw it' : 'Create'} busyLabel={toDraw ? 'Drawing…' : 'Creating…'}
      onClose={onClose} form={form}
    >
      <ToggleButtonGroup size="small" exclusive value={how} onChange={(_, next: How | null) => { if (next) form.setValue('how', next); }} aria-label="Start from">
        <ToggleButton value="template">A template</ToggleButton>
        <ToggleButton value="ai">A description, drawn by AI</ToggleButton>
        <ToggleButton value="blank">Nothing</ToggleButton>
      </ToggleButtonGroup>
      <FormText name="name" label="Name" required={how === 'blank'} hint={how === 'blank' ? undefined : 'Empty: a name that fits.'} />
      {how === 'ai' && (
        <FormText
          name="text" label="What should happen" multiline minRows={3} onChange={() => setDraft(null)}
          placeholder="When a new lead comes in, let AI decide how promising it is. Email promising ones to sales, and send the others a friendly message."
        />
      )}
      {how === 'template' && <Templates org={org} />}
      {how === 'ai' && draft && (
        <Alert severity={draft.issues.length ? 'warning' : 'success'}>
          {`${draft.name}: ${draft.issues.length ? `${draft.issues.length} to look at. You can fix that on the drawing.` : draft.description}`}
        </Alert>
      )}
      {shown && <Preview org={org} drawing={shown} />}
    </FormDialog>
  );
}

const STARTS: Record<string, string> = { hand: 'by hand', event: 'on events' };
const good = (f: FlowFigures | null) => (f ? percent(f.succeeded, f.succeeded + f.failed) : '—');
const COLUMNS: DataColumn<FlowRow>[] = [
  {
    field: 'values.name', header: 'Workflow', hideable: false, minWidth: 220,
    render: (r) => (
      <>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.values.name}</Typography>
        <Typography variant="caption" color="text.secondary" component="div" noWrap sx={{ maxWidth: 420 }}>{r.values.goal}</Typography>
      </>
    ),
  },
  {
    field: 'values.status', header: 'Status', type: 'enum', options: ['draft', 'live', 'paused'].map((value) => ({ value, label: statusOf(value)[0] })),
    render: (r) => <Status status={r.values.status} />,
  },
  { field: 'values.starts', header: 'Starts', value: (r) => r.values.starts.map((s) => STARTS[s]).join(', ') },
  { field: 'figures.runs', header: 'Runs (30 days)', type: 'number', align: 'right' },
  { field: 'succeeded', header: 'Succeeded', align: 'right', sortable: false, value: (r) => good(r.figures) },
  { field: 'figures.lastAt', header: 'Last run', type: 'datetime' },
  { field: 'values.owner', header: 'Owner' },
  { field: 'updatedAt', header: 'Changed', type: 'datetime', hidden: true },
];

function List({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useApi<FlowList>(at(org.slug, 'flows'));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="What happens on its own: when an event comes in, at a set time, or at the press of a button."
        actions={<Button variant="contained" color="inherit" size="small" startIcon={<Add />} onClick={() => setOpen(true)}>New workflow</Button>}
      />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <Card>
          <DataTable
            tableId="workflows" ariaLabel="Workflows" columns={COLUMNS} rows={data.items} getRowId={(r) => r.id} rowLabel={(r) => r.values.name}
            onRowClick={(r) => navigate(flowPage(org.slug, r.id))} emptyText="No workflows yet. Start from a template, or let AI draw one."
          />
        </Card>
      )}
      {open && <NewWorkflow org={org.slug} onClose={() => setOpen(false)} />}
    </Stack>
  );
}

export function Workflows({ title }: Readonly<{ title: string }>) {
  const id = useOpened();
  return id ? <Workflow key={id} /> : <List title={title} />;
}
