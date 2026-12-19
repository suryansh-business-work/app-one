import {
  Card, DetailDrawer, FormDialog, FormSelect, FormStaff, FormText, KeyValues, Loading, Problem, request, rules, ScoreRing, ScrollBox, Stat, useApi, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { flowAt, type Catalog, type Drawing, type Figures as FlowFigures, type Flow, type Revision } from './api.ts';
import { Canvas } from './Canvas.tsx';
import { count, Figures, lasted, Scroll, Status, useAct, when } from './common.tsx';
import { nameOf } from './graph.ts';

type Shared = Readonly<{ flow: Flow; catalog: Catalog; org: string }>;
type Saving = Shared & Readonly<{ onSaved: (flow: Flow) => void }>;

/** An older version's drawing, to look at. */
function OldDrawing({ flow, catalog, org, number }: Shared & Readonly<{ number: number }>) {
  const { data, error, reload } = useApi<{ drawing: Drawing }>(flowAt(org, flow.workflow.id, `/revisions/${number}`));
  if (error) return <Problem error={error} retry={reload} />;
  return data ? <Canvas drawing={data.drawing} catalog={catalog} selected={null} onSelect={() => undefined} /> : <Loading />;
}

/** Every saved version: look at one, or bring it back as the newest. */
export function Versions({ flow, catalog, org, onSaved }: Saving) {
  const { data, error, reload } = useApi<{ items: Revision[] }>(flowAt(org, flow.workflow.id, '/revisions'));
  const [shown, setShown] = useState<number | null>(null);
  const { busy, act } = useAct();
  const restore = async (number: number) => {
    const answer = await act(() => request<Flow>(flowAt(org, flow.workflow.id, '/restore'), { method: 'POST', body: { number } }), `Version ${number} is the newest again`);
    if (!answer) return;
    onSaved(answer);
    setShown(null);
    reload();
  };
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <Card>
      <Scroll>
        <ScrollBox label="Versions">
          <Table size="small" aria-label="Versions">
            <TableHead>
              <TableRow><TableCell>Version</TableCell><TableCell>Note</TableCell><TableCell>By</TableCell><TableCell>When</TableCell><TableCell align="right">Steps</TableCell><TableCell /></TableRow>
            </TableHead>
            <TableBody>
              {data.items.map((v) => (
                <TableRow key={v.number}>
                  <TableCell>{v.number}{v.live && <> <Status status="live" /></>}</TableCell>
                  <TableCell>{v.note}</TableCell>
                  <TableCell>{v.by}</TableCell>
                  <TableCell>{when(v.at)}</TableCell>
                  <TableCell align="right">{v.steps}</TableCell>
                  <TableCell align="right"><Button size="small" color="inherit" onClick={() => setShown(v.number)}>{`Look at ${v.number}`}</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      </Scroll>
      {shown !== null && (
        <DetailDrawer
          open onClose={() => setShown(null)} title={`Version ${shown}`} width="md"
          footer={flow.may.edit && shown !== flow.revision && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void restore(shown)}>Bring it back</Button>}
        >
          <OldDrawing flow={flow} catalog={catalog} org={org} number={shown} />
        </DetailDrawer>
      )}
    </Card>
  );
}

const share = (n: number | null) => (n === null ? '—' : `${n}%`);

/** How the workflow and each of its steps did, and how far it can be trusted. */
export function Insights({ flow, catalog, org }: Shared) {
  const [days, setDays] = useState(30);
  const { data, error, reload } = useApi<FlowFigures>(flowAt(org, flow.workflow.id, `/figures?days=${days}`));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const steps = flow.drawing.nodes.filter((n) => data.steps[n.id]);
  return (
    <Stack spacing={1.5}>
      <TextField select size="small" label="Over" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ width: 160 }}>
        {[7, 30, 90, 365].map((d) => <MenuItem key={d} value={d}>{`${d} days`}</MenuItem>)}
      </TextField>
      <Card title="Can you trust it?">
        <Stack direction="row" sx={{ alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <ScoreRing score={data.score} size={64} label="Trust" />
          <KeyValues columns={1} items={[
            ['Runs that succeed', share(data.success)], ['How people rate them', share(data.rating)], ['AI decisions that were right', share(data.right)],
          ]} />
        </Stack>
      </Card>
      <Figures>
        <Stat label="Runs" value={count(data.runs)} />
        <Stat label="Failed" value={count(data.failed)} />
        <Stat label="Average time" value={lasted(data.seconds)} />
        <Stat label="Records changed" value={count(data.changes)} />
        <Stat label="AI tokens" value={count(data.tokens)} />
      </Figures>
      <Card title="Step by step">
        {steps.length === 0 ? <Typography variant="body2" color="text.secondary">No step has run in this time.</Typography> : (
          <Scroll>
            <ScrollBox label="Figures of the steps">
              <Table size="small" aria-label="Figures of the steps">
                <TableHead>
                  <TableRow><TableCell>Step</TableCell><TableCell align="right">Times</TableCell><TableCell align="right">Failed</TableCell><TableCell align="right">Average time</TableCell><TableCell align="right">AI tokens</TableCell></TableRow>
                </TableHead>
                <TableBody>
                  {steps.map((n) => (
                    <TableRow key={n.id}>
                      <TableCell>{nameOf(catalog, n)}</TableCell>
                      <TableCell align="right">{count(data.steps[n.id].count)}</TableCell>
                      <TableCell align="right">{count(data.steps[n.id].failed)}</TableCell>
                      <TableCell align="right">{`${(data.steps[n.id].ms / 1000).toFixed(1)} s`}</TableCell>
                      <TableCell align="right">{count(data.steps[n.id].tokens)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Scroll>
        )}
      </Card>
    </Stack>
  );
}

const DETAILS = y.object({ name: rules.text().required('Give it a name.'), goal: y.string().trim().defined(), description: y.string().trim().defined(), owner: rules.email(), category: rules.text() });

function EditDetails({ flow, catalog, org, onSaved, onClose }: Saving & Readonly<{ onClose: () => void }>) {
  const { name = '', goal = '', description = '', owner = '', category = '' } = flow.workflow.values;
  const form = useSchemaForm(DETAILS, {
    defaultValues: { name, goal, description, owner, category },
    onSubmit: async (body) => {
      onSaved(await request<Flow>(flowAt(org, flow.workflow.id), { method: 'PUT', body }));
      onClose();
    },
  });
  return (
    <FormDialog title="About this workflow" onClose={onClose} form={form}>
      <FormText name="name" label="Name" required />
      <FormText name="goal" label="Goal" />
      <FormText name="description" label="What it does" multiline />
      <FormStaff name="owner" label="Owner" hint="Told by email when a run fails." />
      <FormSelect name="category" label="Category" options={catalog.categories}>
        <MenuItem value="">None</MenuItem>
      </FormSelect>
    </FormDialog>
  );
}

/** Name, goal, owner and category. */
export function Details(props: Saving) {
  const { flow, catalog } = props;
  const [open, setOpen] = useState(false);
  const v = flow.workflow.values;
  return (
    <Card title="About this workflow" action={flow.may.edit && <Button size="small" color="inherit" onClick={() => setOpen(true)}>Edit</Button>}>
      <KeyValues items={[
        ['Goal', v.goal || '—'], ['Owner', v.owner || '—'], ['Category', catalog.categories.find((c) => c.value === v.category)?.label ?? '—'],
        ['What it does', v.description || '—'], ['Last saved', `${when(flow.savedAt)} by ${flow.savedBy}`],
        ['Live version', flow.live ? `${flow.live.revision}, for ${flow.live.person}` : '—'],
      ]} />
      {open && <EditDetails {...props} onClose={() => setOpen(false)} />}
    </Card>
  );
}
