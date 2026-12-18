/** The dialogs of one seat: its details, what it pays, its scorecard and taking it away. */
import { FormDialog, RepeatingRows, check, formatMoney, useChoices } from '@dashapp/platform-ui';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { createRecord, num, text, updateRecord, type Rec } from '../api.ts';
import { Choice, Field, Row } from '../common.tsx';
import { KPI_EVERY, PAY_EVERY, PAY_KIND, SEAT_KIND, SEAT_STATUS, choicesOf, options } from '../labels.ts';
import { PersonPicker } from '../people/PersonPicker.tsx';
import {
  ORG_LIMITS as L, emptyKpi, emptyKra, emptyPay, emptySeat, paySchema, scorecardSchema, seatSchema, weightErrors, weightOf,
  type KpiValues, type KraValues, type SeatPayValues, type SeatValues,
} from './schemas.ts';
import { krasOf, payOf, removeSeat, seatCost, type Removed } from './seat.ts';

type Errors = Record<string, string>;

const shown = (value: number | null | undefined): string => (typeof value === 'number' ? String(value) : '');

const seatValues = (seat: Rec | null): SeatValues => (seat ? {
  title: text(seat, 'title'), kind: text(seat, 'kind') || 'role', person: text(seat, 'person'), incomingName: text(seat, 'incomingName'),
  department: text(seat, 'department'), employmentType: text(seat, 'employmentType'), status: text(seat, 'status') || 'vacant',
  monthlyCost: shown(num(seat, 'monthlyCost')), sortOrder: shown(num(seat, 'sortOrder')), responsibilities: text(seat, 'responsibilities'), notes: text(seat, 'notes'),
} : emptySeat());

/** Adds a seat under `parent` (null: at the top), or edits `seat`. */
export function SeatDialog({ org, structure, seat, parent, people, onClose, onDone }: Readonly<{
  org: string; structure: string; seat: Rec | null; parent: string | null; people: Rec[]; onClose: () => void; onDone: (rec: Rec) => void;
}>) {
  const [value, setValue] = useState<SeatValues>(() => seatValues(seat));
  const [errors, setErrors] = useState<Errors>({});
  const employment = useChoices('team-seats', 'employmentType');
  const set = (patch: Partial<SeatValues>) => setValue({ ...value, ...patch });
  // With pay lines the cost is worked out from them, so it is neither checked nor sent.
  const paid = !!seat && payOf(seat).length > 0;
  return (
    <FormDialog title={seat ? 'Edit seat' : 'Add seat'} submitLabel={seat ? 'Save' : 'Add seat'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const result = check(seatSchema, paid ? { ...value, monthlyCost: '' } : value);
        setErrors(result.errors);
        if (!result.ok) return;
        const { monthlyCost, ...rest } = result.value;
        const values = paid ? rest : { ...rest, monthlyCost };
        onDone(seat ? await updateRecord(org, 'team-seats', seat, values) : await createRecord(org, 'team-seats', { ...values, structure, parent }));
      }}>
      <Field label="Title" value={value.title} onChange={(title) => set({ title })} error={errors.title} required maxLength={L.titleMax} />
      <Row>
        <Choice label="Kind" value={value.kind} onChange={(kind) => set({ kind })} options={options(SEAT_KIND)} error={errors.kind} />
        <Choice label="Status" value={value.status} onChange={(status) => set({ status })} options={options(SEAT_STATUS)} error={errors.status} />
      </Row>
      <PersonPicker label="Person" value={value.person} onChange={(person) => set({ person })} people={people} empty="Nobody yet" error={errors.person} />
      {!value.person && (
        <Field label="Who is joining" value={value.incomingName} onChange={(incomingName) => set({ incomingName })} error={errors.incomingName}
          help="Someone hired for this seat who is not on record yet." maxLength={L.titleMax} />
      )}
      <Row>
        <Field label="Department" value={value.department} onChange={(department) => set({ department })} error={errors.department} maxLength={L.departmentMax} />
        <Choice label="Employment" value={value.employmentType} onChange={(employmentType) => set({ employmentType })} allowEmpty="Not set" options={choicesOf(employment, value.employmentType)} />
      </Row>
      <Row>
        <Field label="Monthly cost" value={value.monthlyCost} onChange={(monthlyCost) => set({ monthlyCost })} error={errors.monthlyCost} type="number"
          disabled={paid} help={paid ? 'Worked out from the pay of this seat.' : undefined} />
        <Field label="Order" value={value.sortOrder} onChange={(sortOrder) => set({ sortOrder })} error={errors.sortOrder} type="number" help="Lower numbers come first." />
      </Row>
      <Field label="Responsibilities" value={value.responsibilities} onChange={(responsibilities) => set({ responsibilities })} error={errors.responsibilities} multiline />
      <Field label="Notes" value={value.notes} onChange={(notes) => set({ notes })} error={errors.notes} multiline />
    </FormDialog>
  );
}

