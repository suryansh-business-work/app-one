/** People: everyone on record, searchable by name and filtered by status; `?employee=<id>` opens a profile, `?hire=1` the hire (`&email=` fills in the work email). */
import { SectionHeader, StatusChip, formatDate, OpenRow, ScrollBox, useApi, useChoices, useDebounced, type RecordPage } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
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
import { useSearchParams } from 'react-router-dom';
import { text } from '../api.ts';
import { Choice, Loaded, NoAccess, useHr, useParam } from '../common.tsx';
import { STATUS, STATUS_TONE, label, options } from '../labels.ts';
import { employeesPath } from './fields.tsx';
import { HireWizard } from './HireWizard.tsx';
import { Profile } from './Profile.tsx';

export function People({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [employee, setEmployee] = useParam('employee');
  const [hire, setHire] = useParam('hire');
  const [params, setParams] = useSearchParams();
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  if (hire) return <HireWizard org={org} email={params.get('email') ?? ''} onCancel={() => setParams({})} onDone={(e) => setParams({ employee: e.id })} />;
  if (employee) return <Profile org={org} id={employee} canAct={canAct} onBack={() => setEmployee(null)} />;
  return <EmployeeList title={title} org={org} onOpen={setEmployee} onHire={() => setHire('1')} />;
}

function EmployeeList({ title, org, onOpen, onHire }: Readonly<{ title: string; org: string; onOpen: (id: string) => void; onHire: () => void }>) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const search = useDebounced(q, 250);
  const employment = useChoices('employees', 'employmentType');
  const state = useApi<RecordPage>(employeesPath(org, search, status));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Everyone on the payroll: their job, pay, reporting line and history."
        actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={onHire}>Add employee</Button>} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField size="small" label="Search by name, code, title or department" value={q} onChange={(e) => setQ(e.target.value)} sx={{ flexGrow: 1 }} />
        <Choice label="Status" value={status} onChange={setStatus} options={options(STATUS)} allowEmpty="All" />
      </Stack>
      <Loaded state={state}>
        {(page) => page.items.length === 0 ? (
          <Typography color="text.secondary">{search || status ? 'No employee matches.' : 'No employees yet. Add the first one.'}</Typography>
        ) : (
          <Paper variant="outlined">
            <ScrollBox label="Employees">
              <Table size="small" aria-label="Employees">
                <TableHead>
                  <TableRow>{['Employee', 'Job title', 'Department', 'Type', 'Joined', 'Status'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow>
                </TableHead>
                <TableBody>
                  {page.items.map((e) => (
                    <OpenRow key={e.id} onOpen={() => onOpen(e.id)}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{text(e, 'name')}</Typography>
                        <Typography variant="caption" color="text.secondary">{[text(e, 'employeeCode'), text(e, 'email')].filter(Boolean).join(' · ')}</Typography>
                      </TableCell>
                      <TableCell>{text(e, 'jobTitle')}</TableCell>
                      <TableCell>{text(e, 'department')}</TableCell>
                      <TableCell>{employment.label(e.values.employmentType)}</TableCell>
                      <TableCell>{text(e, 'joinDate') && formatDate(text(e, 'joinDate'))}</TableCell>
                      <TableCell><StatusChip label={label(STATUS, e.values.status)} tone={STATUS_TONE[text(e, 'status')]} /></TableCell>
                    </OpenRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Paper>
        )}
      </Loaded>
    </Stack>
  );
}
