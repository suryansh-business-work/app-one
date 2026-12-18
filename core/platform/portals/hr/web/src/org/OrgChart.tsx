/** The org chart: pick a team structure, see its seats as a tree, add, move, edit and remove seats. */
import {
  Card, FormDialog, KeyValues, SectionHeader, StatusChip, TreeEditor, check, errorMessage, formatMoney, listQuery,
  moduleApi, useApi, useChoices, withQuery, type RecordPage, type TreeNode,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { createRecord, deleteRecord, num, text, updateRecord, type Rec } from '../api.ts';
import { Choice, Field, Loaded, NoAccess, Row, useHr, useParam } from '../common.tsx';
import { SEAT_KIND, SEAT_STATUS, choicesOf, label, options } from '../labels.ts';
import { useEmployees } from '../people/fields.tsx';
import { ORG_LIMITS as L, emptySeat, seatSchema, structureSchema, type SeatValues, type StructureValues } from './schemas.ts';

type Errors = Record<string, string>;

const structuresPath = (org: string) => withQuery(moduleApi(org, 'team-structures'), listQuery({ sort: { field: 'name', dir: 'asc' }, pageSize: 100 }));
const seatsPath = (org: string, structure: string) =>
  withQuery(moduleApi(org, 'team-seats'), listQuery({ filters: { structure }, sort: { field: 'sortOrder', dir: 'asc' }, pageSize: 100 }));

export function OrgChart({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [structure, setStructure] = useParam('structure');
  const structures = useApi<RecordPage>(canAct ? structuresPath(org) : null);
  const [creating, setCreating] = useState(false);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The seats each team has, filled or open, and who reports to whom."
        actions={<Button variant="outlined" color="inherit" onClick={() => setCreating(true)}>New team structure</Button>} />
      <Loaded state={structures}>
        {(page) => {
          if (page.items.length === 0) return <Typography color="text.secondary">No team structures yet. Create one to start the org chart.</Typography>;
          const current = page.items.find((s) => s.id === structure) ?? page.items.find((s) => s.values.active !== false) ?? page.items[0]!;
          return (
            <Stack spacing={2}>
              <Box sx={{ maxWidth: 360 }}>
                <Choice label="Team structure" value={current.id} onChange={setStructure}
                  options={page.items.map((s) => [s.id, `${text(s, 'name')}${s.values.active === false ? ' (past)' : ''}`])} />
              </Box>
              {text(current, 'description') && <Typography color="text.secondary">{text(current, 'description')}</Typography>}
              <Seats key={current.id} org={org} structure={current} />
            </Stack>
          );
        }}
      </Loaded>
      {creating && (
        <StructureDialog org={org} onClose={() => setCreating(false)}
          onDone={(rec) => { setCreating(false); structures.reload(); setStructure(rec.id); }} />
      )}
    </Stack>
  );
}

function StructureDialog({ org, onClose, onDone }: Readonly<{ org: string; onClose: () => void; onDone: (rec: Rec) => void }>) {
  const [value, setValue] = useState<StructureValues>({ name: '', description: '' });
  const [errors, setErrors] = useState<Errors>({});
  return (
    <FormDialog title="New team structure" submitLabel="Create" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const result = check(structureSchema, value);
        setErrors(result.errors);
        if (!result.ok) return;
        onDone(await createRecord(org, 'team-structures', result.value));
      }}>
      <Stack spacing={1.5}>
        <Field label="Name" value={value.name} onChange={(name) => setValue({ ...value, name })} error={errors.name} required maxLength={L.nameMax} />
        <Field label="Description" value={value.description} onChange={(description) => setValue({ ...value, description })} error={errors.description} multiline />
      </Stack>
    </FormDialog>
  );
}

type Editing = { seat: Rec | null; parent: string | null };

