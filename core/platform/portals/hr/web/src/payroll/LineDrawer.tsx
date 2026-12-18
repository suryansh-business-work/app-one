/** One salary of a run: days paid, the breakdown, one-off adjustments, holds and the payslip preview. */
import { FormDialog, check, errorMessage, formatDateTime, formatMoney } from '@dashapp/platform-ui';
import Close from '@mui/icons-material/Close';
import Delete from '@mui/icons-material/DeleteOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrDelete, hrPost, num, parseJson, text, type Adjustment, type BreakdownLine, type Rec } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { Amounts, IssueChips } from './parts.tsx';
import { Payslip } from './Payslip.tsx';
import { PAYROLL_LIMITS, adjustmentSchema, holdSchema, type AdjustmentValues } from './schemas.ts';

type Props = Readonly<{ org: string; run: Rec; line: Rec; onClose: () => void; onChanged: () => void }>;

export function LineDrawer({ org, run, line, onClose, onChanged }: Props) {
  const editable = run.values.status === 'draft';
  const [dialog, setDialog] = useState<'adjust' | 'hold' | 'payslip' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const breakdown = parseJson<BreakdownLine[]>(line.values.breakdown, []);
  const adjustments = parseJson<Adjustment[]>(line.values.adjustments, []);
  const path = `payroll/lines/${encodeURIComponent(line.id)}`;
  const run$ = async (action: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setProblem(errorMessage(err));
    }
  };
  const variable = (b: BreakdownLine) => (b.targetLinked && typeof b.percent === 'number' ? `${b.percent}% of target` : undefined);

  return (
    <Drawer anchor="right" open onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 460 }, p: 2 } } }}>
      <Stack spacing={1.5} role="dialog" aria-label={`Salary of ${text(line, 'employeeName')}`}>
        <Stack direction="row" sx={{ alignItems: 'center' }}>
          <Typography variant="h2" sx={{ flexGrow: 1 }}>{text(line, 'employeeName')}</Typography>
          <IconButton aria-label="Close" onClick={onClose}><Close /></IconButton>
        </Stack>
        <IssueChips line={line} />
        {line.values.held === true && <Alert severity="warning">On hold: {text(line, 'holdReason')}</Alert>}
        {line.values.payStatus === 'failed' && <Alert severity="error">Finance could not pay it: {text(line, 'payNote') || 'no reason given.'}</Alert>}
        {text(line, 'paidAt') && <Typography variant="body2">Paid {[formatDateTime(text(line, 'paidAt')), text(line, 'payReference')].filter(Boolean).join(' · ')}</Typography>}
        <Typography variant="body2" color="text.secondary">
          {num(line, 'payableDays') ?? 0} of {num(line, 'daysInMonth') ?? 0} days paid, {num(line, 'lopDays') ?? 0} unpaid
        </Typography>
        <Divider />
        <Amounts title="Earnings" items={breakdown.filter((b) => b.kind === 'earning').map((b) => ({ label: b.label, amount: b.amount, note: variable(b) }))} />
        <Amounts title="Deductions" items={breakdown.filter((b) => b.kind === 'deduction')} />
        <Amounts title="Employer contributions" items={breakdown.filter((b) => b.kind === 'employer')} total={['Total employer cost', num(line, 'employer') ?? 0]} />
        <Divider />
        <Box>
          <Typography variant="subtitle2">Adjustments</Typography>
          {adjustments.length === 0 ? <Typography variant="body2" color="text.secondary">No one-off adjustments.</Typography> : adjustments.map((a, index) => (
            <Stack key={index} direction="row" sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ flexGrow: 1 }}>
                {a.label}: {a.kind === 'earning' ? '+' : '-'}{formatMoney(a.amount)}{a.note ? ` · ${a.note}` : ''}
              </Typography>
              {editable && <IconButton size="small" aria-label={`Remove the adjustment ${a.label}`} onClick={() => void run$(() => hrDelete(org, `${path}/adjustments/${index}`))}><Delete fontSize="small" /></IconButton>}
            </Stack>
          ))}
        </Box>
        <Divider />
        <Amounts title="Totals" items={[{ label: 'Gross pay', amount: num(line, 'gross') ?? 0 }, { label: 'Total deductions', amount: num(line, 'deductions') ?? 0 }]} total={['Net pay', num(line, 'net') ?? 0]} />
        {problem && <Alert severity="error">{problem}</Alert>}
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          {editable && <Button variant="outlined" color="inherit" onClick={() => setDialog('adjust')}>Add adjustment</Button>}
          {editable && (line.values.held === true
            ? <Button variant="outlined" color="inherit" onClick={() => void run$(() => hrPost(org, `${path}/unhold`))}>Release hold</Button>
            : <Button variant="outlined" color="warning" onClick={() => setDialog('hold')}>Hold salary</Button>)}
          <Button variant="outlined" color="inherit" onClick={() => setDialog('payslip')}>Preview payslip</Button>
        </Stack>
      </Stack>
      {dialog === 'adjust' && <AdjustmentDialog org={org} line={line} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged(); }} />}
      {dialog === 'hold' && <HoldDialog org={org} line={line} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onChanged(); }} />}
      {dialog === 'payslip' && <Payslip line={line} onClose={() => setDialog(null)} />}
    </Drawer>
  );
}

export function AdjustmentDialog({ org, line, onClose, onDone }: Readonly<{ org: string; line: Rec; onClose: () => void; onDone: () => void }>) {
  const [values, setValues] = useState<AdjustmentValues>({ label: '', kind: 'earning', amount: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof AdjustmentValues) => (v: string) => setValues((c) => ({ ...c, [key]: v }));
  const save = async () => {
    const r = check(adjustmentSchema, values);
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `payroll/lines/${encodeURIComponent(line.id)}/adjustments`, r.value);
    onDone();
  };
  return (
    <FormDialog title="Add adjustment" submitLabel="Add" onClose={onClose} onFieldErrors={setErrors} onSubmit={save}>
      <Field label="Label" value={values.label} onChange={set('label')} error={errors.label} help="What the payslip calls it, for example Festival bonus." maxLength={PAYROLL_LIMITS.labelMax} />
      <Row>
        <Choice label="Type" value={values.kind} onChange={set('kind')} options={[['earning', 'Earning'], ['deduction', 'Deduction']]} />
        <Field label="Amount (INR)" type="number" value={values.amount} onChange={set('amount')} error={errors.amount} />
      </Row>
      <Field label="Note (optional)" value={values.note} onChange={set('note')} error={errors.note} multiline maxLength={PAYROLL_LIMITS.noteMax} />
    </FormDialog>
  );
}

export function HoldDialog({ org, line, onClose, onDone }: Readonly<{ org: string; line: Rec; onClose: () => void; onDone: () => void }>) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const r = check(holdSchema, { reason });
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `payroll/lines/${encodeURIComponent(line.id)}/hold`, r.value);
    onDone();
  };
  return (
    <FormDialog title={`Hold the salary of ${text(line, 'employeeName')}`} description="A held salary is left out of the payout and its payslip is not published." submitLabel="Hold salary"
      onClose={onClose} onFieldErrors={setErrors} onSubmit={save}>
      <Field label="Reason" value={reason} onChange={setReason} error={errors.reason} multiline />
    </FormDialog>
  );
}
