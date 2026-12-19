/**
 * Two lists over everyone: the changes of access that were asked for (the waiting ones can be taken back), and the
 * history of every change with who made it and why.
 */
import { ModuleDataTable, SectionHeader, sectionPath, usePortal, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { list, str, type Move } from './api.ts';
import { ReadOnly, useManager } from './common.tsx';
import { CancelDialog } from './MemberDialogs.tsx';
import { Moves, StepChip, useModule, useOpens } from './people.tsx';

type Column = DataColumn<PortalRecord>;
const WHEN: Column = { field: 'createdAt', header: 'When', type: 'datetime', filterable: false };
/** The module's columns after the time, with the cells of `cells` drawn by them. */
export const drawn = (columns: Column[], cells: Record<string, Column['render']>): Column[] =>
  [WHEN, ...columns.filter((c) => c.field !== 'updatedAt').map((c) => (cells[c.field] ? { ...c, render: cells[c.field] } : c))];

/** The moves a history line keeps as JSON text; none when it cannot be read. */
export function movesOf(raw: unknown): Move[] {
  try {
    const v: unknown = JSON.parse(str(raw));
    return Array.isArray(v) ? (v as Move[]) : [];
  } catch {
    return [];
  }
}

/** Opens the page of the person a line is about. */
function useOpenPerson() {
  const { org } = usePortal();
  const go = useNavigate();
  return (r: PortalRecord) => go(`${sectionPath(org.slug, 'members')}/${encodeURIComponent(str(r.values.email))}`);
}

export function AccessChanges({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const opens = useOpens();
  const openPerson = useOpenPerson();
  const reload = useRef<(() => void) | null>(null);
  const [taking, setTaking] = useState<PortalRecord | null>(null);
  const columns = useCallback((all: Column[]): Column[] => {
    const gets = (r: PortalRecord) => (str(r.values.role) ? opens(str(r.values.role), list(r.values.portals)) : 'No access');
    return [
      ...drawn(all, { status: (r) => <StepChip step={str(r.values.status)} /> }),
      { field: 'gets', header: 'Will open', sortable: false, filterable: false, value: gets },
      { field: 'back', header: 'Actions', type: 'actions', render: (r) => r.values.status === 'waiting' && <Button size="small" color="inherit" onClick={() => setTaking(r)}>Take it back</Button> },
    ];
  }, [opens]);
  const close = () => setTaking(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What was asked about people's access. DashApp applies each change; until then it waits and can be taken back." />
      {!manager && <ReadOnly />}
      <ModuleDataTable module={useModule('member-changes')} tableId="admin-member-changes" columns={columns} refetchRef={reload} onRowClick={openPerson} emptyText="Nobody asked for a change yet." />
      {taking && (
        <CancelDialog
          change={{ id: taking.id, email: str(taking.values.email) }}
          onClose={close}
          onDone={() => {
            close();
            reload.current!();
          }}
        />
      )}
    </Stack>
  );
}

const historyColumns = (all: Column[]): Column[] => drawn(all, {
  step: (r) => <StepChip step={str(r.values.step)} />,
  changes: (r) => <Moves moves={movesOf(r.values.changes)} />,
});

export function MemberHistory({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const openPerson = useOpenPerson();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every change of someone's details, roles and access: what moved, who did it and why. Nothing here can be changed." />
      {!manager && <ReadOnly />}
      <ModuleDataTable module={useModule('member-history')} tableId="admin-member-history" columns={historyColumns} onRowClick={openPerson} emptyText="Nothing changed yet." />
    </Stack>
  );
}