function Seats({ org, structure }: Readonly<{ org: string; structure: Rec }>) {
  const state = useApi<RecordPage>(seatsPath(org, structure.id));
  const employees = useEmployees(org);
  const names = useMemo(() => new Map(employees.map((e) => [e.id, text(e, 'name')])), [employees]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <Loaded state={state}>
      {(page) => {
        const seats = page.items;
        const nodes: TreeNode[] = seats.map((s) => ({
          id: s.id,
          parentId: text(s, 'parent') || null,
          title: text(s, 'title'),
          subtitle: [label(SEAT_KIND, s.values.kind), names.get(text(s, 'person')) ?? (text(s, 'status') === 'filled' ? '' : 'Open seat')].filter(Boolean).join(' · '),
          badge: label(SEAT_STATUS, s.values.status),
          muted: text(s, 'status') !== 'filled',
          order: num(s, 'sortOrder') ?? 0,
        }));
        const seat = seats.find((s) => s.id === selected) ?? null;
        const move = async (id: string, parentId: string | null) => {
          // The tree offers only real moves of its own cards: to another parent, never into the card's own branch.
          const target = seats.find((s) => s.id === id)!;
          setProblem(null);
          try {
            await updateRecord(org, 'team-seats', target, { parent: parentId });
            state.reload();
          } catch (e) {
            setProblem(errorMessage(e));
          }
        };
        const remove = async (target: Rec) => {
          if (!window.confirm(`Remove the seat “${text(target, 'title')}”?`)) return;
          setProblem(null);
          try {
            await deleteRecord(org, 'team-seats', target);
            setSelected(null);
            state.reload();
          } catch (e) {
            setProblem(errorMessage(e));
          }
        };
        return (
          <Stack spacing={2}>
            <CostSummary seats={seats} />
            {problem && <Alert severity="error" onClose={() => setProblem(null)}>{problem}</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: seat ? '2fr 1fr' : '1fr' }, gap: 2, alignItems: 'start' }}>
              <TreeEditor nodes={nodes} selected={selected} onSelect={(n) => setSelected(n.id)}
                onAdd={(parent) => setEditing({ seat: null, parent })} onMove={(id, parent) => void move(id, parent)}
                empty="No seats yet. Add the first one." />
              {seat && (
                <SeatPanel seat={seat} person={names.get(text(seat, 'person'))} parent={seats.find((s) => s.id === text(seat, 'parent'))}
                  hasChildren={seats.some((s) => text(s, 'parent') === seat.id)}
                  onEdit={() => setEditing({ seat, parent: text(seat, 'parent') || null })} onRemove={() => void remove(seat)} onClose={() => setSelected(null)} />
              )}
            </Box>
            {editing && (
              <SeatDialog org={org} structure={structure.id} editing={editing} employees={employees} onClose={() => setEditing(null)}
                onDone={(rec) => { setEditing(null); setSelected(rec.id); state.reload(); }} />
            )}
          </Stack>
        );
      }}
    </Loaded>
  );
}

function CostSummary({ seats }: Readonly<{ seats: Rec[] }>) {
  const filled = seats.filter((s) => text(s, 'status') === 'filled');
  const open = seats.filter((s) => text(s, 'status') === 'vacant');
  const cost = (list: Rec[]) => list.reduce((sum, s) => sum + (num(s, 'monthlyCost') ?? 0), 0);
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }} aria-label="Team cost">
      <Summary label="Seats" value={String(seats.length)} />
      <Summary label="Open seats" value={String(open.length)} />
      <Summary label="Monthly cost of filled seats" value={formatMoney(cost(filled))} />
      <Summary label="Monthly cost when open seats fill" value={formatMoney(cost(filled) + cost(open))} />
    </Box>
  );
}

function Summary({ label: name, value }: Readonly<{ label: string; value: string }>) {
  return (
    <Card>
      <Typography variant="body2" color="text.secondary">{name}</Typography>
      <Typography variant="h6">{value}</Typography>
    </Card>
  );
}

