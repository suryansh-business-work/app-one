/** What can be done with an order: each action is one small dialog. */
import { formatMoney, FormDialog, moneyLabel, notifySuccess, request, useChoices } from '@dashapp/platform-ui';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { NO_ADDRESS, num, text, yes, type Address, type Order } from '../api.ts';
import { AddressFields, AskDialog, Field, isEmptyAddress, Row, Toggle, useShop, type Answers, type Ask, type Errors } from '../common.tsx';
import { useMethods } from '../programs/Answers.tsx';

export type Open = 'ship' | 'track' | 'pack' | 'deliver' | 'pay' | 'refund' | 'cancel' | 'note' | 'contact';
type Props = Readonly<{ order: Order; onSaved: (order: Order) => void; onClose: () => void }>;

const LONG_NOTE: Ask = { key: 'note', label: 'Note', kind: 'long', help: 'Kept in the order’s history.' };

/** Sends one step to the server and hands the changed order back. */
function useStep({ order, onSaved }: Pick<Props, 'order' | 'onSaved'>) {
  const { api } = useShop();
  return async (path: string, body: Record<string, unknown>, done: string) => {
    const next = await request<Order>(`${api}/orders/${order.record.id}/${path}`, { method: 'POST', body });
    notifySuccess(done);
    onSaved(next);
  };
}

/** What is asked about money that comes in or goes back. `credit`: it can be store credit. */
export function useMoneyAsks(credit: boolean): Ask[] {
  const { options } = useMethods(credit);
  return [
    { key: 'amount', label: moneyLabel('Amount ({currency})'), kind: 'amount', required: true },
    { key: 'method', label: 'Paid by', kind: 'choice', options, required: true },
    { key: 'reference', label: 'Reference', help: 'The payment’s number at the bank or provider.' },
    LONG_NOTE,
  ];
}

function MoneyDialog({ order, onSaved, onClose, back }: Props & Readonly<{ back: boolean }>) {
  const step = useStep({ order, onSaved });
  const { first } = useMethods(false);
  const asks = useMoneyAsks(order.creditOn && (back || order.credit > 0));
  const { refundable, refundableMoney, credit } = order;
  // What was paid with store credit only goes back as store credit.
  const onlyCredit = back && refundableMoney === 0;
  const most = back ? (refundableMoney || refundable) : num(order.record, 'due');
  const last = order.payments.findLast((p) => p.values.method !== 'store-credit');
  const ways = [
    back
      ? `Up to ${formatMoney(most)} can go back${onlyCredit ? ' as store credit' : ''}. This writes the refund down; send the money itself with the bank or provider you were paid through.`
      : `${formatMoney(most)} is still to be paid.`,
    ...(back && !onlyCredit && refundable > refundableMoney ? [`${formatMoney(refundable - refundableMoney)} more was store credit and can only go back as store credit.`] : []),
    ...(!back && order.creditOn && credit > 0 ? [`The customer has ${formatMoney(credit)} store credit.`] : []),
  ];
  return (
    <AskDialog title={back ? 'Give money back' : 'Add a payment'} submitLabel={back ? 'Write down the refund' : 'Add the payment'} danger={back}
      description={ways.join(' ')}
      asks={asks} start={{ amount: String(most), method: onlyCredit ? 'store-credit' : (back && last && text(last, 'method')) || first }} onClose={onClose}
      onSubmit={(values) => step(back ? 'refunds' : 'payments', values, back ? 'The refund was written down.' : 'The payment was added.')} />
  );
}

const STEPS = {
  pack: { status: 'packed', title: 'Mark as packed', done: 'The order is packed.' },
  ship: { status: 'shipped', title: 'Send the order', done: 'The order is on its way.' },
  track: { status: 'shipped', title: 'Change the tracking', done: 'The tracking was changed.' },
  deliver: { status: 'delivered', title: 'Mark as delivered', done: 'The order was delivered.' },
} as const;

function StepDialog({ order, onSaved, onClose, open }: Props & Readonly<{ open: keyof typeof STEPS }>) {
  const step = useStep({ order, onSaved });
  const couriers = useChoices('orders', 'courier');
  const { status, title, done } = STEPS[open];
  const { record } = order;
  const tracking: Ask[] = open === 'ship' || open === 'track' ? [
    { key: 'courier', label: 'Courier', kind: 'choice', options: couriers.offered(text(record, 'courier')) },
    { key: 'trackingNumber', label: 'Tracking number' },
    { key: 'trackingUrl', label: 'Tracking link' },
  ] : [];
  const start = Object.fromEntries(tracking.map((t) => [t.key, text(record, t.key)]));
  return (
    <AskDialog title={title} submitLabel={title} asks={[...tracking, LONG_NOTE]} start={start} onClose={onClose}
      description={open === 'deliver' && yes(record, 'payOnDelivery') && num(record, 'due') > 0
        ? `${formatMoney(num(record, 'due'))} is to be paid on delivery. Add the payment once you have it.` : undefined}
      onSubmit={(values) => step('status', { version: record.version, status, ...values }, done)} />
  );
}

