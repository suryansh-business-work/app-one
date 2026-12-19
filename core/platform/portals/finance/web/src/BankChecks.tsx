/**
 * Bank account checks: accounts of payees nobody checked yet, and every check made. A person sends a small transfer or
 * asks the bank, then records the name the bank holds; the server says how well it matches the name on the account.
 */
import { Card, formatDateTime, formatMoney, FormDialog, FormSelect, FormText, notifySuccess, RevealNumber, SectionHeader, StatusChip, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { accountNumber } from './api.ts';
import { attempt, Loaded, ReadOnlyNote, Rows, Status, Tiles, useManager, type Cell } from './common.tsx';
import { askBank, bankChecksPath, checkAccount, type BankCheck, type BankChecks as Answer, type WaitingAccount } from './desk.ts';
import { methodName } from './methods.ts';
import { accountCheckSchema } from './schemas.ts';

const WAITING: Array<Cell<WaitingAccount>> = [
  { label: 'Payee', value: (a) => a.payee },
  { label: 'Name on the account', value: (a) => a.holder || '—' },
  { label: 'Account', value: (a) => a.account || '—' },
  { label: 'Paid by', value: (a) => methodName(a.method) },
  { label: 'Asked for', value: (a) => formatMoney(a.amount), align: 'right' },
];
const near = (match: number) => (match >= 80 ? 'good' : match >= 60 ? 'warn' : 'bad');
const CHECKS: Array<Cell<BankCheck>> = [
  { label: 'When', value: (c) => formatDateTime(c.at) },
  { label: 'Payee', value: (c) => c.payee || '—' },
  { label: 'Account', value: (c) => c.account || '—' },
  { label: 'Result', value: (c) => <Status value={c.outcome} /> },
  { label: 'Name at the bank', value: (c) => (c.registeredName ? <>{c.registeredName} <StatusChip label={`${c.match}% match`} tone={near(c.match)} /></> : '—') },
  { label: 'Reference and note', value: (c) => [c.reference, c.note].filter(Boolean).join(' · ') || '—' },
  { label: 'By', value: (c) => c.by },
];

export function BankChecks({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const answer = useApi<Answer>(bankChecksPath(org.slug));
  const [checking, setChecking] = useState<WaitingAccount | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Is this account really the payee's? Check it before the first money goes there." />
      {!manager && <ReadOnlyNote />}
      <Loaded from={answer}>
        {(d) => (
          <>
            <Tiles items={[['Not checked yet', d.waiting.length], ['Checked', d.checks.filter((c) => c.outcome === 'verified').length], ['Did not pass', d.checks.filter((c) => c.outcome === 'failed').length]]} />
            <Card title="To check">
              <Rows label="To check" rows={d.waiting} columns={WAITING} keyOf={(a) => a.withdrawal} empty="Every account that waits for money is checked."
                action={(a) => manager && (
                  <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                    {d.byBank && <Button size="small" color="inherit" aria-label={`Ask the bank about ${a.payee}`} onClick={() => void attempt(() => askBank(org.slug, a.withdrawal), 'The bank is asked. Its answer shows here by itself.', answer.reload)}>Ask the bank</Button>}
                    <Button size="small" aria-label={`Check the account of ${a.payee}`} onClick={() => setChecking(a)}>Check</Button>
                  </Stack>
                )} />
            </Card>
            <Card title="Checks made"><Rows label="Checks made" rows={d.checks} columns={CHECKS} keyOf={(c) => c.id} empty="No account was checked yet." /></Card>
          </>
        )}
      </Loaded>
      {checking && (
        <CheckDialog account={checking} onClose={() => setChecking(null)} onDone={(match) => { setChecking(null); notifySuccess(match === null ? 'The account did not pass.' : `The account is checked. The names match ${match}%.`); answer.reload(); }} />
      )}
    </Stack>
  );
}

const RESULTS = [{ value: 'verified', label: 'The account is theirs' }, { value: 'failed', label: 'It is not, or the bank does not know it' }];

function CheckDialog({ account, onClose, onDone }: Readonly<{ account: WaitingAccount; onClose: () => void; onDone: (match: number | null) => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(accountCheckSchema, {
    defaultValues: { outcome: 'verified', registeredName: '', reference: '', note: '' },
    onSubmit: async (values) => {
      const { match } = await checkAccount(org.slug, account.withdrawal, values);
      onDone(values.outcome === 'verified' ? match : null);
    },
  });
  const good = form.watch('outcome') === 'verified';
  return (
    <FormDialog form={form} title={`Check the account of ${account.payee}`} description="Send a small transfer or ask the bank, then write down the name the bank shows." submitLabel="Record the check" danger={!good} onClose={onClose}>
      <Typography variant="body2" component="div">
        {account.holder || account.payee}, {methodName(account.method)}: {account.method === 'upi' ? account.account : <RevealNumber masked={account.account ?? ''} reveal={() => accountNumber(org.slug, 'withdrawals', account.withdrawal)} />}
      </Typography>
      <FormSelect name="outcome" label="Result" options={RESULTS} />
      {good && <FormText name="registeredName" label="Name at the bank" />}
      <FormText name="reference" label="Bank reference" hint="Of the test transfer, when you made one." />
      <FormText name="note" label={good ? 'Note' : 'What is wrong'} hint={good ? 'Needed when the names are far apart.' : undefined} multiline minRows={2} />
    </FormDialog>
  );
}