function SeatPanel({ seat, person, parent, hasChildren, onEdit, onRemove, onClose }: Readonly<{
  seat: Rec; person?: string; parent?: Rec; hasChildren: boolean; onEdit: () => void; onRemove: () => void; onClose: () => void;
}>) {
  const employment = useChoices('team-seats', 'employmentType');
  return (
    <Card>
      <Stack spacing={1.5} aria-label="Seat">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="h6" sx={{ flex: 1 }}>{text(seat, 'title')}</Typography>
          <StatusChip label={label(SEAT_STATUS, seat.values.status)} tone={text(seat, 'status') === 'filled' ? 'good' : 'warn'} />
        </Stack>
        <KeyValues items={[
          ['Kind', label(SEAT_KIND, seat.values.kind)],
          ['Person', person ?? '—'],
          ['Reports to', parent ? text(parent, 'title') : '—'],
          ['Department', text(seat, 'department') || '—'],
          ['Employment', employment.label(seat.values.employmentType) || '—'],
          ['Monthly cost', num(seat, 'monthlyCost') === null ? '—' : formatMoney(num(seat, 'monthlyCost'))],
        ]} />
        {text(seat, 'responsibilities') && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{text(seat, 'responsibilities')}</Typography>}
        {text(seat, 'notes') && <Typography color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{text(seat, 'notes')}</Typography>}
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" color="inherit" onClick={onEdit}>Edit seat</Button>
          <Button color="error" onClick={onRemove} disabled={hasChildren}>Remove seat</Button>
          <Button color="inherit" onClick={onClose}>Close</Button>
        </Stack>
        {hasChildren && <Typography variant="body2" color="text.secondary">Move or remove the seats under this one before removing it.</Typography>}
      </Stack>
    </Card>
  );
}

const seatValues = (seat: Rec | null): SeatValues => {
  if (!seat) return emptySeat();
  const n = (key: string) => (num(seat, key) === null ? '' : String(num(seat, key)));
  return {
    title: text(seat, 'title'), kind: text(seat, 'kind') || 'role', person: text(seat, 'person'), department: text(seat, 'department'),
    employmentType: text(seat, 'employmentType'), status: text(seat, 'status') || 'vacant', monthlyCost: n('monthlyCost'),
    sortOrder: n('sortOrder'), responsibilities: text(seat, 'responsibilities'), notes: text(seat, 'notes'),
  };
};

function SeatDialog({ org, structure, editing, employees, onClose, onDone }: Readonly<{
  org: string; structure: string; editing: Editing; employees: Rec[]; onClose: () => void; onDone: (rec: Rec) => void;
}>) {
  const [value, setValue] = useState<SeatValues>(() => seatValues(editing.seat));
  const [errors, setErrors] = useState<Errors>({});
  const employment = useChoices('team-seats', 'employmentType');
  const set = (patch: Partial<SeatValues>) => setValue({ ...value, ...patch });
  return (
    <FormDialog title={editing.seat ? 'Edit seat' : 'Add seat'} submitLabel={editing.seat ? 'Save' : 'Add seat'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const result = check(seatSchema, value);
        setErrors(result.errors);
        if (!result.ok) return;
        const saved = editing.seat
          ? await updateRecord(org, 'team-seats', editing.seat, result.value)
          : await createRecord(org, 'team-seats', { ...result.value, structure, parent: editing.parent });
        onDone(saved);
      }}>
      <Stack spacing={1.5}>
        <Field label="Title" value={value.title} onChange={(title) => set({ title })} error={errors.title} required maxLength={L.titleMax} />
        <Row>
          <Choice label="Kind" value={value.kind} onChange={(kind) => set({ kind })} options={options(SEAT_KIND)} error={errors.kind} />
          <Choice label="Status" value={value.status} onChange={(status) => set({ status })} options={options(SEAT_STATUS)} error={errors.status} />
        </Row>
        <Choice label="Person" value={value.person} onChange={(person) => set({ person })} allowEmpty="Nobody yet" error={errors.person}
          options={employees.map((e) => [e.id, text(e, 'name')])} />
        <Row>
          <Field label="Department" value={value.department} onChange={(department) => set({ department })} error={errors.department} maxLength={L.departmentMax} />
          <Choice label="Employment" value={value.employmentType} onChange={(employmentType) => set({ employmentType })} allowEmpty="Not set" options={choicesOf(employment, value.employmentType)} />
        </Row>
        <Row>
          <Field label="Monthly cost" value={value.monthlyCost} onChange={(monthlyCost) => set({ monthlyCost })} error={errors.monthlyCost} type="number" />
          <Field label="Order" value={value.sortOrder} onChange={(sortOrder) => set({ sortOrder })} error={errors.sortOrder} type="number" help="Lower numbers come first." />
        </Row>
        <Field label="Responsibilities" value={value.responsibilities} onChange={(responsibilities) => set({ responsibilities })} error={errors.responsibilities} multiline />
        <Field label="Notes" value={value.notes} onChange={(notes) => set({ notes })} error={errors.notes} multiline />
      </Stack>
    </FormDialog>
  );
}
