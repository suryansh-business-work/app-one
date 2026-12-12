/** One payroll run: its summary and steps, the salaries with their issues, and the actions its status allows. */
import { Card, FormDialog, KeyValues, StatusChip, check, dates, errorMessage, formatDate, formatDateTime, formatMoney, useApi } from '@dashapp/platform-ui';
import ArrowBack from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrApi, hrDelete, hrPost, num, parseJson, text, type Rec, type RunAnswer, type RunEvent } from '../api.ts';
import { Field, Loaded } from '../common.tsx';
import { RUN_EVENT, RUN_STATUS, RUN_TONE, label } from '../labels.ts';
import { LineDrawer } from './LineDrawer.tsx';
import { IssueChips, blockingLines } from './parts.tsx';
import { returnSchema } from './schemas.ts';

type Props = Readonly<{ org: string; id: string; onBack: () => void }>;

export function RunPage({ org, id, onBack }: Props) {
  const state = useApi<RunAnswer>(hrApi(org, `payroll/runs/${encodeURIComponent(id)}`));
  return (
    <Stack spacing={2}>
      <Box><Button color="inherit" startIcon={<ArrowBack />} onClick={onBack}>All payroll runs</Button></Box>
      <Loaded state={state}>{(data) => <RunBody org={org} data={data} reload={state.reload} onDeleted={onBack} />}</Loaded>
    </Stack>
  );
}

function RunBody({ org, data, reload, onDeleted }: Readonly<{ org: string; data: RunAnswer; reload: () => void; onDeleted: () => void }>) {
  const { run, lines } = data;
  const status = text(run, 'status');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const blocking = blockingLines(lines);
  const history = parseJson<RunEvent[]>(run.values.history, []);
  const base = `payroll/runs/${encodeURIComponent(run.id)}`;

  const act = async (action: () => Promise<unknown>, after: () => void = reload) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      after();
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = () => {
    if (!window.confirm(`The draft payroll for ${dates.formatMonth(text(run, 'month'))}, its adjustments and holds will be removed. You can prepare the month again.`)) return;
    void act(() => hrDelete(org, base), onDeleted);
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h1" sx={{ flexGrow: 1 }}>Payroll for {dates.formatMonth(text(run, 'month'))}</Typography>
        <StatusChip label={label(RUN_STATUS, status)} tone={RUN_TONE[status]} />
      </Stack>
      {status === 'approved' && <Alert severity="info">Approved. Release it to pay the salaries and publish the payslips, or send it back to draft to change anything.</Alert>}
      {status === 'released' && <Alert severity="success">Released: the payslips are on the Employee portal. This run is read-only.</Alert>}
      {status === 'draft' && blocking.length > 0 && (
        <Alert severity="warning">{blocking.length} {blocking.length === 1 ? 'salary has' : 'salaries have'} an issue that blocks payment. Fix or hold {blocking.length === 1 ? 'it' : 'them'} before approving.</Alert>
      )}
      {problem && <Alert severity="error">{problem}</Alert>}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        {status === 'draft' && <>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void act(() => hrPost(org, `${base}/recompute`))}>Recompute</Button>
          <Button variant="contained" color="inherit" disabled={busy || blocking.length > 0} onClick={() => void act(() => hrPost(org, `${base}/approve`))}>Approve</Button>
          <Button variant="outlined" color="error" disabled={busy} onClick={remove}>Delete</Button>
        </>}
        {status === 'approved' && <>
          <Button variant="contained" color="inherit" disabled={busy} onClick={() => void act(() => hrPost(org, `${base}/release`))}>Release</Button>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={() => setReturning(true)}>Send back to draft</Button>
        </>}
      </Stack>
      <Card title="Summary">
        <KeyValues columns={3} items={[
          ['Employees', num(run, 'employees') ?? lines.length], ['On hold', num(run, 'held') ?? 0], ['Gross', formatMoney(num(run, 'gross'))],
          ['Deductions', formatMoney(num(run, 'deductions'))], ['Net pay', formatMoney(num(run, 'net'))], ['Employer cost', formatMoney(num(run, 'employer'))],
          ['Pay date', text(run, 'payOn') && formatDate(text(run, 'payOn'))], ['Approved by', text(run, 'approvedBy')],
          ['Returned with', text(run, 'returnNote')],
        ]} />
      </Card>
      <Card title="Salaries">
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Open a salary to see its breakdown, adjust it, hold it or preview its payslip.</Typography>
        {lines.length === 0 ? <Typography color="text.secondary">Nobody is in this run.</Typography> : (
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow>{['Employee', 'Paid days', 'Unpaid days', 'Gross', 'Deductions', 'Net pay', 'Issues'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {lines.map((l) => (
                  <TableRow key={l.id} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(l.id)}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{text(l, 'employeeName')}</Typography>
                      <Typography variant="caption" color="text.secondary">{text(l, 'employeeCode')}</Typography>
                    </TableCell>
                    <TableCell>{num(l, 'payableDays') ?? ''}</TableCell>
                    <TableCell>{num(l, 'lopDays') ?? ''}</TableCell>
                    <TableCell>{formatMoney(num(l, 'gross'))}</TableCell>
                    <TableCell>{formatMoney(num(l, 'deductions'))}</TableCell>
                    <TableCell>{formatMoney(num(l, 'net'))}</TableCell>
                    <TableCell><IssueChips line={l} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        )}
      </Card>
      <Card title="History">
        {history.length === 0 ? <Typography variant="body2" color="text.secondary">Nothing has happened to this run yet.</Typography> : (
          <Stack spacing={0.5}>
            {[...history].reverse().map((h, i) => (
              <Typography key={i} variant="body2">
                <strong>{label(RUN_EVENT, h.action)}</strong> · {h.by}, {formatDateTime(h.at)}{h.note ? ` — ${h.note}` : ''}
              </Typography>
            ))}
          </Stack>
        )}
      </Card>
      {returning && <ReturnDialog org={org} run={run} onClose={() => setReturning(false)} onDone={() => { setReturning(false); reload(); }} />}
      {open && lines.some((l) => l.id === open) && (
        <LineDrawer org={org} run={run} line={lines.find((l) => l.id === open)!} onClose={() => setOpen(null)} onChanged={reload} />
      )}
    </Stack>
  );
}

export function ReturnDialog({ org, run, onClose, onDone }: Readonly<{ org: string; run: Rec; onClose: () => void; onDone: () => void }>) {
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const r = check(returnSchema, { note });
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `payroll/runs/${encodeURIComponent(run.id)}/return`, r.value);
    onDone();
  };
  return (
    <FormDialog title={`Send payroll for ${dates.formatMonth(text(run, 'month'))} back to draft`} description="It cannot be released until it is approved again."
      submitLabel="Send back" onClose={onClose} onFieldErrors={setErrors} onSubmit={save}>
      <Field label="What needs to change" value={note} onChange={setNote} error={errors.note} multiline />
    </FormDialog>
  );
}
