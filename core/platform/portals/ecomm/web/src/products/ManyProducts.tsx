/** Changes to many products at once: filing the chosen ones and giving them a parcel size, and parcel sizes from a CSV file. */
import { FieldInput, FormDialog, notifySuccess, request, ScrollBox, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { isCount, type BulkResult, type ParcelResult } from '../api.ts';
import { Field, Row, useShop, type Errors } from '../common.tsx';

/** The refusals of a change to many products, in one sentence; '' when all worked. */
export function refusals(results: readonly BulkResult[]): string {
  const failed = results.filter((r) => !r.ok);
  return failed.length ? `${failed.length} not changed. ${[...new Set(failed.map((r) => r.error))].join(' ')}` : '';
}

export const PARCEL = [['weight', 'Weight (g)'], ['length', 'Length (cm)'], ['width', 'Width (cm)'], ['height', 'Height (cm)']] as const;
const REFS = ['category', 'brand'];

/** Files the chosen products under a category or brand and gives every variant of them a parcel. What is left empty stays. */
export function FileProducts({ ids, onSaved, onClose }: Readonly<{ ids: string[]; onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const fields = usePortal().definition.modules.find((m) => m.id === 'products')!.fields.filter((f) => REFS.includes(f.key));
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const of = (key: string) => (values[key] ?? '').trim();
  const set = (key: string) => (value: unknown) => setValues((now) => ({ ...now, [key]: String(value) }));

  const submit = async () => {
    const found = Object.fromEntries(PARCEL.filter(([key]) => of(key) && !isCount(of(key))).map(([key]) => [key, 'Enter a whole number.']));
    setErrors(found);
    if (Object.keys(found).length) return;
    const parcel = Object.fromEntries(PARCEL.filter(([key]) => of(key)).map(([key]) => [key, Number(of(key))]));
    const refs = Object.fromEntries(REFS.filter(of).map((key) => [key, of(key)]));
    const { results } = await request<{ results: BulkResult[] }>(`${api}/products/bulk`, { method: 'POST', body: { ids, ...refs, parcel } });
    onSaved();
    const problem = refusals(results);
    if (problem) throw new Error(problem);
    notifySuccess(`Changed: ${results.length}`);
    onClose();
  };

  return (
    <FormDialog title={`Change ${ids.length} ${ids.length === 1 ? 'product' : 'products'}`} description="What you leave empty stays as it is." submitLabel="Change them" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      {fields.map((f) => <FieldInput key={f.key} field={{ ...f, required: true }} value={of(f.key)} onChange={set(f.key)} error={errors[f.key]} />)}
      <Typography variant="subtitle2">The parcel of every variant</Typography>
      <Row>{PARCEL.map(([key, label]) => <Field key={key} label={label} value={values[key] ?? ''} onChange={set(key)} error={errors[key]} />)}</Row>
    </FormDialog>
  );
}

function Outcome({ result }: Readonly<{ result: ParcelResult }>) {
  const { changed, same, problems } = result;
  return (
    <>
      <Alert severity={problems.length ? 'warning' : 'success'}>{`Changed: ${changed}. Already so: ${same}. Left out: ${problems.length}.`}</Alert>
      {problems.length > 0 && (
        <ScrollBox label="Rows left out">
          <Table size="small" aria-label="Rows left out">
            <TableHead><TableRow><TableCell>Row</TableCell><TableCell>SKU</TableCell><TableCell>Why</TableCell></TableRow></TableHead>
            <TableBody>{problems.map((p) => <TableRow key={`${p.row}-${p.sku}`}><TableCell>{p.row}</TableCell><TableCell>{p.sku}</TableCell><TableCell>{p.problem}</TableCell></TableRow>)}</TableBody>
          </Table>
        </ScrollBox>
      )}
    </>
  );
}

/** The parcel of every variant as a CSV file: download it, fill it in, bring it back. */
export function ParcelFile({ onSaved, onClose }: Readonly<{ onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [result, setResult] = useState<ParcelResult | null>(null);
  const submit = async () => {
    setErrors({});
    setResult(await request<ParcelResult>(`${api}/parcels`, { method: 'POST', body: { csv: await file!.text() } }));
    onSaved();
  };
  return (
    <FormDialog title="Parcel sizes" submitLabel="Read the file" disabled={!file} onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}
      description="Weight and size of every variant, for shipping. Download the file, fill it in with any spreadsheet program and choose it here. An empty cell leaves what is there.">
      <Link href={`${api}/parcels`} download sx={{ alignSelf: 'flex-start' }}>Download the file</Link>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button component="label" variant="outlined" color="inherit">
          Choose a CSV file
          <input hidden type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setResult(null);
          }} />
        </Button>
        {file && <Typography variant="body2" noWrap>{file.name}</Typography>}
      </Stack>
      {errors.csv && <Typography variant="caption" color="error" role="alert">{errors.csv}</Typography>}
      {result && <Outcome result={result} />}
    </FormDialog>
  );
}
