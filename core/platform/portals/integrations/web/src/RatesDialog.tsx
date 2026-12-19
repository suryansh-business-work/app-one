import { Form, formatMoney, FormMoney, FormSubmit, FormText, useSchemaForm } from '@dashapp/platform-ui';
import { Chip, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import { shippingRates } from './api.ts';
import { ListDialog, Rows } from './LogDialogs.tsx';
import { ratesSchema } from './schemas.ts';
import type { Connection, ShippingRates } from './types.ts';

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** What carriers ask for a parcel of this weight. Nothing is booked. */
export function RatesDialog({ org, connection, onClose }: Readonly<{ org: string; connection: Connection; onClose: () => void }>) {
  const [answer, setAnswer] = useState<ShippingRates | null>(null);
  const form = useSchemaForm(ratesSchema, {
    defaultValues: { toPostcode: '', weightKg: '0.5', cod: '' },
    onSubmit: async ({ toPostcode, weightKg, cod }) => {
      setAnswer(null);
      setAnswer(await shippingRates(org, connection.id, { toPostcode, weightKg: String(weightKg), cod: String(cod ?? '') }));
    },
  });
  return (
    <ListDialog
      title={`What a parcel costs · ${connection.name}`}
      note="Nothing is booked by asking."
      error={null}
      loading={form.busy}
      empty={answer?.rates.length === 0 ? `No carrier goes from ${answer.fromPostcode} to ${answer.toPostcode} with this parcel.` : null}
      onClose={onClose}
    >
      <Form form={form} label="The parcel" sx={{ my: 1 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <FormText name="toPostcode" label="To postcode" />
          <FormText name="weightKg" label="Weight in kg" slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
          <FormMoney name="cod" label="To collect at the door" />
        </Stack>
        <FormSubmit busyLabel="Asking…" sx={{ alignSelf: 'flex-start' }}>Ask carriers</FormSubmit>
      </Form>
      {answer && (
        <Rows>
          {answer.rates.map((r) => (
            <Stack component="li" key={r.courier} direction="row" sx={{ gap: 1, py: 0.75, alignItems: 'center' }}>
              <Typography variant="body2" sx={{ flexGrow: 1 }}>
                {r.name}
                {r.days !== null && ` · ${days(r.days)}`}
              </Typography>
              {r.recommended && <Chip size="small" label="Recommended" color="success" variant="outlined" />}
              <Typography variant="subtitle2" component="span">
                {formatMoney(r.price, answer.currency)}
              </Typography>
            </Stack>
          ))}
        </Rows>
      )}
    </ListDialog>
  );
}
