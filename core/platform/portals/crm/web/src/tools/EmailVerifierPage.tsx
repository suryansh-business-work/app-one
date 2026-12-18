/**
 * Tools → Email verifier (Duncit `/email-verifier`): check one address, or a CSV / Excel file of them as a background
 * job, and page through every check made in the organisation. Reacher (SMTP) answers when it is set up; otherwise the
 * check falls back to the format, the domain's mail server, disposable and role addresses and typos.
 */
import {
  ApiError, Card, createEmailStatusStore, DataTable, EmailStatusBadge, EmailStatusProvider, formatDateTime, notify, notifySuccess,
  SectionHeader, StatusChip, usePortal, usePolling, type DataColumn, type FetchRows, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { queryString } from '../research/api.ts';
import {
  asBadge, emailsFromCsv, emailStatuses, fileText, fileToBase64, listChecks, MAX_BULK, runningChecks, startBulk, verifyEmail,
  type CheckResult, type CheckRow,
} from './api.ts';

const RESULT: Record<CheckResult['status'], { label: string; tone: Tone; meaning: string }> = {
  valid: { label: 'Verified', tone: 'good', meaning: 'The mailbox exists and takes mail.' },
  risky: { label: 'Risky', tone: 'warn', meaning: 'It may bounce: a catch-all domain, a full inbox, a role or a disposable address.' },
  invalid: { label: 'Invalid', tone: 'bad', meaning: 'Mail to this address will bounce.' },
  unknown: { label: 'Unknown', tone: 'neutral', meaning: 'The mail server did not say whether the address exists.' },
};
const METHOD: Record<CheckResult['method'], string> = {
  provider: 'Checked by your email checking provider.',
  reacher: 'Checked with the mail server (SMTP).',
  dns: 'Checked the format and the domain\'s mail server; the mailbox itself was not asked. Connect an email checking provider in Integrations to check mailboxes.',
  syntax: 'The format is wrong, so nothing else was checked.',
};
const STATUS_OPTIONS = [
  { value: 'verified', label: 'Verified' }, { value: 'risky', label: 'Risky' }, { value: 'invalid', label: 'Invalid' },
  { value: 'unknown', label: 'Unknown' }, { value: 'not-checked', label: 'Not checked' },
];
const ORIGIN_OPTIONS = [{ value: 'single', label: 'Single' }, { value: 'bulk', label: 'Bulk CSV' }];

/** One flag of a check: yes, no, or "not checked" when the method could not tell. */
function Flag({ label, value, good = true }: Readonly<{ label: string; value: boolean | null | undefined; good?: boolean }>) {
  if (value === null || value === undefined) return <StatusChip label={`${label}: not checked`} tone="neutral" />;
  const ok = value === good;
  return <StatusChip label={`${label}: ${value ? 'yes' : 'no'}`} tone={ok ? 'good' : 'bad'} />;
}

export function ResultCard({ result, onUse }: Readonly<{ result: CheckResult; onUse: (email: string) => void }>) {
  const s = RESULT[result.status];
  return (
    <Alert severity={result.status === 'valid' ? 'success' : result.status === 'invalid' ? 'error' : result.status === 'risky' ? 'warning' : 'info'} aria-label="Check result">
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="subtitle2">{result.email}</Typography>
          <StatusChip label={s.label} tone={s.tone} />
        </Stack>
        <Typography variant="body2">{s.meaning} {METHOD[result.method]}</Typography>
        <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Flag label="Valid format" value={result.validFormat} />
          <Flag label="Domain accepts mail" value={result.hasMailServer} />
          <Flag label="Mailbox exists" value={result.deliverable} />
          <Flag label="Catch-all domain" value={result.catchAll} good={false} />
          <Flag label="Inbox full" value={result.fullInbox} good={false} />
          <Flag label="Disabled" value={result.disabled} good={false} />
          <Flag label="Disposable address" value={result.disposable} good={false} />
          <Flag label="Role address (info@, sales@…)" value={result.roleAccount} good={false} />
        </Stack>
        {result.suggestion && (
          <Typography variant="body2">
            <Link component="button" type="button" onClick={() => onUse(result.suggestion!)}>{`Did you mean ${result.suggestion}?`}</Link>
          </Typography>
        )}
      </Stack>
    </Alert>
  );
}

export function EmailVerifierPage({ title }: Readonly<{ title: string }>) {
  const org = usePortal().org.slug;
  const store = useMemo(() => createEmailStatusStore(
    (emails) => emailStatuses(org, emails),
    async (email) => asBadge((await verifyEmail(org, email)).result.status),
  ), [org]);
  const refetch = useRef<(() => void) | null>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [running, setRunning] = useState(0);
  const was = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const loadRunning = useCallback(async () => {
    try {
      const r = await runningChecks(org);
      setRunning(r.total);
      if (was.current > r.total) store.reset();
      // The history fills in while a bulk check runs, and once more when it ends.
      if (r.total > 0 || was.current > r.total) refetch.current?.();
      was.current = r.total;
    } catch {
      // The count is a hint; the table still loads.
    }
  }, [org, store]);
  useEffect(() => { void loadRunning(); }, [loadRunning]);
  usePolling(loadRunning, { intervalMs: 5000, enabled: running > 0 });

  const check = async (value = email) => {
    const e = value.trim();
    if (!e) return setError('Enter an email address');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return setError('Enter a valid email address');
    setError(null);
    setBusy(true);
    try {
      const answer = await verifyEmail(org, e);
      setResult(answer.result);
      store.reset();
      refetch.current?.();
    } catch (err) {
      setError(err instanceof ApiError && err.fields.email ? err.fields.email : err instanceof Error ? err.message : 'The check failed');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    if (/\.csv$/i.test(file.name)) {
      const { error: problem } = emailsFromCsv(await fileText(file));
      if (problem) return setFileError(problem);
    } else if (!/\.(xlsx|xls)$/i.test(file.name)) {
      return setFileError('Upload a CSV or Excel file.');
    }
    setUploading(true);
    try {
      const answer = await startBulk(org, file.name, await fileToBase64(file));
      notifySuccess(`Checking ${answer.count} emails. Follow the progress in the header.`);
      await loadRunning();
      setRunning((n) => Math.max(n, 1));
      was.current = Math.max(was.current, 1);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'The upload failed');
      notify('The bulk check did not start.', 'error');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const fetchRows = useCallback<FetchRows<CheckRow>>((q, signal) => listChecks(org, queryString(q), signal), [org]);
  const columns = useMemo<DataColumn<CheckRow>[]>(() => [
    {
      field: 'email', header: 'Email', sortable: true, filterable: true, hideable: false, minWidth: 220,
      render: (r) => (
        <Stack>
          <Typography variant="body2">{r.email}</Typography>
          {r.suggestion && <Typography variant="caption" color="text.secondary">{`Did you mean ${r.suggestion}?`}</Typography>}
        </Stack>
      ),
    },
    { field: 'status', header: 'Status', type: 'enum', options: STATUS_OPTIONS, sortable: true, filterable: true, render: (r) => <EmailStatusBadge email={r.email} />, value: (r) => r.status },
    { field: 'origin', header: 'Source', type: 'enum', options: ORIGIN_OPTIONS, sortable: true, filterable: true, render: (r) => (r.origin === 'bulk' ? 'Bulk CSV' : 'Single') },
    { field: 'checkedBy', header: 'Checked by', sortable: true, filterable: true },
    { field: 'checkedAt', header: 'Checked on', type: 'datetime', sortable: true, filterable: true, render: (r) => formatDateTime(r.checkedAt) },
  ], []);

  return (
    <EmailStatusProvider store={store}>
      <Stack spacing={2}>
        <SectionHeader title={title} description="Check whether an address will take mail before you write to it. Every check is kept below." />
        <Card title="Check one address">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
            <TextField
              size="small" label="Email address" value={email} onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void check(); }}
              error={Boolean(error)} helperText={error ?? ' '} sx={{ flex: 1 }}
            />
            <Button variant="contained" onClick={() => void check()} disabled={busy}>{busy ? 'Checking…' : 'Check'}</Button>
          </Stack>
          {result && <ResultCard result={result} onUse={(s) => { setEmail(s); void check(s); }} />}
        </Card>
        <Card title="Check a file">
          <Stack spacing={1}>
            <Typography variant="body2" color="text.secondary">
              {`A CSV or Excel file with a column named "email", up to ${MAX_BULK} addresses. The check runs in the background; the history fills in as it goes.`}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Button variant="outlined" component="label" disabled={uploading}>
                {uploading ? 'Uploading…' : 'Upload a file'}
                <input ref={fileInput} hidden type="file" accept=".csv,.xlsx,.xls" aria-label="Email file" onChange={(e) => void upload(e.target.files?.[0])} />
              </Button>
              {running > 0 && <Typography variant="body2" role="status">{`${running} bulk ${running === 1 ? 'check is' : 'checks are'} running. The history updates when ${running === 1 ? 'it finishes' : 'they finish'}.`}</Typography>}
            </Stack>
            {fileError && <Alert severity="error">{fileError}</Alert>}
          </Stack>
        </Card>
        <DataTable<CheckRow>
          tableId="crm-email-checks"
          ariaLabel="Email checks"
          columns={columns}
          fetchRows={fetchRows}
          getRowId={(r) => r.id}
          refetchRef={refetch}
          defaultSort={{ field: 'checkedAt', dir: 'desc' }}
          searchPlaceholder="Search by email or who checked"
          emptyText="No checks yet. Check an address or upload a file."
        />
      </Stack>
    </EmailStatusProvider>
  );
}
