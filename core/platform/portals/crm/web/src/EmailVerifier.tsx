/**
 * Email verifier: check one address, or a CSV of them, for format, a mail server on the domain, disposable and
 * role addresses and common typos. Every check is kept in the history (Email checks).
 */
import { Card, formatDateTime, listQuery, moduleApi, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { str, verifyEmails } from './api.ts';
import { parseCsv } from './csv.ts';
import { Empty, Loading, Problem } from './common.tsx';
import { emailSchema } from './schemas.ts';

export const MAX_BULK = 5000;
const CHUNK = 200;

const STATUS: Record<string, { label: string; tone: Tone; meaning: string }> = {
  valid: { label: 'Verified', tone: 'good', meaning: 'The format is right and the domain takes mail.' },
  risky: { label: 'Risky', tone: 'warn', meaning: 'It may work, but it is a role or disposable address.' },
  invalid: { label: 'Invalid', tone: 'bad', meaning: 'The format is wrong or the domain takes no mail.' },
  unknown: { label: 'Unknown', tone: 'neutral', meaning: 'The domain could not be checked just now.' },
};

/** The email column of a CSV: the first header that looks like "email" / "e-mail"; the addresses under it. */
export function emailsFromCsv(text: string): { emails: string[]; error: string | null } {
  const rows = parseCsv(text);
  const header = rows[0] ?? [];
  const col = header.findIndex((h) => /e-?mail/i.test(h));
  if (col < 0) return { emails: [], error: 'No email column found. Name a column "email".' };
  const emails = [...new Set(rows.slice(1).map((r) => (r[col] ?? '').trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) return { emails, error: 'The email column is empty.' };
  if (emails.length > MAX_BULK) return { emails: [], error: `Check at most ${MAX_BULK} emails at a time.` };
  return { emails, error: null };
}

type List = { items: PortalRecord[]; total: number };

export function EmailVerifier({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const history = useApi<List>(withQuery(moduleApi(org.slug, 'email-checks'), listQuery({ sort: { field: 'createdAt', dir: 'desc' }, pageSize: 50 })));
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PortalRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [bulk, setBulk] = useState<{ done: number; total: number; error: string | null } | null>(null);

  const one = async () => {
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email address');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const answer = await verifyEmails(org.slug, [parsed.data], 'single');
      setResult(answer.results[0] ?? null);
      history.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The check failed');
    } finally {
      setBusy(false);
    }
  };

  const many = async (file: File | undefined) => {
    if (!file) return;
    const { emails, error: problem } = emailsFromCsv(await file.text());
    if (problem) {
      setBulk({ done: 0, total: 0, error: problem });
      return;
    }
    setBulk({ done: 0, total: emails.length, error: null });
    for (let i = 0; i < emails.length; i += CHUNK) {
      try {
        await verifyEmails(org.slug, emails.slice(i, i + CHUNK), 'bulk');
        setBulk({ done: Math.min(emails.length, i + CHUNK), total: emails.length, error: null });
      } catch (e) {
        setBulk({ done: i, total: emails.length, error: e instanceof Error ? e.message : 'The check failed' });
        break;
      }
    }
    history.reload();
  };

  const status = result ? STATUS[str(result.values.status)] : undefined;
  const items = history.data?.items ?? [];
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Check addresses before you write to them. Nothing is sent to the address." />
      <Card title="Check one email">
        <Stack direction="row" sx={{ gap: 1, alignItems: 'flex-start', flexWrap: 'wrap' }} component="form" onSubmit={(e) => { e.preventDefault(); void one(); }}>
          <TextField size="small" label="Email" value={email} onChange={(e) => setEmail(e.target.value)} error={Boolean(error)} helperText={error} sx={{ minWidth: 280 }} />
          <Button type="submit" variant="contained" color="inherit" disabled={busy}>{busy ? 'Checking…' : 'Check'}</Button>
        </Stack>
        {result && status && (
          <Stack spacing={0.5} sx={{ mt: 1.5 }} aria-label="Result">
            <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
              <StatusChip label={status.label} tone={status.tone} />
              <Typography variant="body2">{status.meaning}</Typography>
            </Stack>
            {str(result.values.suggestion) && <Typography variant="body2">Did you mean {str(result.values.suggestion)}?</Typography>}
            <Typography variant="caption" color="text.secondary">
              {[result.values.disposable === true && 'Disposable address', result.values.roleAccount === true && 'Role address (like info@)', result.values.hasMailServer === false && 'No mail server'].filter(Boolean).join(' · ')}
            </Typography>
          </Stack>
        )}
      </Card>
      <Card title="Bulk check from CSV">
        <Stack spacing={1}>
          <Typography variant="body2" color="text.secondary">Upload a CSV with a column named “email”. Up to {MAX_BULK} addresses.</Typography>
          <Button component="label" variant="outlined" color="inherit" sx={{ alignSelf: 'flex-start' }}>
            Upload CSV
            <input hidden type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => void many(e.target.files?.[0])} />
          </Button>
          {bulk?.error && <Alert severity="error">{bulk.error}</Alert>}
          {bulk && !bulk.error && <Typography variant="body2">Checked {bulk.done} of {bulk.total}.</Typography>}
        </Stack>
      </Card>
      <Card title="Verification history">
        {history.error && !history.data && <Problem error={history.error} retry={history.reload} />}
        {history.loading && !history.data && <Loading />}
        {history.data && items.length === 0 && <Empty>No emails checked yet. Check one above or upload a CSV.</Empty>}
        {items.length > 0 && (
          <Table size="small" aria-label="Verification history">
            <TableHead>
              <TableRow>
                <TableCell>Email</TableCell>
                <TableCell>Result</TableCell>
                <TableCell>Checked</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((r) => {
                const s = STATUS[str(r.values.status)];
                return (
                  <TableRow key={r.id}>
                    <TableCell>{str(r.values.email)}</TableCell>
                    <TableCell>{s ? <StatusChip label={s.label} tone={s.tone} /> : str(r.values.status)}</TableCell>
                    <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </Stack>
  );
}
