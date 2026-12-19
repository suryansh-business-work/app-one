/**
 * One payment: the steps it went through, its amounts and ids, the invoices it pays, its refunds and everything that
 * happened to it, with its receipt and refund. One nobody heard of again is settled here by what the bank says.
 */
import { DetailDrawer, errorMessage, formatDate, formatDateTime, formatMoney, FormDialog, KeyValues, notifyError, PanelSection, StatusChip, useApi, usePortal, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { num, str } from './api.ts';
import { downloadPdf, paymentPath, sendReceipt, type PaymentDetailData } from './billing.ts';
import { attempt, Empty, Loaded, Status, useManager } from './common.tsx';
import { settlePayment, type PaymentStep } from './desk.ts';
import { Field } from './Field.tsx';
import { Row } from './Invoices.tsx';
import { leftToRefund, RefundDialog } from './RefundDialog.tsx';
import { Trail } from './Trail.tsx';

const TAKEN = ['success', 'partially-refunded', 'refunded'];

export function PaymentDrawer({ id, onClose, onChange }: Readonly<{ id: string; onClose: () => void; onChange: () => void }>) {
  const { org } = usePortal();
  const loaded = useApi<PaymentDetailData>(paymentPath(org.slug, id));
  const manager = useManager();
  const [refunding, setRefunding] = useState(false);
  const [settling, setSettling] = useState(false);
  const d = loaded.data;
  const v = d?.record.values ?? {};
  const taken = TAKEN.includes(str(v.status));
  const changed = () => { loaded.reload(); onChange(); };
  const waits = manager && str(v.status) === 'pending';
  return (
    <DetailDrawer
      open onClose={onClose} title={str(v.reference) || 'Payment'} subtitle={str(v.customer)} actions={d && <Status value={v.status} />}
      footer={waits ? <Button size="small" variant="contained" color="inherit" onClick={() => setSettling(true)}>Record what happened</Button> : taken && (
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
          {manager && leftToRefund(d!.record) > 0 && <Button size="small" variant="contained" color="inherit" onClick={() => setRefunding(true)}>Refund</Button>}
          {manager && str(v.customerEmail) && <Button size="small" color="inherit" onClick={() => void attempt(() => sendReceipt(org.slug, id), 'The receipt is on its way.', changed)}>Email receipt</Button>}
          <Button size="small" color="inherit" onClick={() => void downloadPdf(paymentPath(org.slug, id, '/receipt'), `receipt-${str(v.reference)}.pdf`).catch((e: unknown) => notifyError(errorMessage(e)))}>Receipt PDF</Button>
        </Stack>
      )}
    >
      <Loaded from={loaded}>{(detail) => <PaymentBody detail={detail} />}</Loaded>
      {settling && <SettleDialog id={id} reference={str(v.reference)} onClose={() => setSettling(false)} onDone={() => { setSettling(false); changed(); }} />}
      {refunding && <RefundDialog payment={d!.record} onClose={() => setRefunding(false)} onDone={() => { setRefunding(false); changed(); }} />}
    </DetailDrawer>
  );
}

const STEPS: Record<string, string> = { made: 'Payment asked for', received: 'Money received', failed: 'Payment failed', refunded: 'Money given back', matched: 'Matched to an invoice', receipt: 'Receipt sent' };
const STATES: Record<PaymentStep['state'], [string, Tone]> = { done: ['Done', 'good'], waiting: ['Waiting', 'warn'], stuck: ['Stuck', 'bad'], failed: ['Failed', 'bad'] };

/** The steps a payment goes through, each with where it stands. */
function Steps({ steps }: Readonly<{ steps: readonly PaymentStep[] }>) {
  return (
    <Box component="ol" aria-label="Steps of the payment" sx={{ m: 0, p: 0, listStyle: 'none' }}>
      {steps.map((s, i) => (
        <Box component="li" key={i}>
          <Row title={[STEPS[s.step] ?? s.step, typeof s.amount === 'number' && formatMoney(s.amount)].filter(Boolean).join(' · ')} note={[s.at && formatDateTime(s.at), s.by, s.why].filter(Boolean).join(' · ')}>
            <StatusChip label={STATES[s.state][0]} tone={STATES[s.state][1]} />
          </Row>
        </Box>
      ))}
    </Box>
  );
}

const OUTCOMES = [{ value: 'received', label: 'The money is here' }, { value: 'failed', label: 'It never came' }];

function SettleDialog({ id, reference, onClose, onDone }: Readonly<{ id: string; reference: string; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ outcome: 'received', reference: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (key: keyof typeof draft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));
  return (
    <FormDialog
      title={`What happened to ${reference}`} description="Look the payment up at your bank or gateway first." submitLabel="Record" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        await settlePayment(org.slug, id, draft);
        onDone();
      }}
    >
      <Field label="Outcome" value={draft.outcome} options={OUTCOMES} onChange={set('outcome')} error={errors.outcome} />
      <Field label="Bank reference" value={draft.reference} onChange={set('reference')} error={errors.reference} help="Needed when the money is here." />
      <Field label="Where you looked" rows={2} value={draft.note} onChange={set('note')} error={errors.note} />
    </FormDialog>
  );
}

/** What is known of a payment; the payment search shows the same. */
export function PaymentBody({ detail: d }: Readonly<{ detail: PaymentDetailData }>) {
  const v = d.record.values;
  const money = (key: string) => formatMoney(num(v[key]));
  return (
    <>
      {d.progress.stuckSince && <Alert severity="warning" sx={{ mb: 2 }}>{`Stuck: no answer about this payment since ${formatDate(d.progress.stuckSince.slice(0, 10))}.`}</Alert>}
      <PanelSection title="Steps"><Steps steps={d.progress.steps} /></PanelSection>
      <KeyValues items={[
        ['Total', money('total')], ['Refunded', formatMoney(num(v.refundedAmount) ?? 0)], ['Subtotal', money('subtotal')], ['Tax', money('tax')], ['Platform fee', money('fee')],
        ['Not matched to an invoice', formatMoney(d.free)], ['Paid', str(v.paidAt) && formatDateTime(str(v.paidAt))], ['Method', str(v.method)], ['Gateway', str(v.gateway)], ['Gateway order ID', str(v.gatewayOrderId)],
        ['Gateway payment ID', str(v.gatewayPaymentId)], ['Bank reference', str(v.bankReference)], ['Email', str(v.customerEmail)], ['For', str(v.description)], ['Error', str(v.error)],
      ]} />
      <PanelSection title="Invoices">
        {d.invoices.length === 0 ? <Empty>It pays no invoice.</Empty> : d.invoices.map((i) => <Row key={i.id} title={i.number} note={formatMoney(i.amount)}><Status value={i.status} /></Row>)}
      </PanelSection>
      <PanelSection title="Refunds">
        {d.refunds.length === 0 ? <Empty>No refund.</Empty> : d.refunds.map((r) => <Row key={r.id} title={`${str(r.values.reference)} · ${formatMoney(num(r.values.amount))}`} note={str(r.values.reason)}><Status value={r.values.status} /></Row>)}
      </PanelSection>
      <PanelSection title="What happened"><Trail steps={d.story} /></PanelSection>
    </>
  );
}
