/** Payroll runs, newest month first, and preparing a month; `?run=<id>` opens a run. */
import { SectionHeader, StatusChip, dates, formatDate, formatMoney, OpenRow, ScrollBox, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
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
import { hrApi, num, text, type Rec } from '../api.ts';
import { Loaded, NoAccess, useHr, useParam } from '../common.tsx';
import { RUN_STATUS, RUN_TONE, label } from '../labels.ts';
import { PrepareDialog } from './PrepareDialog.tsx';
import { RunPage } from './RunPage.tsx';

type Runs = { runs: Rec[]; dueMonths: string[] };

export function Payroll({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [run, setRun] = useParam('run');
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  if (run) return <RunPage org={org} id={run} onBack={() => setRun(null)} />;
  return <RunList title={title} org={org} onOpen={setRun} />;
}

function RunList({ title, org, onOpen }: Readonly<{ title: string; org: string; onOpen: (id: string) => void }>) {
  const state = useApi<Runs>(hrApi(org, 'payroll/runs'));
  const [preparing, setPreparing] = useState<string | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Prepare each month’s salaries, fix what needs fixing, approve them and release the payslips."
        actions={<Button variant="contained" color="inherit" onClick={() => setPreparing(state.data?.dueMonths[0] ?? dates.todayKey().slice(0, 7))}>Prepare payroll</Button>} />
      <Loaded state={state}>
        {(data) => (
          <Stack spacing={1.5}>
            {data.dueMonths.length > 0 && (
              <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => setPreparing(data.dueMonths[0]!)}>Prepare</Button>}>
                Time to prepare payroll for {data.dueMonths.map(dates.formatMonth).join(', ')}.
              </Alert>
            )}
            {data.runs.length === 0 ? <Typography color="text.secondary">No payroll has been prepared yet.</Typography> : (
              <Paper variant="outlined">
                <ScrollBox label="Payroll runs">
                  <Table size="small" aria-label="Payroll runs">
                    <TableHead><TableRow>{['Month', 'Status', 'Employees', 'Net pay', 'Pay date'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
                    <TableBody>
                      {data.runs.map((r) => (
                        <OpenRow key={r.id} onOpen={() => onOpen(r.id)}>
                          <TableCell>{dates.formatMonth(text(r, 'month'))}</TableCell>
                          <TableCell><StatusChip label={label(RUN_STATUS, r.values.status)} tone={RUN_TONE[text(r, 'status')]} /></TableCell>
                          <TableCell>{num(r, 'held') ? `${num(r, 'employees') ?? 0} (${num(r, 'held')} held)` : num(r, 'employees') ?? 0}</TableCell>
                          <TableCell>{formatMoney(num(r, 'net'))}</TableCell>
                          <TableCell>{text(r, 'payOn') && formatDate(text(r, 'payOn'))}</TableCell>
                        </OpenRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              </Paper>
            )}
          </Stack>
        )}
      </Loaded>
      {preparing !== null && <PrepareDialog org={org} month={preparing} onClose={() => setPreparing(null)} onDone={(id) => { setPreparing(null); onOpen(id); }} />}
    </Stack>
  );
}
