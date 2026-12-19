/** Prepares a month: who can be paid and what it comes to, with people to leave out, before the run is made. */
import { ApiError, dates, errorMessage, FormDialog, formatMoney, FormText, KeyValues, Loading, ScrollBox, StatusChip, useApi, useSchemaForm, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Checkbox from '@mui/material/Checkbox';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { hrApi, hrPost, type RunAnswer } from '../api.ts';
import { ISSUE } from '../labels.ts';
import { prepareSchema } from './schemas.ts';

type Planned = { id: string; name: string; employeeCode: string | null; department: string | null; status: string; gross: number | null; net: number | null; issues: string[] };
export type Plan = { month: string; people: Planned[]; currency: string };

const STATUS: Record<string, [string, Tone]> = {
  ready: ['Ready', 'good'], 'already-run': ['In another run', 'neutral'], 'not-in-payroll': ['Not paid in payroll', 'neutral'], 'no-salary': ['No salary set', 'warn'],
};

/** In cents, so that adding many amounts stays exact. */
const sum = (people: Planned[], key: 'gross' | 'net') => people.reduce((all, p) => all + Math.round(Number(p[key]) * 100), 0) / 100;

type PlanProps = Readonly<{ plan: Plan; left: string[]; onChange: (left: string[]) => void }>;

function PlanTable({ plan, left, onChange }: PlanProps) {
  const ready = plan.people.filter((p) => p.status === 'ready');
  const paid = ready.filter((p) => !left.includes(p.id));
  const total = (key: 'gross' | 'net') => formatMoney(sum(paid, key), plan.currency);
  const tick = (id: string) => onChange(left.includes(id) ? left.filter((x) => x !== id) : [...left, id]);
  if (plan.people.length === 0) return <Alert severity="info">Nobody works in this month.</Alert>;
  return (
    <Stack spacing={1.5}>
      <KeyValues columns={4} items={[['Paid in this run', `${paid.length} of ${ready.length}`], ['Gross', total('gross')], ['Net', total('net')]]} />
      <ScrollBox label="Who is paid" sx={{ maxHeight: 380 }}>
        <Table size="small" stickyHeader aria-label="Who is paid">
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox">
                <Checkbox disabled={ready.length === 0} checked={ready.length > 0 && paid.length === ready.length} indeterminate={paid.length > 0 && paid.length < ready.length}
                  onChange={() => onChange(paid.length === ready.length ? ready.map((p) => p.id) : [])} slotProps={{ input: { 'aria-label': 'Pay everyone who is ready' } }} />
              </TableCell>
              {['Employee', 'Status', 'Gross', 'Net'].map((h) => <TableCell key={h}>{h}</TableCell>)}
            </TableRow>
          </TableHead>
          <TableBody>
            {plan.people.map((p) => {
              const [label, tone] = STATUS[p.status]!;
              const can = p.status === 'ready';
              return (
                <TableRow key={p.id}>
                  <TableCell padding="checkbox"><Checkbox disabled={!can} checked={can && !left.includes(p.id)} onChange={() => tick(p.id)} slotProps={{ input: { 'aria-label': `Pay ${p.name}` } }} /></TableCell>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{p.name}</Typography>
                    <Typography variant="caption" color="text.secondary">{[p.employeeCode, p.department].filter(Boolean).join(' · ')}</Typography>
                  </TableCell>
                  <TableCell>
                    <StatusChip label={label} tone={tone} />
                    {p.issues.map((i) => <Typography key={i} variant="caption" component="div">{ISSUE[i]}</Typography>)}
                  </TableCell>
                  <TableCell>{formatMoney(p.gross, plan.currency)}</TableCell>
                  <TableCell>{formatMoney(p.net, plan.currency)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </ScrollBox>
    </Stack>
  );
}

export function PrepareDialog({ org, month: initial, onClose, onDone }: Readonly<{ org: string; month: string; onClose: () => void; onDone: (id: string) => void }>) {
  const form = useSchemaForm(prepareSchema, {
    defaultValues: { month: initial, leaveOut: [] as string[] },
    onSubmit: async ({ month, leaveOut }) => {
      const employees = plan.data!.people.filter((p) => p.status === 'ready' && !leaveOut.includes(p.id)).map((p) => p.id);
      const answer = await hrPost<RunAnswer>(org, 'payroll/runs', leaveOut.length ? { month, employees } : { month });
      onDone(answer.run.id);
    },
  });
  const { month, leaveOut } = form.watch();
  const known = dates.parseMonth(month) !== null;
  const plan = useApi<Plan>(known ? hrApi(org, `payroll/plan?month=${month}`) : null);
  const ready = plan.data?.month === month && !plan.error ? plan.data : null;
  const nobody = !ready || ready.people.every((p) => p.status !== 'ready' || leaveOut.includes(p.id));
  return (
    <FormDialog title="Prepare payroll" submitLabel="Prepare" busyLabel="Preparing…" maxWidth="md" form={form} disabled={nobody} onClose={onClose}
      description="Salaries are worked out from the pay in force, unpaid leave and reviewed targets. Someone you leave out can be paid in another run of the month.">
      <FormText name="month" type="month" label="Month" required slotProps={{ inputLabel: { shrink: true } }} onChange={() => form.setValue('leaveOut', [])} />
      {plan.error && <Alert severity="warning">{(plan.error instanceof ApiError && plan.error.fields.month) || errorMessage(plan.error)}</Alert>}
      {known && !ready && !plan.error && <Loading />}
      {ready && <PlanTable plan={ready} left={leaveOut} onChange={(left) => form.setValue('leaveOut', left, { shouldDirty: true })} />}
    </FormDialog>
  );
}
