/** One manual run: its cases to go through, who runs them, and the report. */
import {
  Card, DetailDrawer, DetailHero, DetailPage, Empty, FormDialog, formatDate, formatDateTime, KeyValues, notifySuccess, orgApi, request, StaffPicker, StatTile, useApi,
  useChoices, useConfirm, usePortal,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { numberOf, percent, textOf, type CaseResult, type ManualRun, type Tally } from './api.ts';
import { BugChip, Chip, Plain, Rows, SelectField, Severity, useAct, useLink, useUrl } from './common.tsx';
import { Execute } from './Execute.tsx';
import { NewRunDialog } from './NewRun.tsx';

const STATUSES = [
  { value: 'untested', label: 'Not run yet' }, { value: 'in-progress', label: 'In progress' }, { value: 'failed', label: 'Failed' }, { value: 'blocked', label: 'Blocked' },
  { value: 'passed', label: 'Passed' }, { value: 'skipped', label: 'Skipped' },
];

function AssignDialog({ id, results, onDone, onClose }: Readonly<{ id: string; results: readonly string[]; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [assignee, setAssignee] = useState('');
  const [error, setError] = useState<string>();
  return (
    <FormDialog
      title="Assign cases" submitLabel="Assign" onClose={onClose} onFieldErrors={(fields) => setError(fields.assignee)}
      description={results.length > 0 ? `${results.length} chosen.` : 'Every case nobody has run yet.'}
      onSubmit={async () => {
        await request(`${orgApi(org.slug)}/manual-runs/${id}/assign`, { method: 'POST', body: { results, assignee } });
        notifySuccess('Cases assigned.');
        onDone();
      }}
    >
      <StaffPicker label="Who runs them" value={assignee || null} onChange={(m) => setAssignee(m?.email ?? '')} error={Boolean(error)} helperText={error ?? 'Leave it empty to assign nobody.'} />
    </FormDialog>
  );
}

function EditDialog({ data, onDone, onClose }: Readonly<{ data: ManualRun; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const environments = useChoices('manual-runs', 'environment');
  const { run } = data;
  const [form, setForm] = useState({
    name: textOf(run, 'name'), environment: textOf(run, 'environment'), build: textOf(run, 'build'), dueDate: textOf(run, 'dueDate'), notes: textOf(run, 'notes'),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const text = (key: keyof typeof form, label: string, more: object = {}) => (
    <TextField size="small" label={label} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]} {...more} />
  );
  return (
    <FormDialog
      title="Edit run" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        await request(`${orgApi(org.slug)}/manual-runs/${run.id}`, { method: 'PUT', body: { ...form, version: run.version } });
        notifySuccess('Run saved.');
        onDone();
      }}
    >
      {text('name', 'Name')}
      <SelectField label="Environment" all="Not said" options={environments.offered(form.environment)} value={form.environment} onChange={(environment) => setForm({ ...form, environment })} error={errors.environment} />
      {text('build', 'Version tested (optional)')}
      {text('dueDate', 'Due (optional)', { type: 'date', slotProps: { inputLabel: { shrink: true } } })}
      {text('notes', 'Notes (optional)', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}

function List({ data, open, onOpen, reload }: Readonly<{ data: ManualRun; open: boolean; onOpen: (id: string) => void; reload: () => void }>) {
  const { session } = usePortal();
  const priorities = useChoices('cases', 'priority');
  const [status, setStatus] = useState('');
  const [who, setWho] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [assigning, setAssigning] = useState(false);
  const mine = session.user.email.toLowerCase();
  const shown = data.results.filter((r) => (!status || textOf(r, 'status') === status) && (!who || textOf(r, 'assignee').toLowerCase() === (who === 'me' ? mine : '')));
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <SelectField label="Result" width={160} all="All results" options={STATUSES} value={status} onChange={setStatus} />
        <SelectField label="Assigned to" width={160} all="Anyone" options={[{ value: 'me', label: 'Me' }, { value: 'nobody', label: 'Nobody' }]} value={who} onChange={setWho} />
        {open && <Button color="inherit" variant="outlined" onClick={() => setAssigning(true)}>{chosen.length > 0 ? `Assign ${chosen.length} chosen` : 'Assign cases'}</Button>}
      </Stack>
      {shown.length === 0 ? <Empty>No cases here.</Empty> : (
        <Rows label="Cases" heads={['', 'Case', 'Suite', 'Priority', 'Assignee', 'Result']}>
          {shown.map((r) => {
            const title = textOf(r, 'title');
            return (
              <TableRow key={r.id}>
                <TableCell padding="checkbox">
                  {open && <Checkbox size="small" checked={chosen.includes(r.id)} slotProps={{ input: { 'aria-label': `Choose ${title}` } }} onChange={(e) => setChosen(e.target.checked ? [...chosen, r.id] : chosen.filter((id) => id !== r.id))} />}
                </TableCell>
                <TableCell>
                  <Link component="button" onClick={() => onOpen(r.id)} sx={{ textAlign: 'left' }}>{title}</Link>
                  {r.bug && <div><BugChip bug={r.bug} /></div>}
                </TableCell>
                <TableCell>{textOf(r, 'suite')}</TableCell>
                <TableCell><Severity value={textOf(r, 'priority')} label={priorities.label(textOf(r, 'priority'))} /></TableCell>
                <TableCell>{textOf(r, 'assignee')}</TableCell>
                <TableCell><Chip value={textOf(r, 'status')} /></TableCell>
              </TableRow>
            );
          })}
        </Rows>
      )}
      {assigning && (
        <AssignDialog id={data.run.id} results={chosen} onClose={() => setAssigning(false)} onDone={() => { setAssigning(false); setChosen([]); reload(); }} />
      )}
    </Stack>
  );
}

function Report({ report }: Readonly<{ report: ManualRun['report'] }>) {
  const priorities = useChoices('cases', 'priority');
  const table = (title: string, rows: readonly Tally[], name = (value: string) => value) => (
    <Card title={title}>
      <Rows label={title} heads={['Name', 'Cases', 'Passed', 'Failed', 'Blocked', 'Skipped', 'Left', 'Pass rate']}>
        {rows.map((r) => (
          <TableRow key={r.name}>
            <TableCell>{name(r.name)}</TableCell>
            {[r.total, r.passed, r.failed, r.blocked, r.skipped, r.left].map((n, i) => <TableCell key={i}>{n}</TableCell>)}
            <TableCell>{percent(r.passRate)}</TableCell>
          </TableRow>
        ))}
      </Rows>
    </Card>
  );
  return (
    <Stack spacing={1.5}>
      {table('By suite', report.bySuite)}
      {table('By priority', report.byPriority, (value) => priorities.label(value))}
      {table('By who ran it', report.byPerson)}
    </Stack>
  );
}

/** The next case nobody has finished, after this one and then from the top. */
export function nextOpen(results: readonly CaseResult[], after: string): string | undefined {
  const at = results.findIndex((r) => r.id === after);
  return [...results.slice(at + 1), ...results.slice(0, Math.max(at, 0))].find((r) => ['untested', 'in-progress'].includes(textOf(r, 'status')))?.id;
}

export function ManualRunDetail({ id }: Readonly<{ id: string }>) {
  const { org } = usePortal();
  const url = useUrl();
  const link = useLink();
  const confirm = useConfirm();
  const environments = useChoices('manual-runs', 'environment');
  const { busy, act } = useAct();
  const [editing, setEditing] = useState(false);
  const [again, setAgain] = useState(false);
  const base = `${orgApi(org.slug)}/manual-runs/${id}`;
  const { data, error, reload } = useApi<ManualRun>(base);

  if (!data) return <DetailPage backTo={link('manual-runs')} backLabel="All manual runs" hero={null} loading={!error} error={error} onRetry={reload} />;
  const { run, results } = data;
  const t = (key: string) => textOf(run, key);
  const n = (key: string) => numberOf(run, key) ?? 0;
  const open = t('status') === 'open';
  const current = results.find((r) => r.id === url.get('result'));
  const next = current && nextOpen(results, current.id);

  const step = async (path: 'finish' | 'reopen', done: string) => {
    const left = n('left');
    if (path === 'finish' && left > 0 && !await confirm({ title: 'Finish this run?', message: `${left === 1 ? '1 case has' : `${left} cases have`} no result yet and will show as "Not run yet" in the report.`, confirmLabel: 'Finish run' })) return;
    await act(() => request(`${base}/${path}`, { method: 'POST' }), done);
    reload();
  };
  const remove = async () => {
    if (!await confirm({ title: 'Delete this run?', message: 'The run and its results go. Bugs raised from it stay.', confirmLabel: 'Delete run', destructive: true })) return;
    await act(async () => {
      await request(base, { method: 'DELETE' });
      url.set({ run: '', result: '' });
    }, 'Run deleted.');
  };

  return (
    <>
      <DetailPage
        backTo={link('manual-runs')} backLabel="All manual runs"
        hero={
          <DetailHero
            title={t('name')} subtitle={[run.refs?.project?.title, run.refs?.plan?.title].filter(Boolean).join(' · ')} chips={<Chip value={t('status')} />}
            actions={
              <>
                {open && <Button color="inherit" variant="outlined" onClick={() => setEditing(true)}>Edit</Button>}
                {n('failed') + n('blocked') > 0 && <Button color="inherit" variant="outlined" onClick={() => setAgain(true)}>Run the failed again</Button>}
                {data.owns && open && <Button variant="contained" disabled={busy} onClick={() => void step('finish', 'Run finished.')}>Finish</Button>}
                {data.owns && !open && <Button color="inherit" variant="outlined" disabled={busy} onClick={() => void step('reopen', 'Run opened again.')}>Open again</Button>}
                {data.owns && <Button color="error" variant="outlined" disabled={busy} onClick={() => void remove()}>Delete</Button>}
              </>
            }
            stats={
              <>
                <StatTile label="Pass rate" value={percent(data.report.passRate)} />
                <StatTile label="Passed" value={n('passed')} />
                <StatTile label="Failed" value={n('failed')} />
                <StatTile label="Blocked" value={n('blocked')} />
                <StatTile label="Skipped" value={n('skipped')} />
                <StatTile label="Left" value={n('left')} />
              </>
            }
          />
        }
        tabs={[
          { value: 'cases', label: 'Cases', count: results.length, content: <List data={data} open={open} onOpen={(result) => url.set({ result })} reload={reload} /> },
          { value: 'report', label: 'Report', content: <Report report={data.report} /> },
        ]}
        side={
          <Card title="About this run">
            <KeyValues columns={1} items={[
              ['Environment', environments.label(t('environment'))], ['Version tested', t('build')], ['Due', t('dueDate') && formatDate(t('dueDate'))],
              ['Started', `${formatDateTime(run.createdAt)} by ${run.createdBy}`],
              ['Finished', t('finishedAt') && `${formatDateTime(t('finishedAt'))} by ${t('finishedBy') || 'an AI client'}`],
              ['Notes', t('notes') && <Plain>{t('notes')}</Plain>],
            ]} />
          </Card>
        }
      />
      {current && (
        <DetailDrawer open width="md" title={textOf(current, 'title')} subtitle={textOf(current, 'suite')} onClose={() => url.set({ result: '' })}>
          <Execute key={`${current.id}:${current.version}`} result={current} locked={!open} onSaved={reload} onNext={next ? () => url.set({ result: next }) : undefined} />
        </DetailDrawer>
      )}
      {editing && <EditDialog data={data} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />}
      {again && <NewRunDialog again={run} onClose={() => setAgain(false)} onStarted={(started) => { setAgain(false); url.set({ run: started, result: '' }); }} />}
    </>
  );
}
