/** What the team does with one booking, each in a dialog of its own. */
import { FormDialog, FormMoney, FormPhone, FormSelect, FormText, notifySuccess, rules, useChoices, useSchemaForm, y, type InferType } from '@dashapp/platform-ui';
import type { AnySchema } from '@dashapp/platform-ui';
import type { Booking } from '../api.ts';
import { money, send, useDesk, useOptions } from '../common.tsx';
import { FormSlots } from '../SlotPicker.tsx';
import { usePeople } from './NewBooking.tsx';

export type DialogProps = Readonly<{ b: Booking; onClose: () => void; onDone: (b: Booking) => void }>;

/** A form that takes one step of the booking (`POST …/bookings/:id/:step`) and shows the booking after it. */
function useStep<S extends AnySchema, V extends Record<string, unknown>>({ b, onDone, onClose }: DialogProps, step: string, done: string, schema: S, defaultValues: V, body: (v: InferType<S>) => object = (v) => v as object) {
  const { api } = useDesk();
  return useSchemaForm(schema, {
    defaultValues,
    onSubmit: async (values) => {
      onDone(await send<Booking>(step ? 'POST' : 'PUT', api(`bookings/${b.record.id}${step && `/${step}`}`), body(values as InferType<S>)));
      notifySuccess(done);
      onClose();
    },
  });
}

export function CancelBooking(props: DialogProps) {
  const { b, onClose } = props;
  const { boss } = useDesk();
  const reasons = useChoices('bookings', 'cancelReason').offered();
  const schema = y.object({ reason: y.string().default(''), note: rules.text(1000), refund: rules.money().required('Enter 0 to give nothing back.').max(b.kept, `They paid ${money(b.kept)}.`) });
  const form = useStep(props, 'cancel', 'The booking is cancelled.', schema, { reason: '', note: '', refund: String(b.kept) },
    ({ refund, ...rest }) => (refund === b.kept ? rest : { ...rest, refund }));
  return (
    <FormDialog title="Cancel this booking?" description="The visitor gets a message and the place is free again." submitLabel="Cancel booking" busyLabel="Cancelling…" danger form={form} onClose={onClose}>
      <FormSelect name="reason" label="Reason" none="No reason" options={reasons} />
      <FormText name="note" label="What the visitor is told" multiline minRows={2} />
      {b.kept > 0 && <FormMoney name="refund" label="Give back" disabled={!boss} hint={boss ? `They paid ${money(b.kept)}. Their rules give ${money(b.back)} back.` : 'All of it. Owners and admins can choose another amount.'} />}
    </FormDialog>
  );
}

export function MoveBooking(props: DialogProps) {
  const { b, onClose } = props;
  const { api } = useDesk();
  const { service, event, guests } = b.record.values as { service?: string; event?: string; guests: number };
  const events = useOptions('events', { status: 'published' }).filter((e) => e.value !== event);
  const staff = usePeople(service ?? '');
  const schema = event ? y.object({ event: y.string().required('Choose an event.') }) : y.object({ start: y.string().required('Choose a time.'), with: y.string().default('') });
  const form = useStep(props, 'move', 'The booking is moved.', schema, { start: '', with: '', event: '' });
  const person = form.watch('with');
  return (
    <FormDialog title="Move this booking" description="The price stays. The visitor gets a message and can then cancel for free." submitLabel="Move" busyLabel="Moving…" maxWidth="md" form={form} onClose={onClose}>
      {event ? <FormSelect name="event" label="To this event" required options={events} /> : (
        <>
          {staff.length > 0 && <FormSelect name="with" label="With" none="Whoever is free" options={staff} onChange={() => form.setValue('start', '')} />}
          <FormSlots name="start" money={money} path={(from) => api(`services/${service}/slots`, { from, days: 7, guests, with: person })} />
        </>
      )}
    </FormDialog>
  );
}

/** Money that came in, or that is given back. */
export function MoneyDialog({ back, ...props }: DialogProps & { back: boolean }) {
  const { b, onClose } = props;
  const methods = useChoices('payments', 'method');
  const { price, refundDue } = b.record.values as { price: number; refundDue: number };
  const amount = back ? refundDue || b.kept : Math.max(0, price - b.kept);
  const schema = y.object({ amount: rules.money().required('Enter an amount.').moreThan(0, 'Enter an amount above 0.'), method: y.string().required('Choose how.'), reference: rules.text(200), note: rules.text(500) });
  const form = useStep(props, back ? 'refund' : 'pay', back ? 'The refund is written down.' : 'The payment is written down.', schema, { amount: String(amount), method: methods.initial('cash'), reference: '', note: '' });
  return (
    <FormDialog
      title={back ? 'Give money back' : 'Payment received'} form={form} onClose={onClose}
      description={back ? 'Pay it back first, then write it down here. Finance hears of it.' : 'Finance hears of it, and the visitor gets a message.'}
    >
      <FormMoney name="amount" label="Amount" required />
      <FormSelect name="method" label="How" required options={methods.offered()} />
      <FormText name="reference" label="Reference" hint="Number at the bank or payment provider." />
      <FormText name="note" label="Note" />
    </FormDialog>
  );
}

export function EditBooking(props: DialogProps) {
  const { b, onClose } = props;
  const v = b.record.values as { name: string; phone?: string; teamNote?: string };
  const schema = y.object({
    name: rules.text(200).required('Who is it for?'), phone: rules.phone(), teamNote: rules.text(4000), names: y.array(y.object({ name: rules.text(200) })).required(),
  });
  const form = useStep(props, '', 'Saved.', schema, { name: v.name, phone: v.phone ?? '', teamNote: v.teamNote ?? '', names: b.guests.map((g) => ({ name: g.name })) },
    ({ names, ...rest }) => ({ ...rest, names: names.map((n: { name: string }) => n.name) }));
  return (
    <FormDialog title="Change the booking" form={form} onClose={onClose}>
      <FormText name="name" label="Name" required />
      <FormPhone name="phone" label="Phone" />
      <FormText name="teamNote" label="Note of the team" multiline minRows={2} hint="Visitors never see it." />
      {b.guests.length > 1 && b.guests.map((g, i) => <FormText key={g.code} name={`names.${i}.name`} label={`Name on ticket ${i + 1}`} />)}
    </FormDialog>
  );
}
