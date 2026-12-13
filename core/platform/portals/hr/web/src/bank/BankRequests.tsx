/** Salary-account changes employees asked for: check each against its proof, then approve or decline it. */
import { Card, FormDialog, KeyValues, SectionHeader, StatusChip, check, formatDateTime, listQuery, moduleApi, useApi, withQuery, z, type RecordPage } from '@dashapp/platform-ui';
import ArrowBack from '@mui/icons-material/ArrowBack';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrPost, text, type Rec } from '../api.ts';
import { Field, Loaded, NoAccess, useHr, useParam } from '../common.tsx';
import { BANK_STATUS, BANK_TONE, label } from '../labels.ts';
import { employeesPath } from '../people/fields.tsx';
import { RevealNumber } from './Reveal.tsx';

export const bankDecisionSchema = z
  .object({ approve: z.boolean(), note: z.string().trim().max(500, 'Must be at most 500 characters') })
  .refine((v) => v.approve || v.note.length >= 3, { message: 'Say why the request is rejected', path: ['note'] })
  .transform((v) => (v.note ? { approve: v.approve, note: v.note } : { approve: v.approve }));

/** "••••1234": the last four digits of an account number (the server keeps only the masked `•••• 1234`). */
export const masked = (n: string) => (n.length > 4 ? `••••${n.slice(-4)}` : n);

const pendingFirst = (items: Rec[]) => [...items].sort((a, b) => Number(b.values.status === 'pending') - Number(a.values.status === 'pending') || b.createdAt.localeCompare(a.createdAt));

export function BankRequests({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [requestId, setRequestId] = useParam('request');
  const state = useApi<RecordPage>(canAct ? withQuery(moduleApi(org, 'bank-requests'), listQuery({ sort: { field: 'createdAt', dir: 'desc' }, pageSize: 100 })) : null);
  const open = (requestId && state.data?.items.find((r) => r.id === requestId)) || null;
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  if (open) return <Detail key={open.id} org={org} rec={open} onBack={() => setRequestId(null)} onDecided={() => { setRequestId(null); state.reload(); }} />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Salary-account changes employees asked for. Check each one against its proof before approving." />
      <Loaded state={state}>
        {(page) => page.items.length === 0 ? <Typography color="text.secondary">No salary-account changes have been asked for.</Typography> : (
          <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow>{['Employee', 'New account', 'IFSC', 'Bank', 'Status', 'Asked on'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {pendingFirst(page.items).map((r) => (
                  <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => setRequestId(r.id)}>
                    <TableCell>{text(r, 'employeeName') || text(r, 'employee')}</TableCell>
                    <TableCell>{masked(text(r, 'accountNumber'))}</TableCell>
                    <TableCell>{text(r, 'ifsc')}</TableCell>
                    <TableCell>{text(r, 'bankName')}</TableCell>
                    <TableCell><StatusChip label={label(BANK_STATUS, r.values.status)} tone={BANK_TONE[text(r, 'status')]} /></TableCell>
                    <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Paper>
        )}
      </Loaded>
    </Stack>
  );
}

function Detail({ org, rec, onBack, onDecided }: Readonly<{ org: string; rec: Rec; onBack: () => void; onDecided: () => void }>) {
  const [deciding, setDeciding] = useState<boolean | null>(null);
  const current = useApi<RecordPage>(employeesPath(org, text(rec, 'employee')));
  const onRecord = current.data?.items.find((e) => text(e, 'email') === text(rec, 'employee')) ?? null;
  const proof = text(rec, 'proofUrl');
  return (
    <Stack spacing={2}>
      <Box><Button color="inherit" startIcon={<ArrowBack />} onClick={onBack}>All bank changes</Button></Box>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <Typography variant="h1" sx={{ flexGrow: 1 }}>{text(rec, 'employeeName') || text(rec, 'employee')}</Typography>
        <StatusChip label={label(BANK_STATUS, rec.values.status)} tone={BANK_TONE[text(rec, 'status')]} />
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
        <Card title="Account asked for">
          <KeyValues items={[
            ['Name on the account', text(rec, 'accountName')], ['Account number', <RevealNumber masked={masked(text(rec, 'accountNumber'))} path={`bank-requests/${encodeURIComponent(rec.id)}/reveal`} />],
            ['IFSC', text(rec, 'ifsc')], ['Bank', text(rec, 'bankName')], ['Employee’s note', text(rec, 'reason')],
          ]} />
        </Card>
        <Card title="Account on record">
          {onRecord && text(onRecord, 'bankAccountMasked') ? (
            <KeyValues items={[
              ['Name on the account', text(onRecord, 'bankAccountName')], ['Account number', <RevealNumber masked={masked(text(onRecord, 'bankAccountMasked'))} path={`employees/${encodeURIComponent(onRecord.id)}/bank/reveal`} />],
              ['IFSC', text(onRecord, 'ifsc')], ['Bank', text(onRecord, 'bankName')],
            ]} />
          ) : <Typography variant="body2" color="text.secondary">No salary account on record yet.</Typography>}
        </Card>
      </Box>
      <Card title="Proof">
        {proof
          ? <Link href={proof} target="_blank" rel="noopener noreferrer">Open the proof <OpenInNew fontSize="inherit" /></Link>
          : <Typography variant="body2" color="text.secondary">No proof was attached.</Typography>}
      </Card>
      {text(rec, 'decidedBy') && <Alert severity="info">Decided by {text(rec, 'decidedBy')}.{text(rec, 'decisionNote') ? ` ${text(rec, 'decisionNote')}` : ''}</Alert>}
      {rec.values.status === 'pending' && (
        <Stack direction="row" spacing={1}>
          <Button variant="contained" color="inherit" onClick={() => setDeciding(true)}>Approve</Button>
          <Button variant="outlined" color="error" onClick={() => setDeciding(false)}>Decline</Button>
        </Stack>
      )}
      {deciding !== null && <BankDecisionDialog org={org} rec={rec} approve={deciding} onClose={() => setDeciding(null)} onDone={onDecided} />}
    </Stack>
  );
}

export function BankDecisionDialog({ org, rec, approve, onClose, onDone }: Readonly<{ org: string; rec: Rec; approve: boolean; onClose: () => void; onDone: () => void }>) {
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    const r = check(bankDecisionSchema, { approve, note });
    setErrors(r.errors);
    if (!r.ok) return;
    await hrPost(org, `bank-requests/${encodeURIComponent(rec.id)}/decision`, r.value);
    onDone();
  };
  return (
    <FormDialog
      title={approve ? 'Approve the new salary account' : 'Decline the salary-account change'}
      description={approve ? 'It becomes the salary account on the HR record. Check the number and IFSC against the proof first.' : 'The employee is told why and can ask again.'}
      submitLabel={approve ? 'Approve' : 'Decline'} danger={!approve} onClose={onClose} onFieldErrors={setErrors} onSubmit={save}
    >
      <Field label={approve ? 'Note (optional)' : 'Why it is declined'} value={note} onChange={setNote} error={errors.note} multiline />
    </FormDialog>
  );
}