type EditProps = Readonly<{ org: string; seat: Rec; onClose: () => void; onDone: (rec: Rec) => void }>;

const payValues = (seat: Rec): SeatPayValues[] =>
  payOf(seat).map((l) => ({ label: l.label, kind: l.kind, every: l.every, amount: shown(l.amount), min: shown(l.min), max: shown(l.max), note: l.note ?? '' }));

/** What the seat pays, line by line; the monthly cost follows from it. */
export function PayDialog({ org, seat, onClose, onDone }: EditProps) {
  const [lines, setLines] = useState(() => payValues(seat));
  const [errors, setErrors] = useState<Errors>({});
  const total = seatCost(lines.map((l) => ({ every: l.every, amount: Number(l.amount) || 0 })));
  return (
    <FormDialog title={`Pay of ${text(seat, 'title')}`} maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      description="What this seat is budgeted to pay. It does not change anyone’s salary."
      onSubmit={async () => {
        const result = check(paySchema, { lines });
        setErrors(result.errors);
        if (!result.ok) return;
        const some = result.value.length > 0;
        onDone(await updateRecord(org, 'team-seats', seat, { payLines: some ? JSON.stringify(result.value) : null, monthlyCost: some ? total : null }));
      }}>
      <RepeatingRows label="Pay" rows={lines} onChange={setLines} newRow={emptyPay} prefix="lines" errors={errors} max={L.payLinesMax} addLabel="Add pay" error={errors.payLines}
        renderRow={(row, { set, errors: bad }) => (
          <Stack spacing={1.5}>
            <Row>
              <Field label="Name" value={row.label} onChange={(v) => set('label', v)} error={bad.label} required maxLength={L.departmentMax} />
              <Choice label="Type" value={row.kind} onChange={(v) => set('kind', v as SeatPayValues['kind'])} options={options(PAY_KIND)} />
            </Row>
            <Row>
              <Field label={row.kind === 'variable' ? 'Expected amount' : 'Amount'} type="number" value={row.amount} onChange={(v) => set('amount', v)} error={bad.amount} required />
              <Choice label="Paid" value={row.every} onChange={(v) => set('every', v as SeatPayValues['every'])} options={options(PAY_EVERY)}
                help={row.every === 'unit' ? 'Per sale, lead or anything counted. Not part of the monthly cost.' : undefined} />
            </Row>
            {row.kind === 'variable' && (
              <Row>
                <Field label="At least" type="number" value={row.min} onChange={(v) => set('min', v)} error={bad.min} />
                <Field label="At most" type="number" value={row.max} onChange={(v) => set('max', v)} error={bad.max} />
              </Row>
            )}
            <Field label="Note" value={row.note} onChange={(v) => set('note', v)} error={bad.note} maxLength={L.payNoteMax} />
          </Stack>
        )} />
      <Typography aria-live="polite">Monthly cost: <b>{formatMoney(total)}</b></Typography>
    </FormDialog>
  );
}

const kraValues = (seat: Rec): KraValues[] => krasOf(seat).map((k) => ({
  title: k.title, description: k.description ?? '', weight: shown(k.weight),
  kpis: k.kpis.map((p) => ({ name: p.name, unit: p.unit ?? '', target: shown(p.target), every: p.every, weight: shown(p.weight) })),
}));

function Weights({ of, rows }: Readonly<{ of: string; rows: ReadonlyArray<{ weight: string }> }>) {
  if (rows.length === 0) return null;
  return <Typography variant="body2" color="text.secondary" aria-live="polite">{`${of}: ${weightOf(rows)} of 100`}</Typography>;
}

