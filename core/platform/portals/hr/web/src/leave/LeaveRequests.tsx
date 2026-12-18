/** Leave requests: search, the waiting ones first, approve with an optional note, decline or cancel with the reason; `?status=` filters. */
import { FormDialog, SectionHeader, StatusChip, check, formatDate, listQuery, moduleApi, ScrollBox, useApi, useChoices, useDebounced, withQuery, type RecordPage } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrPost, num, text, type Rec } from '../api.ts';
import { Choice, Field, Loaded, NoAccess, PAGE_SIZE, Pager, useHr, useParam } from '../common.tsx';
import { HALF_DAY, LEAVE_STATUS, LEAVE_TONE, MANAGER_ANSWER, label, options } from '../labels.ts';
import { cancelSchema, decisionSchema } from './schemas.ts';
import { useLeaveTypes } from './types.ts';

/** Waiting requests first, then the newest. */
export const pendingFirst = (items: Rec[]): Rec[] =>
  [...items].sort((a, b) => Number(b.values.status === 'pending') - Number(a.values.status === 'pending') || text(b, 'startDate').localeCompare(text(a, 'startDate')));

const nameOf = (rec: Rec) => text(rec, 'employeeName') || text(rec, 'employee');
/** "Ravi Kumar approved it: Fine by me", what the manager answered on the Employee portal; '' before that. */
const managerSaid = (rec: Rec) => {
  const answer = text(rec, 'managerDecision');
  const note = text(rec, 'managerNote');
  return answer && `${text(rec, 'managerBy') || 'The manager'} ${answer} it${note ? `: ${note}` : ''}`;
};
const dayCount = (n: number | null) => (n === null ? '' : `${n} ${n === 1 ? 'day' : 'days'}`);

