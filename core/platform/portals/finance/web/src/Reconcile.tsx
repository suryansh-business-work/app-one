/**
 * Reconcile: what the shop and the client portal reported against what Finance recorded, payments that wait too long
 * and payments that look entered twice. A difference that is right is explained once and leaves the list.
 */
import { Card, formatDate, formatDateTime, formatMoney, FormDialog, notifySuccess, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { Loaded, ReadOnlyNote, Rows, Tiles, useManager, type Cell } from './common.tsx';
import { explainDifference, reconcilePath, type Difference, type Explained, type Reconciled } from './desk.ts';
import { Field } from './Field.tsx';
import { PaymentDrawer } from './PaymentDetail.tsx';

const FROM = { shop: 'the shop', client: 'the client portal', finance: 'Finance' };
const KIND = { payment: 'Paid amount differs', refund: 'Refunded amount differs', waiting: 'No answer about the payment', twice: 'Looks entered twice' };

const COLUMNS: Array<Cell<Difference>> = [
  { label: 'What', value: (r) => KIND[r.kind] },
  { label: 'Number', value: (r) => `${r.number}, from ${FROM[r.from]}` },
  { label: 'Since', value: (r) => formatDate(r.since.slice(0, 10)) },
  { label: 'Reported', value: (r) => formatMoney(r.reported), align: 'right' },
  { label: 'Recorded', value: (r) => formatMoney(r.recorded), align: 'right' },
  { label: 'Difference', value: (r) => formatMoney(r.difference), align: 'right' },
];
const WHY: Cell<Explained> = { label: 'Why it is right', value: (r) => `${r.note.text} (${r.note.by}, ${formatDateTime(r.note.at)})` };

export function Reconcile({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const answer = useApi<Reconciled>(reconcilePath(org.slug));
  const [explaining, setExplaining] = useState<Difference | null>(null);
  const [payment, setPayment] = useState<string | null>(null);
  const openPayment = (r: Difference) => r.payment && <Button size="small" color="inherit" aria-label={`Open payment of ${r.number}`} onClick={() => setPayment(r.payment)}>Open payment</Button>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payments and refunds as they were reported, against what is recorded here." />
      {!manager && <ReadOnlyNote />}
      <Loaded from={answer}>
        {(d) => (
          <>
            <Tiles items={[['Differences', d.open.length], ['They come to', formatMoney(d.gap)], ['Payments checked', d.checked], ['Explained', d.explained.length]]} />
            <Card title="To look at">
              <Rows label="To look at" rows={d.open} columns={COLUMNS} keyOf={(r) => r.key} empty="Everything reported is recorded."
                action={(r) => (
                  <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                    {openPayment(r)}
                    {manager && <Button size="small" aria-label={`Explain ${r.number}`} onClick={() => setExplaining(r)}>Explain</Button>}
                  </Stack>
                )} />
            </Card>
            {d.explained.length > 0 && <Card title="Explained"><Rows label="Explained" rows={d.explained} columns={[...COLUMNS, WHY]} keyOf={(r) => r.key} empty="" action={openPayment} /></Card>}
          </>
        )}
      </Loaded>
      {explaining && <ExplainDialog difference={explaining} onClose={() => setExplaining(null)} onDone={() => { setExplaining(null); notifySuccess('Explained.'); answer.reload(); }} />}
      {payment && <PaymentDrawer id={payment} onClose={() => setPayment(null)} onChange={answer.reload} />}
    </Stack>
  );
}

function ExplainDialog({ difference, onClose, onDone }: Readonly<{ difference: Difference; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Explain ${difference.number}`} description={`${KIND[difference.kind]}. It comes back when the amounts change again.`} submitLabel="It is right" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        if (!note.trim()) return { fields: { note: 'Say why this is right.' } };
        await explainDifference(org.slug, difference.key, note.trim());
        onDone();
      }}
    >
      <Field label="Why it is right" rows={2} value={note} onChange={setNote} error={errors.note} />
    </FormDialog>
  );
}
