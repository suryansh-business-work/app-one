/** A salary as its payslip: who, which month, days paid, earnings, deductions and net pay. Printable. */
import { DownloadButton, KeyValues, dates, formatDate, formatMoney, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import { hrApi, num, parseJson, text, type Adjustment, type BreakdownLine, type Rec } from '../api.ts';
import { Amounts } from './parts.tsx';

export function Payslip({ line, onClose }: Readonly<{ line: Rec; onClose: () => void }>) {
  const { org } = usePortal();
  const breakdown = parseJson<BreakdownLine[]>(line.values.breakdown, []);
  const adjustments = parseJson<Adjustment[]>(line.values.adjustments, []);
  const earnings = [
    ...breakdown.filter((b) => b.kind === 'earning'),
    ...adjustments.filter((a) => a.kind === 'earning').map((a) => ({ label: a.label, amount: a.amount })),
  ];
  const deductions = [
    ...breakdown.filter((b) => b.kind === 'deduction'),
    ...adjustments.filter((a) => a.kind === 'deduction').map((a) => ({ label: a.label, amount: a.amount })),
  ];
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Payslip · {dates.formatMonth(text(line, 'month'))}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <KeyValues items={[
            ['Organization', org.name], ['Employee', text(line, 'employeeName')], ['Employee code', text(line, 'employeeCode')],
            ['Pay date', text(line, 'payOn') && formatDate(text(line, 'payOn'))],
            ['Days paid', `${num(line, 'payableDays') ?? 0} of ${num(line, 'daysInMonth') ?? 0}`], ['Unpaid days', num(line, 'lopDays') ?? 0],
          ]} />
          <Divider />
          <Amounts title="Earnings" items={earnings} total={['Gross pay', num(line, 'gross') ?? 0]} />
          <Amounts title="Deductions" items={deductions} total={['Total deductions', num(line, 'deductions') ?? 0]} />
          <Divider />
          <Amounts title="Net pay" items={[]} total={['Net pay', num(line, 'net') ?? 0]} />
          {line.values.held === true && <span>This salary is on hold: {text(line, 'holdReason')} ({formatMoney(num(line, 'net'))} not paid yet).</span>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <DownloadButton path={hrApi(org.slug, `payroll/lines/${line.id}/payslip`)} fileName={`payslip-${text(line, 'month')}-${text(line, 'employeeCode') || line.id}.pdf`}>Download PDF</DownloadButton>
        <Button color="inherit" onClick={() => window.print()}>Print</Button>
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