export function LeaveRequests({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const kinds = useChoices('leave', 'leaveType');
  const { unpaid } = useLeaveTypes(org, canAct);
  const [param, setStatus] = useParam('status');
  const status = param ?? '';
  const [answer, setAnswer] = useState('');
  const [q, setQ] = useState('');
  const search = useDebounced(q, 250);
  const [pageNo, setPageNo] = useState(1);
  const state = useApi<RecordPage>(canAct
    ? withQuery(moduleApi(org, 'leave'), listQuery({ q: search, filters: { status, managerDecision: answer }, sort: { field: 'startDate', dir: 'desc' }, page: pageNo, pageSize: PAGE_SIZE }))
    : null);
  const [deciding, setDeciding] = useState<{ rec: Rec; approve: boolean } | null>(null);
  const [cancelling, setCancelling] = useState<Rec | null>(null);
  const done = () => { setDeciding(null); setCancelling(null); state.reload(); };
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Leave employees asked for in the Employee portal. Decide the waiting ones, or cancel leave that is not taken; the employee sees the decision." />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField size="small" label="Search by employee, reason or who decided" value={q} onChange={(e) => { setQ(e.target.value); setPageNo(1); }} sx={{ flexGrow: 1 }} />
        <Choice label="Status" value={status} onChange={(v) => { setStatus(v || null); setPageNo(1); }} options={options(LEAVE_STATUS)} allowEmpty="All" />
        <Choice label="Manager’s answer" value={answer} onChange={(v) => { setAnswer(v); setPageNo(1); }} options={options(MANAGER_ANSWER)} allowEmpty="Any" />
      </Stack>
      <Loaded state={state}>
        {(page) => page.items.length === 0 ? <Typography color="text.secondary">{search || status || answer ? 'No request matches.' : 'No leave has been asked for yet.'}</Typography> : (
          <Paper variant="outlined">
            <ScrollBox label="Leave requests">
              <Table size="small" aria-label="Leave requests">
                <TableHead><TableRow>{['Employee', 'Leave type', 'Dates', 'Days', 'Reason', 'Status', ''].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
                <TableBody>
                  {pendingFirst(page.items).map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{nameOf(r)}</TableCell>
                      <TableCell>
                        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
                          <span>{kinds.label(r.values.leaveType)}</span>
                          {unpaid.has(text(r, 'leaveType')) && <StatusChip label="Unpaid" tone="neutral" />}
                        </Stack>
                      </TableCell>
                      <TableCell>
                        {text(r, 'halfDay')
                          ? `${formatDate(text(r, 'startDate'))}, ${label(HALF_DAY, r.values.halfDay)}`
                          : `${formatDate(text(r, 'startDate'))} to ${formatDate(text(r, 'endDate'))}`}
                      </TableCell>
                      <TableCell>{dayCount(num(r, 'days'))}</TableCell>
                      <TableCell>{text(r, 'reason')}</TableCell>
                      <TableCell>
                        <StatusChip label={label(LEAVE_STATUS, r.values.status)} tone={LEAVE_TONE[text(r, 'status')]} />
                        {managerSaid(r) && <Typography variant="caption" color="text.secondary" component="div">{managerSaid(r)}</Typography>}
                      </TableCell>
                      <TableCell>
                        {(r.values.status === 'pending' || r.values.status === 'approved') && (
                          <Stack direction="row" spacing={0.5} aria-label={`Actions for the request from ${nameOf(r)}`}>
                            {r.values.status === 'pending' && <>
                              <Button size="small" color="inherit" onClick={() => setDeciding({ rec: r, approve: true })}>Approve</Button>
                              <Button size="small" color="error" onClick={() => setDeciding({ rec: r, approve: false })}>Decline</Button>
                            </>}
                            <Button size="small" color="inherit" onClick={() => setCancelling(r)}>Cancel leave</Button>
                          </Stack>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
            <Pager total={page.total} page={pageNo} onPage={setPageNo} />
          </Paper>
        )}
      </Loaded>
      {deciding && <DecisionDialog org={org} rec={deciding.rec} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={done} />}
      {cancelling && <CancelLeaveDialog org={org} rec={cancelling} onClose={() => setCancelling(null)} onDone={done} />}
    </Stack>
  );
}

export function DecisionDialog({ org, rec, approve, onClose, onDone }: Readonly<{ org: string; rec: Rec; approve: boolean; onClose: () => void; onDone: () => void }>) {
  const [note, setNote] = useState('');
  const kinds = useChoices('leave', 'leaveType');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const name = nameOf(rec);
  const days = num(rec, 'days');
  const save = async () => {
    const r = check(decisionSchema, { approve, note });
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `leave/${encodeURIComponent(rec.id)}/decision`, r.value);
    onDone();
  };
  return (
    <FormDialog
      title={approve ? `Approve ${dayCount(days)} of ${kinds.label(rec.values.leaveType)} for ${name}` : `Decline leave for ${name}`}
      description={approve ? 'The employee is told it is approved.' : 'The employee is told it is declined, with your reason.'}
      submitLabel={approve ? 'Approve' : 'Decline'} danger={!approve} onClose={onClose} onFieldErrors={setErrors} onSubmit={save}
    >
      {managerSaid(rec) && <Typography variant="body2">{managerSaid(rec)}</Typography>}
      <Field label={approve ? 'Note for the employee (optional)' : 'Why it is declined'} value={note} onChange={setNote} error={errors.note} multiline />
    </FormDialog>
  );
}

export function CancelLeaveDialog({ org, rec, onClose, onDone }: Readonly<{ org: string; rec: Rec; onClose: () => void; onDone: () => void }>) {
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const r = check(cancelSchema, { note });
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `leave/${encodeURIComponent(rec.id)}/cancel`, r.value);
    onDone();
  };
  return (
    <FormDialog title={`Cancel leave for ${nameOf(rec)}`} submitLabel="Cancel leave" danger onClose={onClose} onFieldErrors={setErrors} onSubmit={save}
      description={rec.values.status === 'approved' ? 'The days go back to their balance, and the employee sees your reason.' : 'The request is closed without a decision, and the employee sees your reason.'}>
      <Field label="Why it is cancelled" value={note} onChange={setNote} error={errors.note} multiline />
    </FormDialog>
  );
}
