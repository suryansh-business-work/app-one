/**
 * Import leads from a CSV: upload, match each lead field to a column (matched automatically by name), then import.
 * Rows that repeat a lead's phone, email or website are skipped; every other failure is reported by row number.
 */
import { Card, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { fieldsPath, importLeads, type FieldsAnswer, type ImportAnswer } from './api.ts';
import { normalise, parseCsv } from './csv.ts';

export const MAX_ROWS = 2000;

/** The lead fields a column can fill, in the order the map step lists them. */
export const IMPORT_FIELDS: Array<{ key: string; label: string; required?: boolean }> = [
  { key: 'name', label: 'Name', required: true }, { key: 'company', label: 'Company' }, { key: 'leadType', label: 'Lead type' },
  { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' }, { key: 'whatsapp', label: 'WhatsApp' }, { key: 'website', label: 'Website' },
  { key: 'socialProfile', label: 'Social profile' }, { key: 'city', label: 'City' }, { key: 'area', label: 'Area' }, { key: 'pipelineStage', label: 'Stage' },
  { key: 'priority', label: 'Priority' }, { key: 'leadSource', label: 'Source' }, { key: 'owner', label: 'Owner' }, { key: 'nextFollowUp', label: 'Next follow-up' },
  { key: 'value', label: 'Value' }, { key: 'tags', label: 'Tags' }, { key: 'notes', label: 'Notes' },
];

/** Field key → the column whose header matches its key or label (ignoring case, spaces and punctuation). */
export function autoMatch(headers: string[], fields: Array<{ key: string; label: string }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const want = [normalise(f.key.replace(/^custom\./, '')), normalise(f.label)];
    const hit = headers.find((h) => want.includes(normalise(h)));
    if (hit) out[f.key] = hit;
  }
  return out;
}

/** The rows as `{ fieldKey: cell }`, by the chosen columns. */
export function mapRows(rows: string[][], headers: string[], mapping: Record<string, string>): Array<Record<string, string>> {
  return rows.map((r) => {
    const out: Record<string, string> = {};
    for (const [key, column] of Object.entries(mapping)) {
      const i = headers.indexOf(column);
      if (column && i >= 0) out[key] = (r[i] ?? '').trim();
    }
    return out;
  });
}

type Parsed = { name: string; headers: string[]; rows: string[][] };

export function Import({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const custom = useApi<FieldsAnswer>(fieldsPath(org.slug));
  const fields = [
    ...IMPORT_FIELDS,
    ...(custom.data?.fields ?? []).filter((f) => f.active).map((f) => ({ key: `custom.${f.key}`, label: f.label, required: false })),
  ];
  const [file, setFile] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportAnswer | null>(null);

  const load = async (f: File | undefined) => {
    if (!f) return;
    setProblem(null);
    setResult(null);
    const all = parseCsv(await f.text());
    const headers = (all[0] ?? []).map((h) => h.trim());
    const rows = all.slice(1);
    if (headers.length === 0 || rows.length === 0) return setProblem('The file has no rows to import.');
    if (rows.length > MAX_ROWS) return setProblem(`This file has ${rows.length} rows — split it into files of up to ${MAX_ROWS}.`);
    setFile({ name: f.name, headers, rows });
    setMapping(autoMatch(headers, fields));
  };

  const run = async () => {
    if (!file) return;
    if (!mapping.name) return setProblem('Match the Name field to a column.');
    setProblem(null);
    setBusy(true);
    try {
      setResult(await importLeads(org.slug, mapRows(file.rows, file.headers, mapping)));
      setFile(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={`Add many leads at once from a CSV file (up to ${MAX_ROWS} rows). Duplicates of leads you already have are skipped.`} />
      {problem && <Alert severity="error">{problem}</Alert>}
      {!file && (
        <Card title="Upload">
          <Button component="label" variant="outlined" color="inherit">
            Choose CSV file
            <input hidden type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => void load(e.target.files?.[0])} />
          </Button>
        </Card>
      )}
      {file && (
        <Card title={`Match columns · ${file.name} · ${file.rows.length} rows`}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Match each lead field to a column from your file. Fields left on “Skip” stay empty.
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
            {fields.map((f) => (
              <TextField
                key={f.key}
                select
                size="small"
                label={f.required ? `${f.label} (required)` : f.label}
                value={mapping[f.key] ?? ''}
                onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))}
              >
                <MenuItem value="">Skip</MenuItem>
                {file.headers.map((h) => <MenuItem key={h} value={h}>{h}</MenuItem>)}
              </TextField>
            ))}
          </Box>
          <Stack direction="row" sx={{ gap: 1, mt: 2 }}>
            <Button variant="contained" color="inherit" disabled={busy} onClick={() => void run()}>{busy ? 'Importing…' : `Import ${file.rows.length} rows`}</Button>
            <Button color="inherit" onClick={() => setFile(null)}>Choose another file</Button>
          </Stack>
        </Card>
      )}
      {result && (
        <Card title="Result">
          <Alert severity={result.failed ? 'warning' : 'success'}>Imported {result.inserted} of {result.total} rows</Alert>
          {result.errors.length > 0 && (
            <Table size="small" aria-label="Rows not imported" sx={{ mt: 1 }}>
              <TableHead>
                <TableRow><TableCell>Row</TableCell><TableCell>Problem</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {result.errors.map((e) => <TableRow key={e.row}><TableCell>{e.row}</TableCell><TableCell>{e.message}</TableCell></TableRow>)}
              </TableBody>
            </Table>
          )}
        </Card>
      )}
    </Stack>
  );
}
