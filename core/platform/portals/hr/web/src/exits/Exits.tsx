/** Everyone who is leaving, stage by stage, and the exits that are over. `?exit=` opens one. */
import { Card, DataTable, Empty, formatDate, SectionHeader, StatusChip, UrlTabs, useApi, useChoices, type DataColumn } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrApi } from '../api.ts';
import { Loaded, NoAccess, useHr, useParam } from '../common.tsx';
import { useEmployees } from '../people/fields.tsx';
import { lastDayText, STAGE_TONE, stageName, STAGES, type Exit, type Exits as Answer } from './api.ts';
import { StartExitDialog } from './Dialogs.tsx';
import { ExitDrawer } from './ExitDrawer.tsx';

type ListProps = Readonly<{ exits: Exit[]; onOpen: (id: string) => void }>;

/** The open exits in columns, one for each stage. */
function Pipeline({ exits, onOpen }: ListProps) {
  if (exits.length === 0) return <Empty>Nobody is leaving.</Empty>;
  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', alignItems: 'start' }}>
      {STAGES.slice(0, -1).map((stage) => {
        const here = exits.filter((e) => e.stage === stage.value);
        return (
          <Stack key={stage.value} component="section" spacing={1} aria-label={stage.label}>
            <Typography variant="h3">{`${stage.label} (${here.length})`}</Typography>
            {here.map((e) => (
              <Card key={e.id} title={e.employeeName}>
                <Stack spacing={1}>
                  <Typography variant="body2">{lastDayText(e)}</Typography>
                  {e.held.length > 0 && <StatusChip tone="warn" label={`${e.held.length} to give back`} />}
                  {e.checklist && <Typography variant="caption" color="text.secondary">{`Checklist ${e.checklist.done} of ${e.checklist.total}`}</Typography>}
                  <div><Button size="small" color="inherit" variant="outlined" aria-label={`Open the exit of ${e.employeeName}`} onClick={() => onOpen(e.id)}>Open</Button></div>
                </Stack>
              </Card>
            ))}
          </Stack>
        );
      })}
    </Box>
  );
}

function Past({ exits, onOpen }: ListProps) {
  const types = useChoices('employees', 'exitType');
  const columns: DataColumn<Exit>[] = [
    { field: 'employeeName', header: 'Employee', hideable: false },
    { field: 'stage', header: 'Ended as', type: 'enum', options: [{ value: 'exited', label: 'Exited' }, { value: 'withdrawn', label: 'Withdrawn' }], render: (e) => <StatusChip label={stageName(e.stage)} tone={STAGE_TONE[e.stage]} /> },
    { field: 'exitType', header: 'Exit type', value: (e) => types.label(e.exitType) },
    { field: 'lastDay', header: 'Last working day', type: 'date', render: (e) => e.lastDay && formatDate(e.lastDay) },
    { field: 'reason', header: 'Reason' },
  ];
  return <DataTable tableId="hr-exits" ariaLabel="Past exits" columns={columns} rows={exits} getRowId={(e) => e.id} rowLabel={(e) => e.employeeName} savedViews={false} onRowClick={(e) => onOpen(e.id)} emptyText="No exit is over yet." />;
}

export function Exits({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const state = useApi<Answer>(canAct ? hrApi(org, 'exits') : null);
  const people = useEmployees(org, canAct);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useParam('exit');
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="From the resignation to the final settlement: who leaves, when, and what is still to do."
        actions={<Button variant="contained" color="inherit" onClick={() => setStarting(true)}>Start an exit</Button>} />
      <Loaded state={state}>
        {({ exits }) => {
          const running = exits.filter((e) => e.open);
          const past = exits.filter((e) => !e.open);
          const shown = exits.find((e) => e.id === open);
          return (
            <>
              <UrlTabs label={title} items={[
                { value: 'open', label: 'Leaving', count: running.length, content: <Pipeline exits={running} onOpen={setOpen} /> },
                { value: 'past', label: 'Past', count: past.length, content: <Past exits={past} onOpen={setOpen} /> },
              ]} />
              {shown && <ExitDrawer org={org} exit={shown} people={people} onClose={() => setOpen(null)} onChanged={state.reload} />}
            </>
          );
        }}
      </Loaded>
      {starting && <StartExitDialog org={org} people={people} onClose={() => setStarting(false)} onDone={(made) => { setStarting(false); setOpen(made.id); state.reload(); }} />}
    </Stack>
  );
}
