/** One payment: its amounts and ids, the invoices it pays, its refunds and everything that happened to it, with its receipt and refund. */
import { DetailDrawer, errorMessage, formatDateTime, formatMoney, KeyValues, notifyError, notifySuccess, PanelSection, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { num, str } from './api.ts';
import { downloadPdf, paymentPath, sendReceipt, type PaymentDetailData } from './billing.ts';
import { Empty, Loading, Problem, Status, useManager } from './common.tsx';
import { Row } from './Invoices.tsx';
import { leftToRefund, RefundDialog } from './RefundDialog.tsx';
import { Trail } from './Trail.tsx';

const TAKEN = ['success', 'partially-refunded', 'refunded'];

export function PaymentDrawer({ id, onClose, onChange }: Readonly<{ id: string; onClose: () => void; onChange: () => void }>) {
  const { org } = usePortal();
  const loaded = useApi<PaymentDetailData>(paymentPath(org.slug, id));
  const manager = useManager();
  const [refunding, setRefunding] = useState(false);
  const d = loaded.data;
  const v = d?.record.values ?? {};
  const taken = TAKEN.includes(str(v.status));
  const changed = () => { loaded.reload(); onChange(); };
  const run = async (work: Promise<unknown>, done: string) => {
    try {
      await work;
      notifySuccess(done);
      changed();
    } catch (error) {
      notifyError(errorMessage(error));
    }
  };
  return (
    <DetailDrawer
      open onClose={onClose} title={str(v.reference) || 'Payment'} subtitle={str(v.customer)} actions={d && <Status value={v.status} />}
      footer={taken && (
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
          {manager && leftToRefund(d!.record) > 0 && <Button size="small" variant="contained" color="inherit" onClick={() => setRefunding(true)}>Refund</Button>}
          {manager && str(v.customerEmail) && <Button size="small" color="inherit" onClick={() => void run(sendReceipt(org.slug, id), 'The receipt is on its way.')}>Email receipt</Button>}
          <Button size="small" color="inherit" onClick={() => void downloadPdf(paymentPath(org.slug, id, '/receipt'), `receipt-${str(v.reference)}.pdf`).catch((e: unknown) => notifyError(errorMessage(e)))}>Receipt PDF</Button>
        </Stack>
      )}
    >
      {!d ? (loaded.error ? <Problem error={loaded.error} retry={loaded.reload} /> : <Loading />) : <PaymentBody detail={d} />}
      {refunding && <RefundDialog payment={d!.record} onClose={() => setRefunding(false)} onDone={() => { setRefunding(false); changed(); }} />}
    </DetailDrawer>
  );
}

/** What is known of a payment; the payment search shows the same. */
export function PaymentBody({ detail: d }: Readonly<{ detail: PaymentDetailData }>) {
  const v = d.record.values;
  const money = (key: string) => formatMoney(num(v[key]));
  return (
    <>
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
