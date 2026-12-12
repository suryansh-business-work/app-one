/**
 * Bank account: the salary account on my HR record, and asking HR to change it. A change needs proof (a cancelled
 * cheque or the first page of the passbook) and waits for HR; one change waits at a time.
 */
import { Card, check, FormDialog, type FileValue, formatDateTime, KeyValues, SectionHeader, uploadFile, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { mePath, minePath, requestBankChange, str, type Me, type Mine } from './api.ts';
import { Empty, Loading, NoRecord, Problem, Status } from './common.tsx';
import { bankSchema } from './schemas.ts';

const masked = (n: string) => (n.length > 4 ? `••••${n.slice(-4)}` : n);

export function Bank({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const me = useApi<Me>(mePath(org.slug));
  const changes = useApi<Mine>(minePath(org.slug, 'bank-changes'));
  const [asking, setAsking] = useState(false);

  if (me.loading && !me.data) return <Loading />;
  if (me.error && !me.data) return <Problem error={me.error} retry={me.reload} />;
  const profile = me.data?.profile;
  if (!profile) return <Stack spacing={2}><SectionHeader title={title} /><NoRecord /></Stack>;
  const v = profile.values;
  const history = changes.data?.items ?? [];
  const waiting = history.some((c) => c.values.status === 'pending');
  const exited = v.status === 'exited';

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Your salary is paid into this account. Nothing changes until HR approves a new one."
        actions={<Button variant="contained" color="inherit" disabled={waiting || exited} onClick={() => setAsking(true)}>Change account</Button>}
      />
      {waiting && <Alert severity="info">You already have a bank change waiting for HR.</Alert>}
      {exited && <Alert severity="info">Your employment has ended, so your bank details are read-only.</Alert>}
      <Card title="Salary account">
        {str(v.bankAccountMasked) || str(v.ifsc) ? (
          <KeyValues items={[['Account holder', str(v.bankAccountName)], ['Account', str(v.bankAccountMasked)], ['IFSC', str(v.ifsc)], ['Bank', str(v.bankName)]]} />
        ) : <Empty>HR has no salary account for you yet.</Empty>}
      </Card>
      <Card title="Changes you asked for">
        {changes.error && <Problem error={changes.error} retry={changes.reload} />}
        {history.length === 0 ? <Empty>No changes yet.</Empty> : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Asked on</TableCell>
                <TableCell>Account</TableCell>
                <TableCell>IFSC</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {history.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>{formatDateTime(c.createdAt)}</TableCell>
                  <TableCell>{str(c.values.accountName)} · {masked(str(c.values.accountNumber))}</TableCell>
                  <TableCell>{str(c.values.ifsc)}</TableCell>
                  <TableCell>
                    <Status value={c.values.status} rejected="Rejected" />
                    {str(c.values.hrNote) && <Typography variant="caption" color="text.secondary" component="div">HR: {str(c.values.hrNote)}</Typography>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {asking && (
        <BankChangeDialog
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            changes.reload();
          }}
        />
      )}
    </Stack>
  );
}

type Draft = { accountName: string; accountNumber: string; ifsc: string; bankName: string; reason: string };

export function BankChangeDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<Draft>({ accountName: '', accountNumber: '', ifsc: '', bankName: '', reason: '' });
  const [proof, setProof] = useState<FileValue | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((old) => ({ ...old, [key]: e.target.value }));
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setErrors((e) => ({ ...e, proof: '' }));
    if (!(file.type.startsWith('image/') || file.type === 'application/pdf')) {
      setErrors((e) => ({ ...e, proof: 'Upload the proof as an image or a PDF' }));
      return;
    }
    setProgress(0);
    try {
      setProof(await uploadFile(org.slug, file, { module: 'bank-changes', field: 'proof' }, setProgress));
    } catch (error) {
      setErrors((e) => ({ ...e, proof: error instanceof Error ? error.message : 'The upload failed' }));
    } finally {
      setProgress(null);
    }
  };

  return (
    <FormDialog
      title="Change salary account"
      description="HR checks the proof before your salary goes to the new account."
      submitLabel="Send to HR"
      busyLabel="Sending…"
      disabled={progress !== null}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(bankSchema, draft);
        const fields: Record<string, string> = checked.ok ? {} : { ...checked.errors };
        if (!proof) fields.proof = 'Upload a cancelled cheque or the first page of your passbook';
        if (!checked.ok || !proof) return { fields };
        setErrors({});
        await requestBankChange(org.slug, { ...checked.value, proof });
        onDone();
      }}
    >
      {field('accountName', 'Name on the account')}
      {field('accountNumber', 'Account number', { slotProps: { htmlInput: { inputMode: 'numeric' } } })}
      {field('ifsc', 'IFSC')}
      {field('bankName', 'Bank')}
      {field('reason', 'Why it changes', { multiline: true, minRows: 2 })}
      <Stack spacing={0.5}>
        <Button component="label" variant="outlined" color="inherit">
          {proof ? `Proof: ${proof.name}` : 'Upload proof (image or PDF)'}
          <input hidden type="file" accept="image/*,application/pdf" aria-label="Proof" onChange={(e) => void upload(e.target.files?.[0])} />
        </Button>
        {progress !== null && <LinearProgress variant="determinate" value={progress * 100} />}
        {errors.proof && <Typography variant="caption" color="error">{errors.proof}</Typography>}
      </Stack>
    </FormDialog>
  );
}
