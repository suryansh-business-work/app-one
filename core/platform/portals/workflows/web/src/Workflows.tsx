import { Card, DataTable, FormDialog, Loading, Problem, request, SectionHeader, tokens, useApi, usePortal, type DataColumn } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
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

function Templates({ org, picked, onPick }: Readonly<{ org: string; picked: Template | null; onPick: (t: Template) => void }>) {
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
  const [how, setHow] = useState<How>('template');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [template, setTemplate] = useState<Template | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** AI draws first; the draft is made once the person has seen it. */
  const toDraw = how === 'ai' && !draft;

  const submit = async () => {
    if (toDraw) {
      const made = await request<Draft>(at(org, 'flow-drafts'), { method: 'POST', body: { request: text } });
      setDraft(made);
      setName(name || made.name);
      return;
    }
    const from = {
      blank: {}, template: { template: template?.id }, ai: { drawing: draft?.drawing, description: draft?.description, goal: text.slice(0, 200) },
    }[how];
    const flow = await request<Flow>(at(org, 'flows'), { method: 'POST', body: { name, ...from } });
    navigate(flowPage(org, flow.workflow.id));
  };
  const shown = { blank: undefined, template: template?.drawing, ai: draft?.drawing }[how];
  return (
    <FormDialog
      title="New workflow" description="It starts as a draft: nothing runs until it is live." maxWidth="lg"
      submitLabel={toDraw ? 'Draw it' : 'Create'} busyLabel={toDraw ? 'Drawing…' : 'Creating…'}
      disabled={how === 'template' ? !template : toDraw && text.trim().length < 10}
      onClose={onClose} onFieldErrors={setErrors} onSubmit={submit}
    >
      <Stack spacing={1.5}>
        <ToggleButtonGroup size="small" exclusive value={how} onChange={(_, next: How | null) => setHow(next ?? how)} aria-label="Start from">
          <ToggleButton value="template">A template</ToggleButton>
          <ToggleButton value="ai">A description, drawn by AI</ToggleButton>
          <ToggleButton value="blank">Nothing</ToggleButton>
        </ToggleButtonGroup>
        <TextField
          size="small" fullWidth label="Name" value={name} onChange={(e) => setName(e.target.value)} required={how === 'blank'} error={Boolean(errors.name)}
          helperText={errors.name ?? (how === 'blank' ? undefined : 'Empty: a name that fits.')}
        />
        {how === 'ai' && (
          <TextField
            label="What should happen" fullWidth multiline minRows={3} value={text} onChange={(e) => { setText(e.target.value); setDraft(null); }}
            placeholder="When a new lead comes in, let AI decide how promising it is. Email promising ones to sales, and send the others a friendly message."
          />
        )}
        {how === 'template' && <Templates org={org} picked={template} onPick={setTemplate} />}
        {how === 'ai' && draft && (
          <Alert severity={draft.issues.length ? 'warning' : 'success'}>
            {`${draft.name}: ${draft.issues.length ? `${draft.issues.length} to look at. You can fix that on the drawing.` : draft.description}`}
          </Alert>
        )}
        {shown && <Preview org={org} drawing={shown} />}
      </Stack>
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
