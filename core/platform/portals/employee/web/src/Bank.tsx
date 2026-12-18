/**
 * Bank account: the salary account on my HR record, and asking HR to change it. A change needs proof (a cancelled
 * cheque or the first page of the passbook) and waits for HR; one change waits at a time.
 */
import { Card, check, FormDialog, type FileValue, formatDateTime, KeyValues, ScrollBox, SectionHeader, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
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
import { mePath, minePath, requestBankChange, str, withdrawBankChange, type Me, type Mine } from './api.ts';
import { Empty, Loading, NoRecord, Problem, Status } from './common.tsx';
import { FileButton } from './FileButton.tsx';
import { bankSchema } from './schemas.ts';

const masked = (n: string) => (n.length > 4 ? `••••${n.slice(-4)}` : n);

export function Bank({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const me = useApi<Me>(mePath(org.slug));
  const changes = useApi<Mine>(minePath(org.slug, 'bank-changes'));
  const [asking, setAsking] = useState(false);
  const [withdrawing, setWithdrawing] = useState<PortalRecord | null>(null);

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
          <ScrollBox label="Changes you asked for">
            <Table size="small" aria-label="Changes you asked for">
              <TableHead>
                <TableRow>
                  <TableCell>Asked on</TableCell>
                  <TableCell>Account</TableCell>
                  <TableCell>IFSC</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell />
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
                    <TableCell align="right">
                      {c.values.status === 'pending' && <Button size="small" color="inherit" onClick={() => setWithdrawing(c)}>Withdraw</Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        )}
      </Card>
      {withdrawing && (
        <FormDialog
          title="Withdraw this change?"
          description="Your salary stays in the account you have now, and you can ask for another change."
          submitLabel="Withdraw"
          busyLabel="Withdrawing…"
          danger
          onClose={() => setWithdrawing(null)}
          onSubmit={async () => {
            await withdrawBankChange(org.slug, withdrawing.id);
            setWithdrawing(null);
            changes.reload();
          }}
        >
          <span />
        </FormDialog>
      )}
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

type Draft = { accountName: string; accountNumber: string; confirmNumber: string; ifsc: string; bankName: string; reason: string };

export function BankChangeDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<Draft>({ accountName: '', accountNumber: '', confirmNumber: '', ifsc: '', bankName: '', reason: '' });
  const [proof, setProof] = useState<FileValue | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((old) => ({ ...old, [key]: e.target.value }));
  const field = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key]} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );

  return (
    <FormDialog
      title="Change salary account"
      description="HR checks the proof before your salary goes to the new account."
      submitLabel="Send to HR"
      busyLabel="Sending…"
      disabled={uploading}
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
      {field('confirmNumber', 'Account number again', { autoComplete: 'off', slotProps: { htmlInput: { inputMode: 'numeric', onPaste: (e: { preventDefault: () => void }) => e.preventDefault() } } })}
      {field('ifsc', 'IFSC')}
      {field('bankName', 'Bank')}
      {field('reason', 'Why it changes', { multiline: true, minRows: 2 })}
      <FileButton
        label="Proof"
        empty="Upload proof (image or PDF)"
        target={{ module: 'bank-changes', field: 'proof' }}
        value={proof}
        onChange={setProof}
        onBusy={setUploading}
        error={errors.proof}
      />
    </FormDialog>
  );
}
