/** Manual runs: test cases people go through together. One run opens with `?run=`. */
import { ModuleDataTable, SectionHeader, usePortal, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { textOf } from './api.ts';
import { Chip, ProjectFilter, useUrl } from './common.tsx';
import { ManualRunDetail } from './ManualRunDetail.tsx';
import { NewRunDialog } from './NewRun.tsx';

const columns = (all: DataColumn<PortalRecord>[]) => all.map((c) => (c.field === 'status' ? { ...c, render: (r: PortalRecord) => <Chip value={textOf(r, 'status')} /> } : c));

export function ManualRuns({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const url = useUrl();
  const [adding, setAdding] = useState(false);
  const open = url.get('run');
  if (open) return <ManualRunDetail key={open} id={open} />;
  const project = url.get('project');
  return (
    <Stack spacing={1.5}>
      <SectionHeader
        title={title} description="Go through test cases step by step, together, and see what passed."
        actions={<><ProjectFilter /><Button variant="contained" onClick={() => setAdding(true)}>New run</Button></>}
      />
      <ModuleDataTable
        module={definition.modules.find((m) => m.id === 'manual-runs')!} tableId="tests.manual-runs" columns={columns} onRowClick={(r) => url.set({ run: r.id })}
        externalFilters={project ? [{ field: 'project', op: 'eq', value: project }] : []} emptyText="No manual runs here yet."
      />
      {adding && <NewRunDialog project={project} onClose={() => setAdding(false)} onStarted={(id) => { setAdding(false); url.set({ run: id }); }} />}
    </Stack>
  );
}
