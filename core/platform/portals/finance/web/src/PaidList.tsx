/** Money already sent (payment releases, withdrawals or transfers), each with the payment statement its payee gets. */
import { errorMessage, formatMoney, notifyError, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import { financeApi, num, str } from './api.ts';
import { downloadPdf } from './billing.ts';
import { Queue, type Column } from './common.tsx';

const COLUMNS: Column[] = [
  { label: 'Paid to', value: (r) => str(r.values.payee) || str(r.values.recipient) },
  { label: 'Bank reference', value: (r) => str(r.values.utr) || str(r.values.payoutReference) || '—' },
  { label: 'Amount', value: (r) => formatMoney(num(r.values.approvedAmount) ?? num(r.values.amount)), align: 'right' },
];

export function PaidList({ module, tick }: Readonly<{ module: 'payouts' | 'withdrawals' | 'transfers'; tick: number }>) {
  const { org } = usePortal();
  const save = (r: PortalRecord) => void downloadPdf(`${financeApi(org.slug)}/statements/${module}/${encodeURIComponent(r.id)}`, `statement-${r.id}.pdf`).catch((e: unknown) => notifyError(errorMessage(e)));
  return <Queue title="Paid" module={module} status="paid" columns={COLUMNS} empty="Nothing is paid yet." tick={tick} action={(r) => <Button size="small" color="inherit" onClick={() => save(r)}>Statement PDF</Button>} />;
}
