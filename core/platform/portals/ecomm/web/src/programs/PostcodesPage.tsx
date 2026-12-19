/** The Postal codes section: where the shop delivers, how many days it takes and whether people may pay at the door. Added one by one, from a file, or as the AI suggests. */
import { FormDialog, notifySuccess, request, SectionHeader, StatusChip, useConfirm, type BulkAction, type DataColumn } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { isCount, linesOf, type Postcode, type PostcodeInput, type Postcodes } from '../api.ts';
import { act, Field, Row, Toggle, useShop, type Errors } from '../common.tsx';
import { Answers, Off, plain } from './Answers.tsx';

type Counted = { added: number; changed: number };
type DialogProps = Readonly<{ onSaved: () => void; onClose: () => void }>;
const said = ({ added, changed }: Counted) => `${added} added, ${changed} changed.`;

/** Adds postal codes that share a place, or changes one. */
function PlaceDialog({ start, onSaved, onClose }: DialogProps & Readonly<{ start?: Postcode }>) {
  const { api } = useShop();
  const [form, setForm] = useState({
    codes: start?.code ?? '', area: start?.area ?? '', city: start?.city ?? '', region: start?.region ?? '', days: String(start?.days ?? 0), cod: start?.cod ?? true, active: start?.active ?? true,
  });
  const [errors, setErrors] = useState<Errors>({});
  const part = <K extends keyof typeof form>(key: K) => ({ value: form[key], onChange: (value: (typeof form)[K]) => setForm((now) => ({ ...now, [key]: value })), error: errors[key] });
  const submit = async () => {
    const { codes, days, ...same } = form;
    if (!isCount(days)) return setErrors({ days: 'Enter a whole number.' });
    setErrors({});
    const list: PostcodeInput[] = linesOf(codes).map((code) => ({ ...same, code, days: Number(days) }));
    if (!list.length) return setErrors({ codes: 'Enter at least one postal code.' });
    notifySuccess(said(await request<Counted>(`${api}/postcodes`, { method: 'POST', body: { list } })));
    onSaved();
    return onClose();
  };
  // The server names a code by its place in the list.
  const refused = (fields: Errors) => setErrors(Object.fromEntries(Object.entries(fields).map(([key, message]) => {
    const [, at, name] = /^(?:list\.(\d+)\.)?(.+)$/.exec(key)!;
    return name === 'code' ? ['codes', at ? `Line ${Number(at) + 1}: ${message}` : message] : [name!, message];
  })));
  return (
    <FormDialog title={start ? `Change ${start.code}` : 'Add postal codes'} submitLabel="Save" onSubmit={submit} onFieldErrors={refused} onClose={onClose}>
      {!start && <Field label="Postal codes" {...part('codes')} help="One per line. Codes that are known already are changed." required multiline />}
      <Row>
        <Field label="Area" {...part('area')} />
        <Field label="City" {...part('city')} />
        <Field label="State or region" {...part('region')} />
        <Field label="Days until it arrives" {...part('days')} help="0: not said." />
      </Row>
      <Toggle label="People may pay when it arrives" {...part('cod')} />
      <Toggle label="The shop delivers there" {...part('active')} />
    </FormDialog>
  );
}

type Imported = Counted & { problems: Array<{ row: number; code: string; problem: string }> };

function ImportDialog({ onSaved, onClose }: DialogProps) {
  const { api } = useShop();
  const [csv, setCsv] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState<Imported | null>(null);
  const submit = async () => {
    if (done) return onClose();
    const result = await request<Imported>(`${api}/postcodes/import`, { method: 'POST', body: { csv } });
    notifySuccess(said(result));
    onSaved();
    return result.problems.length ? setDone(result) : onClose();
  };
  return (
    <FormDialog title="Import postal codes" submitLabel={done ? 'Close' : 'Import'} onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}
      description="A CSV file whose first row names its columns: Postal code, and if you like Area, City, Region, Days, COD and Active.">
      {done ? (
        <Alert severity="warning">
          These rows were left out:
          <ul>{done.problems.map((p) => <li key={p.row}>Row {p.row}, {p.code || 'no code'}: {p.problem}</li>)}</ul>
        </Alert>
      ) : (
        <>
          <Button component="label" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
            Choose a file
            <input type="file" hidden accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => void e.target.files?.[0]?.text().then(setCsv)} />
          </Button>
          <Field label="Or paste the rows" value={csv} onChange={setCsv} error={errors.csv} multiline />
        </>
      )}
    </FormDialog>
  );
}

type Spot = PostcodeInput & { known: boolean };

