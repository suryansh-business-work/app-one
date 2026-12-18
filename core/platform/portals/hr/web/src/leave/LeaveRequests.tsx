/** Leave requests: the ones waiting first, approve with an optional note, decline with the reason. */
import { FormDialog, SectionHeader, StatusChip, check, formatDate, listQuery, moduleApi, useApi, useChoices, withQuery, type RecordPage } from '@dashapp/platform-ui';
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
import { hrPost, num, text, type Rec } from '../api.ts';
import { Choice, Field, Loaded, NoAccess, useHr } from '../common.tsx';
import { HALF_DAY, LEAVE_STATUS, LEAVE_TONE, label, options } from '../labels.ts';
import { decisionSchema } from './schemas.ts';

/** Waiting requests first, then the newest. */
export const pendingFirst = (items: Rec[]): Rec[] =>
  [...items].sort((a, b) => Number(b.values.status === 'pending') - Number(a.values.status === 'pending') || text(b, 'startDate').localeCompare(text(a, 'startDate')));

const dayCount = (n: number | null) => (n === null ? '' : `${n} ${n === 1 ? 'day' : 'days'}`);

export function LeaveRequests({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const kinds = useChoices('leave', 'leaveType');
  const [status, setStatus] = useState('');
  const state = useApi<RecordPage>(canAct ? withQuery(moduleApi(org, 'leave'), listQuery({ filters: status ? { status } : {}, sort: { field: 'startDate', dir: 'desc' }, pageSize: 100 })) : null);
  const [deciding, setDeciding] = useState<{ rec: Rec; approve: boolean } | null>(null);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Leave employees asked for in the Employee portal. Decide the waiting ones; the employee sees the decision." />
      <Choice label="Status" value={status} onChange={setStatus} options={options(LEAVE_STATUS)} allowEmpty="All" />
      <Loaded state={state}>
        {(page) => page.items.length === 0 ? <Typography color="text.secondary">No leave has been asked for yet.</Typography> : (
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow>{['Employee', 'Leave type', 'Dates', 'Days', 'Reason', 'Status', ''].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {pendingFirst(page.items).map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{text(r, 'employeeName') || text(r, 'employee')}</TableCell>
                    <TableCell>{kinds.label(r.values.leaveType)}</TableCell>
                    <TableCell>
                      {text(r, 'halfDay')
                        ? `${formatDate(text(r, 'startDate'))}, ${label(HALF_DAY, r.values.halfDay)}`
                        : `${formatDate(text(r, 'startDate'))} to ${formatDate(text(r, 'endDate'))}`}
                    </TableCell>
                    <TableCell>{dayCount(num(r, 'days'))}</TableCell>
                    <TableCell>{text(r, 'reason')}</TableCell>
                    <TableCell><StatusChip label={label(LEAVE_STATUS, r.values.status)} tone={LEAVE_TONE[text(r, 'status')]} /></TableCell>
                    <TableCell>
                      {r.values.status === 'pending' && (
                        <Stack direction="row" spacing={0.5} aria-label={`Actions for the request from ${text(r, 'employeeName') || text(r, 'employee')}`}>
                          <Button size="small" color="inherit" onClick={() => setDeciding({ rec: r, approve: true })}>Approve</Button>
                          <Button size="small" color="error" onClick={() => setDeciding({ rec: r, approve: false })}>Decline</Button>
                        </Stack>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        )}
      </Loaded>
      {deciding && <DecisionDialog org={org} rec={deciding.rec} approve={deciding.approve} onClose={() => setDeciding(null)} onDone={() => { setDeciding(null); state.reload(); }} />}
    </Stack>
  );
}

export function DecisionDialog({ org, rec, approve, onClose, onDone }: Readonly<{ org: string; rec: Rec; approve: boolean; onClose: () => void; onDone: () => void }>) {
  const [note, setNote] = useState('');
  const kinds = useChoices('leave', 'leaveType');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const name = text(rec, 'employeeName') || text(rec, 'employee');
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
      <Field label={approve ? 'Note for the employee (optional)' : 'Why it is declined'} value={note} onChange={setNote} error={errors.note} multiline />
    </FormDialog>
  );
}
