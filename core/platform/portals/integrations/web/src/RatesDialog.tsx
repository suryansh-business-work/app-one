import { errorMessage, formatMoney } from '@dashapp/platform-ui';
import { Alert, Button, Chip, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { shippingRates } from './api.ts';
import { ListDialog, Rows } from './LogDialogs.tsx';
import type { Connection, ShippingRates } from './types.ts';

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** What carriers ask for a parcel of this weight. Nothing is booked. */
export function RatesDialog({ org, connection, onClose }: Readonly<{ org: string; connection: Connection; onClose: () => void }>) {
  const [toPostcode, setTo] = useState('');
  const [weightKg, setWeight] = useState('0.5');
  const [cod, setCod] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<ShippingRates | null>(null);
  const [problem, setProblem] = useState('');
  async function ask() {
    setBusy(true);
    setProblem('');
    setAnswer(null);
    try {
      setAnswer(await shippingRates(org, connection.id, { toPostcode, weightKg, cod }));
    } catch (err) {
      setProblem(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ListDialog
      title={`What a parcel costs · ${connection.name}`}
      note="Nothing is booked by asking."
      error={null}
      loading={busy}
      empty={answer?.rates.length === 0 ? `No carrier goes from ${answer.fromPostcode} to ${answer.toPostcode} with this parcel.` : null}
      onClose={onClose}
      actions={
        <Button onClick={() => void ask()} disabled={busy || !toPostcode.trim() || !(Number(weightKg) > 0)}>
          Ask carriers
        </Button>
      }
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ my: 1 }}>
        <TextField size="small" label="To postcode" value={toPostcode} onChange={(e) => setTo(e.target.value)} />
        <TextField size="small" label="Weight in kg" value={weightKg} onChange={(e) => setWeight(e.target.value)} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
        <TextField size="small" label="To collect at the door" value={cod} onChange={(e) => setCod(e.target.value)} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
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
