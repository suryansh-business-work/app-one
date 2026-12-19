/** The Gift cards section: every card at `/o/:org/gift-cards`, one card at `…/:id`. Codes are never shown: only the customer's email has them. */
import { ActionButton, Card, DetailHero, DetailPage, FieldInput, formatDate, formatDateTime, FormDialog, formatMoney, moneyLabel, notifySuccess, request, SectionHeader, StatTile, useApi, type DataColumn, type Field as FieldSpec } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { isAmount, isCount, type GiftCard, type GiftCards, type GiftCardView } from '../api.ts';
import { AskDialog, Choice, Facts, Field, Missing, RecordLink, Row, Timeline, useSection, useShop, type Ask, type Errors } from '../common.tsx';
import { GIFT_LABELS } from '../labels.ts';
import { Answers, Chip, Off, plain, Tiles, useMethods } from './Answers.tsx';

const DESIGN: FieldSpec = { key: 'design', label: 'Design', type: 'ref', module: 'gift-designs' };
const SEND_ON: FieldSpec = { key: 'sendOn', label: 'Send it on', type: 'date', help: 'Left empty: at once.' };
const EMPTY = { amount: '', quantity: '1', design: '', toName: '', toEmail: '', message: '', fromName: '', sendOn: '', method: '', reference: '' };

/** Gives cards away, or sells them at the counter. */
function GiveDialog({ onSaved, onClose }: Readonly<{ onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const { options } = useMethods(false);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const part = (key: keyof typeof EMPTY) => ({ value: form[key], onChange: (value: unknown) => setForm((now) => ({ ...now, [key]: String(value) })), error: errors[key] });
  const submit = async () => {
    const found: Errors = {
      ...(isAmount(form.amount) ? {} : { amount: 'Enter an amount such as 120 or 99.50.' }),
      ...(isCount(form.quantity) ? {} : { quantity: 'Enter a whole number.' }),
    };
    setErrors(found);
    if (Object.keys(found).length) return;
    const { method, reference, amount, quantity, design, sendOn, ...card } = form;
    await request(`${api}/gift-cards`, {
      method: 'POST',
      body: { card: { ...card, amount: amount.trim(), quantity: Number(quantity), design: design || null, sendOn: sendOn || null }, method, reference: method ? reference : '' },
    });
    notifySuccess(sendOn ? 'The gift cards are made and go out on their day.' : 'The gift cards are on their way.');
    onSaved();
    onClose();
  };
  return (
    <FormDialog title="Give or sell gift cards" submitLabel="Make the gift cards" maxWidth="md" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <Row>
        <Field label={moneyLabel('Amount ({currency})')} {...part('amount')} required />
        <Field label="How many" {...part('quantity')} help="Each gets a code of its own." />
        <Field label="For" {...part('toName')} />
        <Field label="Email the code to" type="email" {...part('toEmail')} required />
        <Field label="From" {...part('fromName')} help="Left empty: the shop." />
        <FieldInput field={SEND_ON} {...part('sendOn')} />
        <FieldInput field={DESIGN} {...part('design')} />
        <Choice label="Paid by" {...part('method')} options={options} empty="Nobody pays: a gift of the shop" />
      </Row>
      {form.method && <Field label="Payment reference" {...part('reference')} />}
      <Field label="Message" {...part('message')} multiline />
    </FormDialog>
  );
}

const COLUMNS = plain<GiftCard>([
  { field: 'number', header: 'Number', hideable: false },
  { field: 'status', header: 'Status', render: (c) => <Chip labels={GIFT_LABELS} value={c.status} /> },
  { field: 'amount', header: 'Amount', align: 'right', render: (c) => formatMoney(c.amount) },
  { field: 'toName', header: 'For', value: (c) => c.toName || c.toEmail },
  { field: 'fromName', header: 'From', value: (c) => c.fromName || c.fromEmail },
  { field: 'last4', header: 'Code ends with' },
  { field: 'until', header: 'Until', render: (c) => c.until && formatDate(c.until) },
  { field: 'createdAt', header: 'Made', render: (c) => formatDateTime(c.createdAt) },
]);

function CardList({ title, onOpen }: Readonly<{ title: string; onOpen: (id: string) => void }>) {
  const { manager } = useShop();
  const [answer, setAnswer] = useState<GiftCards | null>(null);
  const [giving, setGiving] = useState(false);
  const reload = useRef<(() => void) | null>(null);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Shoppers buy them on the shop page; the code goes out by email once you record the payment, and becomes store credit."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setGiving(true)}>Give or sell gift cards</Button>} />
      {answer && !answer.on && <Off>Shoppers cannot buy gift cards now.</Off>}
      {answer && (
        <Tiles items={(['waiting', 'active', 'used', 'expired'] as const).map((s) => {
          const { count = 0, amount = 0 } = answer.figures[s] ?? {};
          return { label: GIFT_LABELS[s]!, value: formatMoney(amount), hint: `${count} ${count === 1 ? 'card' : 'cards'}` };
        })} />
      )}
      <Answers<GiftCard, GiftCards> path="gift-cards" label="Gift cards" columns={COLUMNS} tabs={GIFT_LABELS} onAnswer={setAnswer} reload={reload} onOpen={(c) => onOpen(c.id)} rowLabel={(c) => c.number}
        search="Search number, name or email" empty="No gift cards here." />
      {giving && <GiveDialog onSaved={() => reload.current?.()} onClose={() => setGiving(false)} />}
    </Stack>
  );
}

