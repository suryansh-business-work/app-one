/** One salary payment: where it stands, why, and every step it took. The amount is on the payroll run, for owners and admins. */
import { DetailDrawer, formatDateTime, formatMoney, KeyValues, PanelSection } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import type { ReactNode } from 'react';
import { jsonList, num, str, type Salary } from './api.ts';
import type { Step } from './billing.ts';
import { Status } from './common.tsx';
import { Trail } from './Trail.tsx';

const DONE: Record<string, string> = { processing: 'Sent to the bank', paid: 'Paid', failed: 'Failed', hold: 'Held', release: 'To be paid after all' };
export const salarySteps = (s: Salary): Step[] =>
  jsonList<{ at: string; by: string; action: string; note: string | null }>(s.values.log).map((l) => ({ at: l.at, by: l.by, kind: 'salary', amount: null, what: [DONE[l.action] ?? l.action, l.note].filter(Boolean).join(': ') }));

export function SalaryDrawer({ salary, footer, onClose }: Readonly<{ salary: Salary; footer?: ReactNode; onClose: () => void }>) {
  const v = salary.values;
  return (
    <DetailDrawer open onClose={onClose} title={str(v.employee) || 'Salary'} subtitle={[str(v.employeeCode), str(v.department)].filter(Boolean).join(' · ')} actions={<Status value={v.status} />} footer={footer}>
      {str(v.status) === 'failed' && <Alert severity="error" sx={{ mb: 2 }}>{str(v.error)}</Alert>}
      {str(v.status) === 'held' && <Alert severity="warning" sx={{ mb: 2 }}>{str(v.holdReason)}</Alert>}
      <KeyValues items={[
        ...(salary.pay ? [['Gross', formatMoney(salary.pay.gross)], ['Deductions', formatMoney(salary.pay.deductions)], ['Net pay', formatMoney(salary.pay.net)], ['Employer cost', formatMoney(salary.pay.employer)]] as Array<[string, string]> : []),
        ['Month', str(v.month)], ['Email', str(v.employeeEmail)], ['Bank reference', str(v.reference)], ['Paid', str(v.paidAt) && formatDateTime(str(v.paidAt))], ['Times sent', num(v.attempts) ?? 0],
      ]} />
      <PanelSection title="Steps"><Trail steps={salarySteps(salary)} /></PanelSection>
    </DetailDrawer>
  );
}
