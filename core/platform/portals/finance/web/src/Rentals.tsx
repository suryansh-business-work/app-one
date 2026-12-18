/**
 * Rented items: a booking closes when the item comes back (returned), comes back damaged (the claim comes out of
 * the deposit) or never went out (released). Closing works out the refund, the owner's share and the commission
 * with the rental settings below.
 */
import { formatDate, formatMoney, FormDialog, SectionHeader, usePortal, moneyLabel, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { closeRental, num, str } from './api.ts';
import { Log, Queue, ReadOnlyNote, useManager, type Column } from './common.tsx';
import { rentalSettingsSchema } from './schemas.ts';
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

export function CloseDialog({ rental, onClose, onDone }: Readonly<{ rental: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const deposit = num(rental.values.depositAmount) ?? 0;
  const [draft, setDraft] = useState({ outcome: 'returned', damageClaim: '', notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Close the rental of ${str(rental.values.item)}`}
      description={`Rent ${formatMoney(num(rental.values.rentAmount))}, deposit ${formatMoney(deposit)}.`}
      submitLabel="Close rental"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const claim = Number(draft.damageClaim);
        if (draft.outcome === 'damaged' && !(claim > 0)) return { fields: { damageClaim: 'Enter what the damage costs.' } };
        setErrors({});
        await closeRental(org.slug, rental.id, { outcome: draft.outcome, damageClaim: draft.outcome === 'damaged' ? claim : 0, notes: draft.notes.trim() });
        onDone();
      }}
    >
      <TextField select label="What happened" value={draft.outcome} onChange={(e) => setDraft((d) => ({ ...d, outcome: e.target.value }))} size="small" fullWidth>
        <MenuItem value="returned">Returned in good shape</MenuItem>
        <MenuItem value="damaged">Returned damaged</MenuItem>
        <MenuItem value="released">Never went out (cancelled)</MenuItem>
      </TextField>
      {draft.outcome === 'damaged' && (
        <TextField label={moneyLabel('Damage claim ({currency})')} type="number" value={draft.damageClaim} onChange={(e) => setDraft((d) => ({ ...d, damageClaim: e.target.value }))} error={Boolean(errors.damageClaim)}
          helperText={errors.damageClaim ?? `Comes out of the deposit (at most ${formatMoney(deposit)}).`} size="small" fullWidth />
      )}
      <TextField label="Notes" value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} multiline minRows={2} size="small" fullWidth />
    </FormDialog>
  );
}