/** The AI names the postal codes of a place; a person ticks the right ones. */
function SuggestDialog({ onSaved, onClose }: DialogProps) {
  const { api } = useShop();
  const [place, setPlace] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [found, setFound] = useState<Spot[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const submit = async () => {
    if (!found) {
      const { items } = await request<{ items: Spot[] }>(`${api}/postcodes/suggest`, { method: 'POST', body: { place } });
      setFound(items);
      return setChosen(items.filter((i) => !i.known).map((i) => i.code));
    }
    const list = found.filter((i) => chosen.includes(i.code)).map(({ known: _, ...spot }) => spot);
    if (list.length) {
      notifySuccess(said(await request<Counted>(`${api}/postcodes`, { method: 'POST', body: { list } })));
      onSaved();
    }
    return onClose();
  };
  return (
    <FormDialog title="Let the AI suggest postal codes" submitLabel={found ? 'Add the ticked ones' : 'Suggest'} onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}
      description={found ? 'The AI can be wrong. Keep only what you know to be right.' : undefined}>
      {found ? (
        <Stack role="group" aria-label="Suggested postal codes">
          {found.map((i) => (
            <FormControlLabel key={i.code} disabled={i.known}
              control={<Checkbox size="small" checked={chosen.includes(i.code)} onChange={(e) => setChosen((now) => (e.target.checked ? [...now, i.code] : now.filter((c) => c !== i.code)))} />}
              label={`${[i.code, i.area, i.city].filter(Boolean).join(', ')}${i.known ? ' (in the list)' : ''}`} />
          ))}
        </Stack>
      ) : <Field label="City or area, with the country" value={place} onChange={setPlace} error={errors.place} required />}
    </FormDialog>
  );
}

const COLUMNS: Array<DataColumn<Postcode>> = plain([
  { field: 'code', header: 'Postal code', hideable: false },
  { field: 'area', header: 'Area' },
  { field: 'city', header: 'City' },
  { field: 'region', header: 'State or region' },
  { field: 'days', header: 'Days', align: 'right', value: (p) => p.days || null },
  { field: 'cod', header: 'Pay on delivery', type: 'boolean' },
  { field: 'active', header: 'Delivers', render: (p) => <StatusChip label={p.active ? 'Yes' : 'No'} tone={p.active ? 'good' : 'neutral'} /> },
]);
const TABS = { active: 'Delivers', off: 'Does not deliver', 'no-cod': 'No pay on delivery' };

export function PostcodesPage({ title }: Readonly<{ title: string }>) {
  const { api, manager } = useShop();
  const confirm = useConfirm();
  const [answer, setAnswer] = useState<Postcodes | null>(null);
  const [open, setOpen] = useState<'add' | 'import' | 'suggest' | Postcode | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const bulk = useMemo<Array<BulkAction<Postcode>>>(() => (manager ? [{
    id: 'delete', label: 'Delete', scopes: ['rows'],
    run: async (selection) => {
      const codes = (selection as Extract<typeof selection, { kind: 'rows' }>).rows.map((r) => r.code);
      if (!await confirm({ title: `Delete ${codes.length} postal codes?`, message: 'To only stop delivering there for a while, change them instead.', confirmLabel: 'Delete', destructive: true })) return;
      if (await act(() => request(`${api}/postcodes/delete`, { method: 'POST', body: { codes } }), 'They were deleted.')) reload.current?.();
    },
  }] : []), [api, manager, confirm]);
  const dialog = { onSaved: () => reload.current?.(), onClose: () => setOpen(null) };
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Where the shop delivers, how long it takes, and where nobody can pay at the door. What it costs is under Shipping rates."
        actions={manager && <>
          <Button color="inherit" onClick={() => setOpen('suggest')}>Suggest with AI</Button>
          <Button color="inherit" onClick={() => setOpen('import')}>Import a file</Button>
          <Button variant="contained" color="inherit" onClick={() => setOpen('add')}>Add postal codes</Button>
        </>} />
      {answer && !answer.only && <Off>The shop also delivers to postal codes that are not listed here.</Off>}
      {!!answer?.cities.length && <Typography variant="body2" color="text.secondary">{answer.cities.map((c) => `${c.city || 'No city'}: ${c.count}`).join(' · ')}</Typography>}
      <Answers<Postcode, Postcodes> path="postcodes" label="Postal codes" columns={COLUMNS} tabs={TABS} onAnswer={setAnswer} reload={reload} bulk={bulk} rowLabel={(p) => p.code}
        onOpen={manager ? setOpen : undefined} search="Search code, area or city" empty="No postal codes here." />
      {open === 'add' && <PlaceDialog {...dialog} />}
      {open === 'import' && <ImportDialog {...dialog} />}
      {open === 'suggest' && <SuggestDialog {...dialog} />}
      {open && typeof open === 'object' && <PlaceDialog start={open} {...dialog} />}
    </Stack>
  );
}
