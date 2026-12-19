/**
 * Payees and cycles: everyone who asked for money or got it, with what they asked for, what is approved and what was
 * paid, all their requests together, and the day their money goes out. Each payee may have a cycle of their own.
 */
import { Card, DetailDrawer, formatDate, formatMoney, FormDialog, KeyValues, notifySuccess, PanelSection, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { Empty, Loaded, ReadOnlyNote, Rows, Status, Tiles, useManager, type Cell } from './common.tsx';
import { payeesPath, saveCycle, type Payee, type PayeeItem, type Payees as Answer } from './desk.ts';
import { Field } from './Field.tsx';
import { methodName } from './methods.ts';

const CYCLES = [
  { value: 'default', label: 'As their kind of payee' }, { value: 'immediate', label: 'As soon as approved' }, { value: 'weekly', label: 'Weekly' }, { value: 'month-end', label: 'At month end' },
];
const DAYS = [
  { value: 'mon', label: 'Monday' }, { value: 'tue', label: 'Tuesday' }, { value: 'wed', label: 'Wednesday' }, { value: 'thu', label: 'Thursday' }, { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' }, { value: 'sun', label: 'Sunday' },
];
const nameIn = (options: ReadonlyArray<{ value: string; label: string }>, value: string) => options.find((o) => o.value === value)?.label ?? value;

/** "Weekly, on Friday". */
export const cycleText = (p: Pick<Payee, 'cycle' | 'day'>): string => [nameIn(CYCLES, p.cycle), p.day && `on ${nameIn(DAYS, p.day)}`].filter(Boolean).join(', ');

const money = (label: string, key: 'asked' | 'toPay' | 'paid' | 'balance'): Cell<Payee> => ({ label, value: (p) => formatMoney(p[key]), align: 'right' });
const COLUMNS: Array<Cell<Payee>> = [
  { label: 'Payee', value: (p) => p.name },
  { label: 'Account', value: (p) => (p.account ? <StatusChip label={p.account.verified ? 'Checked' : 'Not checked'} tone={p.account.verified ? 'good' : 'warn'} /> : '—') },
  { label: 'Cycle', value: cycleText },
  { label: 'Next payout', value: (p) => formatDate(p.next) },
  money('Asked for', 'asked'), money('To pay', 'toPay'), money('Paid so far', 'paid'),
];
const ITEMS: Array<Cell<PayeeItem>> = [
  { label: 'Asked on', value: (i) => formatDate(i.day) },
  { label: 'What', value: (i) => i.what || (i.module === 'withdrawals' ? 'Withdrawal' : 'Payment release') },
  { label: 'Status', value: (i) => <Status value={i.status} /> },
  { label: 'Pay on', value: (i) => (i.dueOn ? formatDate(i.dueOn) : '—') },
  { label: 'Amount', value: (i) => formatMoney(i.amount), align: 'right' },
];

export function Payees({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const payees = useApi<Answer>(payeesPath(org.slug));
  const [open, setOpen] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [changing, setChanging] = useState<Payee | null>(null);
  const chosen = payees.data?.rows.find((p) => p.key === open);
  const has = (p: Payee) => `${p.name} ${p.email} ${p.kind}`.toLowerCase().includes(words.trim().toLowerCase());
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Withdrawals and payment releases together, by who they are for, and when each payee is paid." />
      {!manager && <ReadOnlyNote />}
      <Loaded from={payees}>
        {(d) => (
          <>
            <Tiles items={[['Asked for', formatMoney(d.totals.asked), 'Waits for a decision'], ['To pay', formatMoney(d.totals.toPay), 'Approved, not paid yet'], ['Paid so far', formatMoney(d.totals.paid)]]} />
            <Card title="Payees" action={<TextField label="Find a payee" size="small" value={words} onChange={(e) => setWords(e.target.value)} />}>
              <Rows label="Payees" rows={d.rows.filter(has)} columns={COLUMNS} keyOf={(p) => p.key} empty={words ? 'Nobody matches.' : 'Nobody asked for money yet.'}
                action={(p) => <Button size="small" color="inherit" aria-label={`Open ${p.name}`} onClick={() => setOpen(p.key)}>Open</Button>} />
            </Card>
          </>
        )}
      </Loaded>
      {chosen && (
        <DetailDrawer open width="md" onClose={() => setOpen(null)} title={chosen.name} subtitle={chosen.email} footer={manager && <Button size="small" variant="contained" color="inherit" onClick={() => setChanging(chosen)}>Change the cycle</Button>}>
          <KeyValues items={[
            ['Still to get', formatMoney(chosen.balance)], ['Paid so far', formatMoney(chosen.paid)], ['Type', chosen.kind], ['Cycle', cycleText(chosen)], ['Next payout', formatDate(chosen.next)],
          ]} />
          <PanelSection title="Account">
            {chosen.account
              ? <KeyValues items={[['Name on the account', chosen.account.holder], ['Account', chosen.account.account], ['Paid by', methodName(chosen.account.method)], ['Checked', chosen.account.verified ? 'Yes' : 'Not yet']]} />
              : <Empty>No account is known. It comes with their first withdrawal.</Empty>}
          </PanelSection>
          <PanelSection title="All their requests"><Rows label="All their requests" rows={chosen.items} columns={ITEMS} keyOf={(i) => i.id} empty="" /></PanelSection>
        </DetailDrawer>
      )}
      {changing && <CycleDialog payee={changing} onClose={() => setChanging(null)} onDone={() => { setChanging(null); notifySuccess('The payout cycle is changed.'); payees.reload(); }} />}
    </Stack>
  );
}

function CycleDialog({ payee, onClose, onDone }: Readonly<{ payee: Payee; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ cycle: payee.cycle, day: payee.day || 'fri', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Payout cycle of ${payee.name}`} description="Requests approved from now on are due by it. Those approved already keep their day." onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        if (!draft.note.trim()) return { fields: { note: 'Say why.' } };
        await saveCycle(org.slug, { payee: payee.key, cycle: draft.cycle, day: draft.cycle === 'weekly' ? draft.day : '', note: draft.note.trim() });
        onDone();
      }}
    >
      <Field label="Paid" value={draft.cycle} options={CYCLES} onChange={(cycle) => setDraft((d) => ({ ...d, cycle }))} error={errors.cycle} />
      {draft.cycle === 'weekly' && <Field label="On" value={draft.day} options={DAYS} onChange={(day) => setDraft((d) => ({ ...d, day }))} error={errors.day} />}
      <Field label="Reason" value={draft.note} onChange={(note) => setDraft((d) => ({ ...d, note }))} error={errors.note} help="It is kept in the change history." />
    </FormDialog>
  );
}
