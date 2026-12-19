/**
 * The payment gateway: what goes through it and how much, what is ready to leave, what left and where it stands, and
 * what the gateway paid out to the bank. Off at first: money then moves by hand. The gateway's keys live in Integrations.
 */
import {
  Card, Form, formatDate, formatDateTime, formatMoney, FormMoney, FormSelect, FormSubmit, FormSwitch, KeyValues, notifyError, notifySuccess, errorMessage, rules, SectionHeader, useApi, useConfirm, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { Loaded, ReadOnlyNote, Rows, Status, Tiles, useManager, useTick, type Cell } from './common.tsx';
import {
  gatewayPath, readyPath, saveGateway, sendToGateway, settlementsPath, type GatewayPage, type GatewayRules, type ReadyRow, type Sending, type Sent, type Settlement,
} from './desk.ts';

const WAYS: Record<Sending, string> = { off: 'By hand', ask: 'Through the gateway, a person sends each', auto: 'Through the gateway, by itself once approved' };
const WAY_OPTIONS = Object.entries(WAYS).map(([value, label]) => ({ value, label }));
const MODULES: Record<string, string> = { refunds: 'Refund', payouts: 'Release', withdrawals: 'Withdrawal', transfers: 'Transfer', salaries: 'Salary' };
/** Who sent when nobody did. */
const ITSELF = 'finance@events';

const NEEDED = 'Enter an amount greater than 0.';
const limit = () => rules.money().max(1e10, 'At most 10,000,000,000.').when('payouts', ([payouts], amount) => (payouts === 'off' ? amount : amount.required(NEEDED).moreThan(0, NEEDED)));
export const RULES = y.object({
  refunds: y.string().oneOf(['off', 'ask', 'auto']).required(),
  payouts: y.string().oneOf(['off', 'ask', 'auto']).required(),
  payoutLimit: limit(),
  dayLimit: limit().when('payoutLimit', ([one], day) => day.test('covers', 'Not less than the limit of one payout.', (all) => (all ?? 0) >= (one ?? 0))),
  bookFees: y.boolean().required(),
});

const amountText = (amount: number) => (amount > 0 ? String(amount) : '');

function RulesForm({ page, onSaved }: Readonly<{ page: GatewayPage; onSaved: () => void }>) {
  const { org } = usePortal();
  const s = page.settings;
  const form = useSchemaForm(RULES, {
    defaultValues: { refunds: s.refunds, payouts: s.payouts, payoutLimit: amountText(s.payoutLimit), dayLimit: amountText(s.dayLimit), bookFees: s.bookFees },
    onSubmit: async (values) => {
      await saveGateway(org.slug, values);
      notifySuccess('Saved.');
      onSaved();
    },
  });
  const payouts = form.watch('payouts');
  return (
    <Form form={form} label="What goes through the gateway" sx={{ maxWidth: 560 }}>
      <FormSelect name="refunds" label="Refunds" options={WAY_OPTIONS} hint="Of payments that came in through the gateway." />
      <FormSelect name="payouts" label="Payouts" options={WAY_OPTIONS} hint="Releases, withdrawals, transfers and salaries." disabled={!page.keyed} />
      {!page.keyed && <Alert severity="info">This server has no key to send bank accounts with, so payouts go by hand.</Alert>}
      {payouts === 'auto' && <Alert severity="warning">What is approved and due then leaves your account without another click. Payouts you approved for yourself never do.</Alert>}
      {payouts !== 'off' && (
        <>
          <FormMoney name="payoutLimit" label="One payout up to" hint="Pay a larger one by hand." required />
          <FormMoney name="dayLimit" label="All payouts of a day up to" required />
        </>
      )}
      <FormSwitch name="bookFees" label="Write what the gateway keeps into the expense ledger" />
      <FormSubmit sx={{ alignSelf: 'flex-start' }}>Save</FormSubmit>
    </Form>
  );
}

const nameOf = (r: ReadyRow) => r.who ?? 'Nobody named';
const keyOf = (r: ReadyRow) => `${r.module}:${r.id}`;
const READY: Array<Cell<ReadyRow>> = [
  { label: 'What', value: (r) => MODULES[r.module] },
  { label: 'To', value: nameOf },
  { label: 'Amount', value: (r) => formatMoney(r.amount), align: 'right' },
  { label: 'Due', value: (r) => (r.dueOn ? formatDate(r.dueOn.slice(0, 10)) : '—') },
  { label: 'Stands at', value: (r) => <Status value={r.status} /> },
];

/** Sends the chosen records, one kind after the other; what stayed behind is said. */
async function sendChosen(org: string, rows: readonly ReadyRow[]): Promise<{ sent: number; why: string | undefined }> {
  let sent = 0;
  let why: string | undefined;
  for (const module of new Set(rows.map((r) => r.module))) {
    const done = await sendToGateway(org, module, rows.filter((r) => r.module === module).map((r) => r.id));
    sent += done.sent;
    why ??= done.skipped[0]?.why;
  }
  return { sent, why };
}

function Ready({ tick, onSent }: Readonly<{ tick: number; onSent: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const answer = useApi<{ rows: ReadyRow[] }>(readyPath(org.slug));
  useTick(tick, answer.reload);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const toggle = (key: string) => setChosen((before) => {
    const next = new Set(before);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const pick: Cell<ReadyRow> = {
    label: 'Send',
    value: (r) => r.why ?? <Checkbox size="small" checked={chosen.has(keyOf(r))} onChange={() => toggle(keyOf(r))} slotProps={{ input: { 'aria-label': `Send to ${nameOf(r)}, ${formatMoney(r.amount)}` } }} />,
  };
  const send = async (rows: readonly ReadyRow[]) => {
    const total = formatMoney(rows.reduce((sum, r) => sum + Number(r.amount), 0));
    const yes = await confirm({ title: `Send ${total}?`, message: `${rows.length} going out through the gateway. This cannot be taken back.`, confirmLabel: 'Send' });
    if (!yes) return;
    setBusy(true);
    try {
      const { sent, why } = await sendChosen(org.slug, rows);
      notifySuccess([`${sent} on the way.`, why && `${rows.length - sent} stayed: ${why}`].filter(Boolean).join(' '));
    } catch (error) {
      notifyError(errorMessage(error));
    }
    setBusy(false);
    setChosen(new Set());
    onSent();
  };
  return (
    <Card title="Ready to send">
      <Loaded from={answer}>
        {({ rows }) => {
          const picked = rows.filter((r) => !r.why && chosen.has(keyOf(r)));
          return (
            <Stack spacing={1}>
              <Rows label="Ready to send" rows={rows} columns={[...READY, pick]} keyOf={keyOf} empty="Nothing approved waits for the gateway." />
              {rows.some((r) => !r.why) && (
                <Button variant="contained" color="inherit" sx={{ alignSelf: 'flex-start' }} disabled={busy || picked.length === 0} onClick={() => void send(picked)}>{`Send chosen (${picked.length})`}</Button>
              )}
            </Stack>
          );
        }}
      </Loaded>
    </Card>
  );
}

const SENT: Array<Cell<Sent>> = [
  { label: 'When', value: (s) => formatDateTime(s.at) },
  { label: 'What', value: (s) => (s.kind === 'account-check' ? 'Account check' : MODULES[s.module]) },
  { label: 'To', value: (s) => s.who || '—' },
  { label: 'Amount', value: (s) => (s.kind === 'account-check' ? '—' : formatMoney(s.amount)), align: 'right' },
  { label: 'Stands at', value: (s) => <Status value={s.status} /> },
  { label: 'Reference', value: (s) => s.error ?? s.reference ?? '—' },
  { label: 'Sent by', value: (s) => (s.by === ITSELF ? 'By itself' : s.by) },
];

const SETTLED: Array<Cell<Settlement>> = [
  { label: 'Paid out', value: (s) => formatDateTime(s.at) },
  { label: 'Settlement', value: (s) => [s.provider, s.id, s.bankReference].filter(Boolean).join(' · ') },
  { label: 'Payments', value: (s) => s.payments, align: 'right' },
  { label: 'Paid by customers', value: (s) => formatMoney(s.paid, s.currency), align: 'right' },
  { label: 'Refunded', value: (s) => formatMoney(s.refunds, s.currency), align: 'right' },
  { label: 'Kept, tax included', value: (s) => formatMoney(s.fee, s.currency), align: 'right' },
  { label: 'Into the bank', value: (s) => formatMoney(s.total, s.currency), align: 'right' },
];

const wayItems = (s: GatewayRules): Array<[string, string]> => [['Refunds', WAYS[s.refunds]], ['Payouts', WAYS[s.payouts]]];

export function Gateway({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const page = useApi<GatewayPage>(gatewayPath(org.slug));
  const settled = useApi<{ rows: Settlement[] }>(settlementsPath(org.slug));
  const [tick, setTick] = useState(0);
  const changed = () => { page.reload(); setTick((t) => t + 1); };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Refunds and payouts through the gateway connected in Integrations, and what it pays into your bank." />
      {!manager && <ReadOnlyNote />}
      <Loaded from={page}>
        {(d) => (
          <>
            {d.problem && <Alert severity="warning">{d.problem}</Alert>}
            {!d.heard && <Alert severity="info">The gateway has not told of a payment yet. Connect it in Integrations, then give it the address under “Receive payment news”.</Alert>}
            {d.today && <Tiles items={[['Paid out today', formatMoney(d.today.total)], ['Payouts today', d.today.count]]} />}
            <Card title="What goes through the gateway">{manager ? <RulesForm page={d} onSaved={changed} /> : <KeyValues items={wayItems(d.settings)} />}</Card>
            {manager && <Ready tick={tick} onSent={changed} />}
            {d.today && <Card title="Sent"><Rows label="Sent" rows={d.recent} columns={SENT} keyOf={(s) => s.id} empty="Nothing was sent yet." /></Card>}
          </>
        )}
      </Loaded>
      <Card title="Paid into the bank">
        <Loaded from={settled}>{({ rows }) => <Rows label="Paid into the bank" rows={rows} columns={SETTLED} keyOf={(s) => `${s.provider}:${s.id}`} empty="The gateway has not told of a settlement yet." />}</Loaded>
      </Card>
    </Stack>
  );
}
