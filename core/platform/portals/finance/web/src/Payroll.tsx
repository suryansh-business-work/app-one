/**
 * Payroll: runs HR approved arrive here to be released for payment on a date (today up to 60 days ahead), or sent
 * back to HR with what to fix. A run opens with its salaries, which are then marked paid one by one or together.
 */
import { formatDate, formatMoney, SectionHeader, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { num, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { PayrollDialog } from './PayrollDialog.tsx';
import { PayrollRunDrawer } from './PayrollRun.tsx';

const COLUMNS: Column[] = [
  { label: 'Month', value: (r) => str(r.values.month) },
  { label: 'People', value: (r) => num(r.values.employees) ?? '—', align: 'right' },
  { label: 'Held', value: (r) => num(r.values.held) ?? 0, align: 'right' },
  { label: 'Gross', value: (r) => formatMoney(num(r.values.gross)), align: 'right' },
  { label: 'Net pay', value: (r) => formatMoney(num(r.values.net)), align: 'right' },
  { label: 'Employer cost', value: (r) => formatMoney(num(r.values.employer)), align: 'right' },
];

export function Payroll({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [acting, setActing] = useState<{ run: PortalRecord; kind: 'release' | 'return' } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const details = (run: PortalRecord) => <Button size="small" color="inherit" onClick={() => setOpen(run.id)}>Salaries</Button>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payroll runs HR approved, to release for payment or send back." />
      {!manager && <ReadOnlyNote />}
      <Queue
        title="Awaiting release"
        module="payroll"
        status="awaiting-release"
        columns={COLUMNS}
        empty="No payroll run is waiting. Runs appear here when HR approves them."
        tick={tick}
        action={(run) => (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            {details(run)}
            {manager && <Button size="small" onClick={() => setActing({ run, kind: 'return' })}>Send back</Button>}
            {manager && <Button size="small" variant="contained" color="inherit" onClick={() => setActing({ run, kind: 'release' })}>Release</Button>}
          </Stack>
        )}
      />
      <Queue
        title="Released, to pay"
        module="payroll"
        status="released"
        columns={[COLUMNS[0]!, { label: 'Pay on', value: (r) => formatDate(str(r.values.payOn)) }, COLUMNS[1]!, COLUMNS[4]!]}
        empty="No released run is waiting to be paid."
        tick={tick}
        action={details}
      />
      <Queue title="Paid" module="payroll" status="completed" columns={[COLUMNS[0]!, COLUMNS[1]!, COLUMNS[4]!]} empty="No run is paid yet." tick={tick} action={details} />
      <Log module="payroll" title="All payroll runs" />
      {open && !acting && <PayrollRunDrawer id={open} onClose={() => setOpen(null)} onAct={(run, kind) => setActing({ run, kind })} onChange={() => setTick((t) => t + 1)} />}
      {acting && (
        <PayrollDialog
          run={acting.run}
          kind={acting.kind}
          onClose={() => setActing(null)}
          onDone={() => {
            setActing(null);
            setTick((t) => t + 1);
          }}
        />
      )}
    </Stack>
  );
}
