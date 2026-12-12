/** Leave balances of everyone for a leave year, with the year picker and HR's adjust dialog. */
import { Card, SectionHeader, formatDate, useApi } from '@dashapp/platform-ui';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrApi, type BalanceRows } from '../api.ts';
import { Loaded, NoAccess, useHr } from '../common.tsx';
import { useEmployees } from '../people/fields.tsx';
import { AdjustDialog } from './AdjustDialog.tsx';
import { BalanceTable } from './BalanceTable.tsx';

export function Balances({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [year, setYear] = useState<number | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const state = useApi<BalanceRows>(canAct ? hrApi(org, year === null ? 'leave/balances' : `leave/balances?year=${year}`) : null);
  const employees = useEmployees(org, adjusting);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  const shown = state.data?.year ?? year;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Granted, carried in, adjusted by HR, taken and waiting, per leave type."
        actions={<Button variant="contained" color="inherit" onClick={() => setAdjusting(true)} disabled={!state.data}>Adjust balance</Button>} />
      {shown !== null && (
        <Stack direction="row" sx={{ alignItems: 'center' }}>
          <IconButton aria-label="Previous year" onClick={() => setYear(shown - 1)}><ChevronLeft /></IconButton>
          <Typography sx={{ minWidth: 220, textAlign: 'center' }}>
            {state.data ? `${formatDate(state.data.from)} to ${formatDate(state.data.to)}` : shown}
          </Typography>
          <IconButton aria-label="Next year" onClick={() => setYear(shown + 1)}><ChevronRight /></IconButton>
        </Stack>
      )}
      <Loaded state={state}>
        {(data) => data.rows.length === 0 ? <Typography color="text.secondary">No employees yet.</Typography> : (
          <Stack spacing={1.5}>
            {data.rows.map((row) => (
              <Card key={row.employee.id} title={`${row.employee.name}${row.employee.employeeCode ? ` (${row.employee.employeeCode})` : ''}`}>
                <BalanceTable balances={row.balances} />
              </Card>
            ))}
          </Stack>
        )}
      </Loaded>
      {adjusting && state.data && (
        <AdjustDialog org={org} year={state.data.year} employees={employees} onClose={() => setAdjusting(false)} onDone={() => { setAdjusting(false); state.reload(); }} />
      )}
    </Stack>
  );
}