function CancelDialog({ order, onSaved, onClose }: Props) {
  const { manager } = useShop();
  const step = useStep({ order, onSaved });
  const reasons = useChoices('orders', 'cancelReason');
  const { options, first } = useMethods(order.creditOn);
  const { refundableMoney: paid } = order;
  const credit = order.refundable - paid;
  const money = manager && paid > 0;
  const asks: Ask[] = [
    { key: 'why', label: 'Reason', kind: 'choice', options: reasons.offered(), required: true },
    { key: 'restock', label: 'Put the products back in stock', kind: 'switch' },
    ...(money ? [
      { key: 'refund', label: `Give ${formatMoney(paid)} back`, kind: 'switch' } satisfies Ask,
      { key: 'method', label: 'Paid back by', kind: 'choice', options, required: true, when: (v) => v.refund === true } satisfies Ask,
    ] : []),
    LONG_NOTE,
  ];
  const submit = ({ refund, method, ...values }: Answers) => step('cancel', {
    version: order.record.version, ...values, ...(refund ? { refund: { method, reference: '', note: '' } } : {}),
  }, 'The order was cancelled.');
  return (
    <AskDialog title={`Cancel order ${text(order.record, 'number')}`} submitLabel="Cancel the order" danger asks={asks} onSubmit={submit} onClose={onClose}
      start={{ why: reasons.initial(''), restock: true, refund: money, method: first }}
      description={[
        paid > 0 && !manager ? `${formatMoney(paid)} was paid. Ask an owner or admin to give it back.` : 'This cannot be undone.',
        ...(credit > 0 ? [`${formatMoney(credit)} store credit goes back to the customer by itself.`] : []),
      ].join(' ')} />
  );
}

/** Name, contact, addresses and note: these may change until the order is sent. */
function ContactDialog({ order, onSaved, onClose }: Props) {
  const step = useStep({ order, onSaved });
  const { record } = order;
  const [who, setWho] = useState({ name: text(record, 'customerName'), email: text(record, 'email'), phone: text(record, 'phone'), note: text(record, 'note') });
  const [delivery, setDelivery] = useState<Address>({ ...NO_ADDRESS, ...order.delivery });
  const [billing, setBilling] = useState<Address>({ ...NO_ADDRESS, ...order.billing });
  const [same, setSame] = useState(!order.billing || isEmptyAddress({ ...NO_ADDRESS, ...order.billing }));
  const [errors, setErrors] = useState<Errors>({});
  const part = (key: keyof typeof who) => ({ value: who[key], onChange: (value: string) => setWho((now) => ({ ...now, [key]: value })), error: errors[key] });
  const submit = async () => {
    await step('contact', { version: record.version, ...who, delivery, billing: same ? NO_ADDRESS : billing }, 'The details were changed.');
    onClose();
  };
  return (
    <FormDialog title="Customer and addresses" maxWidth="md" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <Row columns={3}>
        <Field label="Name" {...part('name')} />
        <Field label="Email" type="email" {...part('email')} />
        <Field label="Phone" {...part('phone')} />
      </Row>
      <Typography variant="subtitle2">Delivery address</Typography>
      <AddressFields group="Delivery address" value={delivery} onChange={setDelivery} />
      <Toggle label="Bill to the same address" value={same} onChange={setSame} />
      {!same && <AddressFields group="Billing address" value={billing} onChange={setBilling} />}
      <Field label="Note" multiline {...part('note')} />
    </FormDialog>
  );
}

export function OrderDialog({ open, ...props }: Props & Readonly<{ open: Open }>) {
  const step = useStep(props);
  switch (open) {
    case 'pay': return <MoneyDialog {...props} back={false} />;
    case 'refund': return <MoneyDialog {...props} back />;
    case 'cancel': return <CancelDialog {...props} />;
    case 'contact': return <ContactDialog {...props} />;
    case 'note':
      return (
        <AskDialog title="Add a note" submitLabel="Add the note" asks={[{ ...LONG_NOTE, help: 'Only the team sees it.', required: true }]} onClose={props.onClose}
          onSubmit={(values) => step('notes', values, 'The note was added.')} />
      );
    default: return <StepDialog {...props} open={open} />;
  }
}
