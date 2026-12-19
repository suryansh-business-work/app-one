/** Salary payments of every payroll run: who was paid, who waits, whose payment failed and why. They are moved on from their run. */
import { ModuleDataTable, SectionHeader, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { str, type Salary } from './api.ts';
import { ReadOnlyNote, useManager } from './common.tsx';
import { PayrollDialog } from './PayrollDialog.tsx';
import { PayrollRunDrawer } from './PayrollRun.tsx';
import { SalaryDrawer } from './SalaryDrawer.tsx';

export function Salaries({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const manager = useManager();
  const [open, setOpen] = useState<Salary | null>(null);
  const [run, setRun] = useState<string | null>(null);
  const [acting, setActing] = useState<{ run: PortalRecord; kind: 'release' | 'return' } | null>(null);
  const refetch = useRef<(() => void) | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who was paid, who waits and whose payment failed. Open the payroll run to move salaries on." />
      {!manager && <ReadOnlyNote />}
      <ModuleDataTable
        module={definition.modules.find((m) => m.id === 'salaries')!} tableId="finance.salaries" refetchRef={refetch} rowLabel={(r) => str(r.values.employee)}
        onRowClick={setOpen} emptyText="No salary yet. They appear when HR approves a payroll run."
      />
      {open && <SalaryDrawer salary={open} onClose={() => setOpen(null)} footer={str(open.values.run) && <Button size="small" color="inherit" onClick={() => { setRun(str(open.values.run)); setOpen(null); }}>Open the payroll run</Button>} />}
      {run && !acting && <PayrollRunDrawer id={run} onClose={() => setRun(null)} onAct={(record, kind) => setActing({ run: record, kind })} onChange={() => refetch.current!()} />}
      {acting && <PayrollDialog run={acting.run} kind={acting.kind} onClose={() => setActing(null)} onDone={() => { setActing(null); refetch.current!(); }} />}
    </Stack>
  );
}
