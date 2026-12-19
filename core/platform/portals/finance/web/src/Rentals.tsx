/**
 * Rented items: a booking closes when the item comes back (returned), comes back damaged (the claim comes out of
 * the deposit) or never went out (released). Closing works out the refund, the owner's share and the commission
 * with the rental settings below.
 */
import { formatDate, formatMoney, FormDialog, FormMoney, FormSelect, FormText, SectionHeader, usePortal, useSchemaForm, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { closeRental, num, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { rentalCloseSchema, rentalSettingsSchema } from './schemas.ts';
import { SettingsForm, type SettingField } from './SettingsForm.tsx';

const SETTINGS: SettingField[] = [
  { key: 'rentalsEnabled', label: 'Rentals are on', kind: 'bool' },
  { key: 'rentalCommissionPct', label: 'Commission on rent (%)', kind: 'number' },
  { key: 'rentalCutoffHours', label: 'Booking cutoff (hours before start)', kind: 'number' },
  { key: 'rentalAutoReleaseDays', label: 'Release deposits automatically after (days)', kind: 'number' },
  { key: 'rentRefundableOnCancel', label: 'Refund the rent when a booking is cancelled', kind: 'bool' },
  { key: 'depositRefundable', label: 'Deposits are refundable', kind: 'bool' },
  { key: 'rentalTerms', label: 'Rental terms', kind: 'longtext' },
];

const COLUMNS: Column[] = [
  { label: 'Item', value: (r) => str(r.values.item) },
  { label: 'Renter', value: (r) => str(r.values.renter) || '—' },
  { label: 'From', value: (r) => formatDate(str(r.values.startDate)) },
  { label: 'To', value: (r) => formatDate(str(r.values.endDate)) },
  { label: 'Rent', value: (r) => formatMoney(num(r.values.rentAmount)), align: 'right' },
  { label: 'Deposit', value: (r) => formatMoney(num(r.values.depositAmount) ?? 0), align: 'right' },
];

export function Rentals({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  const [closing, setClosing] = useState<PortalRecord | null>(null);
  const [tick, setTick] = useState(0);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Items out on rent, closing them, and the rental rules." />
      {!manager && <ReadOnlyNote />}
      <Queue title="Out on rent" module="rentals" status="booked" columns={COLUMNS} empty="No item is out on rent." tick={tick}
        action={(r) => manager && <Button size="small" onClick={() => setClosing(r)}>Close</Button>} />
      <SettingsForm title="Rental settings" fields={SETTINGS} schema={rentalSettingsSchema} />
      <Log module="rentals" title="All rentals" />
      {closing && <CloseDialog rental={closing} onClose={() => setClosing(null)} onDone={() => { setClosing(null); setTick((t) => t + 1); }} />}
    </Stack>
  );
}

const OUTCOMES = [{ value: 'returned', label: 'Returned in good shape' }, { value: 'damaged', label: 'Returned damaged' }, { value: 'released', label: 'Never went out (cancelled)' }];

export function CloseDialog({ rental, onClose, onDone }: Readonly<{ rental: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const deposit = num(rental.values.depositAmount) ?? 0;
  const form = useSchemaForm(rentalCloseSchema, {
    defaultValues: { outcome: 'returned', damageClaim: '', notes: '' },
    onSubmit: async (values) => {
      await closeRental(org.slug, rental.id, { ...values, damageClaim: values.damageClaim ?? 0 });
      onDone();
    },
  });
  return (
    <FormDialog form={form} title={`Close the rental of ${str(rental.values.item)}`} description={`Rent ${formatMoney(num(rental.values.rentAmount))}, deposit ${formatMoney(deposit)}.`} submitLabel="Close rental" onClose={onClose}>
      <FormSelect name="outcome" label="What happened" options={OUTCOMES} />
      {form.watch('outcome') === 'damaged' && <FormMoney name="damageClaim" label="Damage claim" hint={`Comes out of the deposit (at most ${formatMoney(deposit)}).`} />}
      <FormText name="notes" label="Notes" multiline minRows={2} />
    </FormDialog>
  );
}
