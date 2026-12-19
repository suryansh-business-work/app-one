/** The Store credit section: what customers have at the shop, every change of it, and credit given or taken by hand. */
import { formatDate, formatDateTime, FormDate, FormDialog, formatMoney, FormRecordInput, FormSelect, FormText, moneyLabel, notifySuccess, request, rules, SectionHeader, usePortal, useSchemaForm, y, type DataColumn } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import type { CreditEntry, CreditLog } from '../api.ts';
import { AMOUNT, amount } from '../checks.ts';
import { RecordLink, useShop } from '../common.tsx';
import { CREDIT_LABELS } from '../labels.ts';
import { Answers, Chip, plain, Tiles } from './Answers.tsx';

const creditSchema = y.object({
  customer: rules.text().required('Choose a customer.'), way: y.string().defined(), amount: amount().required(AMOUNT), until: rules.day(), note: rules.text(1000).required('Say why the credit changes.'),
});

/** Gives or takes credit, of `customer` or of one that is chosen here. */
export function CreditDialog({ customer = '', onSaved, onClose }: Readonly<{ customer?: string; onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const field = usePortal().definition.modules.find((m) => m.id === 'loyalty-entries')!.fields.find((f) => f.key === 'customer')!;
  const form = useSchemaForm(creditSchema, {
    defaultValues: { customer, way: 'give', amount: '', until: '', note: '' },
    onSubmit: async ({ way, until, ...values }) => {
      const take = way === 'take';
      await request(`${api}/credit`, { method: 'POST', body: { ...values, take, ...(take || !until ? {} : { until }) } });
      notifySuccess('The store credit was changed.');
      onSaved();
      onClose();
    },
  });
  return (
    <FormDialog title="Give or take store credit" submitLabel="Save the credit" form={form} onClose={onClose}>
      {!customer && <FormRecordInput field={{ ...field, required: true }} />}
      <FormSelect name="way" label="What to do" size="small" options={[{ value: 'give', label: 'Give credit' }, { value: 'take', label: 'Take credit away' }]} />
      <FormText name="amount" label={moneyLabel('Amount ({currency})')} size="small" required />
      {form.watch('way') !== 'take' && <FormDate name="until" label="Last day to use it" size="small" hint="Left empty: as the shop settings say." />}
      <FormText name="note" label="Why" size="small" hint="Kept in the log. The customer does not see it." required multiline minRows={2} />
    </FormDialog>
  );
}

const COLUMNS = plain<CreditEntry>([
  { field: 'at', header: 'When', render: (e) => formatDateTime(e.at) },
  { field: 'customerName', header: 'Customer', hideable: false, render: (e) => <RecordLink section="customers" id={e.customer}>{e.customerName}</RecordLink> },
  { field: 'kind', header: 'What', render: (e) => <Chip labels={CREDIT_LABELS} value={e.kind} /> },
  { field: 'amount', header: 'Amount', align: 'right', render: (e) => formatMoney(e.amount) },
  { field: 'balance', header: 'Left', align: 'right', render: (e) => formatMoney(e.balance) },
  { field: 'order', header: 'Order' },
  { field: 'until', header: 'Until', render: (e) => e.until && formatDate(e.until) },
  { field: 'note', header: 'Note' },
  { field: 'by', header: 'By', hidden: true },
]);

export function CreditPage({ title }: Readonly<{ title: string }>) {
  const { manager } = useShop();
  const [log, setLog] = useState<CreditLog | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const reload = useRef<(() => void) | null>(null);
  const moved = (...kinds: string[]) => formatMoney(Math.abs(kinds.reduce((sum, k) => sum + (log?.moved[k] ?? 0), 0)));
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Money customers have at the shop, from refunds, gift cards, friends and gifts. Nothing in this log can be changed afterwards."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setAdjusting(true)}>Give or take credit</Button>} />
      {log && (
        <Tiles items={[
          { label: 'Customers hold', value: formatMoney(log.outstanding), hint: `${log.holders} ${log.holders === 1 ? 'customer' : 'customers'}` },
          { label: 'Used', value: moved('used'), hint: 'In the last 30 days' },
          { label: 'Given', value: moved('given', 'refund', 'gift-card', 'referral', 'given-back'), hint: 'In the last 30 days' },
          { label: 'Ran out', value: moved('expired'), hint: 'In the last 30 days' },
        ]} />
      )}
      <Answers<CreditEntry, CreditLog> path="credit" label="Store credit" columns={COLUMNS} tabs={CREDIT_LABELS} onAnswer={setLog} reload={reload}
        search="Search customer, order or note" empty="No store credit yet." />
      {adjusting && <CreditDialog onSaved={() => reload.current?.()} onClose={() => setAdjusting(false)} />}
    </Stack>
  );
}