/** The seat's key result areas with the KPIs that measure each; the weights add up to 100 on both levels. */
export function ScorecardDialog({ org, seat, onClose, onDone }: EditProps) {
  const [kras, setKras] = useState(() => kraValues(seat));
  const [errors, setErrors] = useState<Errors>({});
  return (
    <FormDialog title={`Scorecard of ${text(seat, 'title')}`} maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      description="What this seat is responsible for and how it is measured."
      onSubmit={async () => {
        const result = check(scorecardSchema, { kras });
        const wrong = { ...weightErrors(kras), ...result.errors };
        setErrors(wrong);
        if (!result.ok || Object.keys(wrong).length > 0) return;
        onDone(await updateRecord(org, 'team-seats', seat, { kras: result.value.length > 0 ? JSON.stringify(result.value) : null }));
      }}>
      <RepeatingRows label="Key result area" rows={kras} onChange={setKras} newRow={emptyKra} prefix="kras" errors={errors} max={L.krasMax} addLabel="Add key result area" error={errors.kras} reorderable
        renderRow={(kra, { index, set, errors: bad }) => (
          <Stack spacing={1.5}>
            <Row>
              <Field label="Title" value={kra.title} onChange={(v) => set('title', v)} error={bad.title} required maxLength={L.titleMax} />
              <Field label="Weight" type="number" value={kra.weight} onChange={(v) => set('weight', v)} error={bad.weight} required />
            </Row>
            <Field label="Description" value={kra.description} onChange={(v) => set('description', v)} error={bad.description} multiline maxLength={L.kraTextMax} />
            <RepeatingRows label="KPI" rows={kra.kpis} onChange={(v) => set('kpis', v)} newRow={emptyKpi} prefix={`kras.${index}.kpis`} errors={errors} max={L.kpisMax} addLabel="Add KPI" error={bad.kpis}
              renderRow={(kpi, { set: put, errors: wrong }) => (
                <Stack spacing={1.5}>
                  <Row>
                    <Field label="Name" value={kpi.name} onChange={(v) => put('name', v)} error={wrong.name} required maxLength={L.titleMax} />
                    <Field label="Weight" type="number" value={kpi.weight} onChange={(v) => put('weight', v)} error={wrong.weight} required />
                  </Row>
                  <Row>
                    <Field label="Target" type="number" value={kpi.target} onChange={(v) => put('target', v)} error={wrong.target} />
                    <Field label="Unit" value={kpi.unit} onChange={(v) => put('unit', v)} error={wrong.unit} help="Such as deals or %." maxLength={L.unitMax} />
                  </Row>
                  <Choice label="Measured" value={kpi.every} onChange={(v) => put('every', v as KpiValues['every'])} options={options(KPI_EVERY)} />
                </Stack>
              )} />
            <Weights of="KPI weights" rows={kra.kpis} />
          </Stack>
        )} />
      <Weights of="Weights of the key result areas" rows={kras} />
    </FormDialog>
  );
}

const seats = (n: number) => (n === 1 ? '1 seat' : `${n} seats`);

/** Takes a seat away. `direct` seats report to it; `below` counts everyone under it. */
export function RemoveSeatDialog({ org, seat, parent, direct, below, onClose, onDone }: Readonly<{
  org: string; seat: Rec; parent?: Rec; direct: number; below: number; onClose: () => void; onDone: (withTeam: boolean, answer: Removed) => void;
}>) {
  const [withTeam, setWithTeam] = useState(false);
  return (
    <FormDialog title={`Remove ${text(seat, 'title')}?`} submitLabel="Remove" busyLabel="Removing…" danger maxWidth="xs" onClose={onClose}
      description="Nobody’s employee record changes. Undo brings it back while this team stays open."
      onSubmit={async () => onDone(withTeam, await removeSeat(org, seat.id, withTeam))}>
      {direct > 0 && (
        <RadioGroup aria-label="The seats under it" value={withTeam ? 'remove' : 'move'} onChange={(e) => setWithTeam(e.target.value === 'remove')}>
          <FormControlLabel value="move" control={<Radio />} label={`Move the ${seats(direct)} under it ${parent ? `to ${text(parent, 'title')}` : 'to the top'}`} />
          <FormControlLabel value="remove" control={<Radio />} label={`Remove ${below === 1 ? 'the seat' : `all ${below} seats`} under it too`} />
        </RadioGroup>
      )}
    </FormDialog>
  );
}
