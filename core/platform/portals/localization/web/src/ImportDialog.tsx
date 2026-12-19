/** Brings translations in from a file: choose it, look at it, save. */
import { FormCheckbox, FormDialog, ScrollBox, t, tn, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import LinearProgress from '@mui/material/LinearProgress';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { languageName, reads, SOURCE, type ImportResult, type Language } from './api.ts';
import { readFile, sendRows, type TextFile } from './textFile.ts';

const IMPORT = y.object({ file: y.mixed<TextFile>().nullable(), approve: y.boolean().default(false) });

type Props = Readonly<{ language: Language; manages: boolean; onClose: () => void; onDone: () => void }>;

function SmallTable({ label, head, rows }: Readonly<{ label: string; head: [string, string]; rows: Array<[string | number, string]> }>) {
  return (
    <ScrollBox label={label}>
      <Table size="small" aria-label={label}>
        <TableHead><TableRow>{head.map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>{rows.map(([a, b], i) => <TableRow key={i}><TableCell>{a}</TableCell><TableCell dir="auto">{b}</TableCell></TableRow>)}</TableBody>
      </Table>
    </ScrollBox>
  );
}

export function ImportDialog({ language, manages, onClose, onDone }: Props) {
  const { org } = usePortal();
  const [done, setDone] = useState<number | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const form = useSchemaForm(IMPORT, {
    defaultValues: { file: null as TextFile | null, approve: false },
    onSubmit: async ({ approve }) => {
      if (result) { onClose(); return; }
      setDone(0);
      setResult(await sendRows(org.slug, language.code, rows, approve, setDone));
      onDone();
    },
  });
  const file = form.watch('file');
  const rows = file?.rows ?? [];

  const choose = async (picked: File) => {
    form.resetField('file');
    try {
      form.setValue('file', await readFile(org.slug, picked));
    } catch (error) {
      form.setError('file', { message: (error as Error).message });
    }
  };

  return (
    <FormDialog
      title={language.code === SOURCE ? t('Import your wording') : t('Import translations: {{language}}', { language: languageName(language) })}
      description={t('Export the texts, fill in the column “translation”, and bring the file back. Rows without a translation are left alone.')}
      submitLabel={result ? t('Done') : t('Import')}
      disabled={rows.length === 0}
      maxWidth="md"
      onClose={onClose}
      form={form}
    >
      {!result && (
        <>
          <Button component="label" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
            {t('Choose a file')}
            <input hidden type="file" accept=".csv,.xlsx,.xls,.json" aria-label={t('File with translations')} onChange={(e) => Array.from(e.target.files!).forEach((f) => void choose(f))} />
          </Button>
          {form.errors.file && <FormHelperText error role="alert" sx={{ mx: 0 }}>{form.errors.file}</FormHelperText>}
          {file && rows.length === 0 && <Alert severity="info">{t('No row of this file has a translation.')}</Alert>}
          {file?.truncated && <Alert severity="warning">{t('The file is very long: only its first part was read. Import the rest as a second file.')}</Alert>}
          {rows.length > 0 && (
            <>
              <Typography variant="body2">{tn(rows.length, '{{count}} translation found.', '{{count}} translations found.')}</Typography>
              <SmallTable label={t('First rows of the file')} head={[t('English'), t('Translation')]} rows={rows.slice(0, 5).map((r) => [r.english || r.id!, reads(r.value)])} />
              {manages && <FormCheckbox name="approve" label={t('Approve them right away')} />}
            </>
          )}
          {done !== null && <LinearProgress variant="determinate" value={(done / rows.length) * 100} aria-label={t('Importing')} />}
        </>
      )}
      {result && (
        <>
          <Alert severity={result.failed.length === 0 ? 'success' : 'warning'}>
            {t('Saved {{saved}}, unchanged {{same}}, refused {{failed}}.', { saved: result.saved, same: result.same, failed: result.failed.length })}
          </Alert>
          {result.failed.length > 0 && <SmallTable label={t('Refused rows')} head={[t('Row'), t('Why')]} rows={result.failed.slice(0, 100).map((f) => [f.row, f.error])} />}
        </>
      )}
    </FormDialog>
  );
}