type Step = 'payment' | 'send' | 'cancel';

function StepDialog({ step, card, onSaved, onClose }: Readonly<{ step: Step; card: GiftCardView; onSaved: (card: GiftCardView) => void; onClose: () => void }>) {
  const { api } = useShop();
  const { options, first } = useMethods(false);
  const post = (done: string) => async (body: Record<string, unknown>) => {
    onSaved(await request<GiftCardView>(`${api}/gift-cards/${card.id}/${step}`, { method: 'POST', body }));
    notifySuccess(done);
  };
  const reference: Ask = { key: 'reference', label: 'Reference', help: 'The payment’s number at the bank or provider.' };
  if (step === 'payment') {
    return (
      <AskDialog title="Record the payment" submitLabel="Record and send the codes" asks={[{ key: 'method', label: 'Paid by', kind: 'choice', options, required: true }, reference]} start={{ method: first }}
        description={`Of ${card.purchase}, with every card of the purchase. The codes go out by email.`} onSubmit={post('The payment was recorded.')} onClose={onClose} />
    );
  }
  if (step === 'send') {
    return (
      <AskDialog title="Send the code again" submitLabel="Send a new code" asks={[{ key: 'email', label: 'Email', required: true }]} start={{ email: card.toEmail }}
        description="The card gets a new code; the one sent before stops working." onSubmit={post('A new code is on its way.')} onClose={onClose} />
    );
  }
  const back: Ask[] = card.method ? [{ key: 'method', label: 'Money given back by', kind: 'choice', options, help: 'Not set: nothing is given back.' }, { ...reference, when: (v) => v.method !== '' }] : [];
  return (
    <AskDialog title={`Cancel ${card.number}`} submitLabel="Cancel the gift card" danger asks={[{ key: 'note', label: 'Why', kind: 'long', required: true }, ...back]}
      description="Its code stops working. This cannot be undone." onSubmit={post('The gift card was cancelled.')} onClose={onClose} />
  );
}

function CardView({ id }: Readonly<{ id: string }>) {
  const { api, manager } = useShop();
  const { base } = useSection('gift-cards');
  const loaded = useApi<GiftCardView>(`${api}/gift-cards/${encodeURIComponent(id)}`);
  const { options } = useMethods(true);
  const [changed, setChanged] = useState<GiftCardView | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const card = changed ?? loaded.data;
  if (!card) return <DetailPage backTo={base} backLabel="Gift cards" hero={null} loading={!loaded.error} error={loaded.error} onRetry={loaded.reload} />;
  const can = {
    payment: card.status === 'waiting',
    send: manager && card.status === 'active',
    cancel: manager && ['waiting', 'scheduled', 'active'].includes(card.status),
  };
  const day = (value: string | null) => value && formatDate(value);
  return (
    <DetailPage backTo={base} backLabel="Gift cards" hero={(
      <DetailHero title={card.number} subtitle={`Made ${formatDateTime(card.createdAt)}`} chips={<Chip labels={GIFT_LABELS} value={card.status} />}
        actions={<>
          {can.payment && <ActionButton label="Record the payment" onClick={() => setStep('payment')} />}
          {can.send && <ActionButton label="Send the code again" onClick={() => setStep('send')} />}
          {can.cancel && <ActionButton label="Cancel" onClick={() => setStep('cancel')} />}
        </>}
        stats={<>
          <StatTile label="Amount" value={formatMoney(card.amount)} />
          <StatTile label="Code ends with" value={card.last4 ?? 'Not made yet'} />
          <StatTile label="Can be used until" value={day(card.until) ?? 'For ever'} />
        </>} />
    )} side={<>
      <Facts title="About" columns={1} items={[
        ['For', card.toName], ['Sent to', card.toEmail], ['From', card.fromName], ['Their email', card.fromEmail], ['Goes out on', day(card.sendOn)], ['Design', card.designName],
        ['Paid by', options.find((o) => o.value === card.method)?.label ?? card.method],
        ['Used by', card.customer && <RecordLink key="who" section="customers" id={card.customer}>{card.customerName}</RecordLink>],
        ['Message', card.message],
      ]} />
      {card.others.length > 0 && (
        <Card title="Bought together">
          <Stack spacing={1}>
            {card.others.map((o) => (
              <Stack key={o.id} direction="row" spacing={1} sx={{ alignItems: 'center' }}><RecordLink section="gift-cards" id={o.id}>{o.number}</RecordLink><Chip labels={GIFT_LABELS} value={o.status} /></Stack>
            ))}
          </Stack>
        </Card>
      )}
    </>}>
      <Card title="History"><Timeline events={card.events.map((e) => ({ ...e, kind: '', note: '' }))} /></Card>
      {step && <StepDialog step={step} card={card} onSaved={setChanged} onClose={() => setStep(null)} />}
    </DetailPage>
  );
}

export function GiftCardsPage({ title }: Readonly<{ title: string }>) {
  const { parts, go } = useSection('gift-cards');
  const [id, ...more] = parts;
  if (!id) return <CardList title={title} onOpen={(to) => go(`/${to}`)} />;
  return more.length ? <Missing onBack={() => go('')} /> : <CardView key={id} id={id} />;
}
