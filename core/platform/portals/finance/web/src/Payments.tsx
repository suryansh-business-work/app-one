/**
 * Payments: what the business took in a period, and every payment with its detail, receipt, refunds and the invoices
 * it pays. The totals and the PDF follow the search and filters of the list.
 */
import { Card, errorMessage, formatMoney, ModuleDataTable, notifyError, SectionHeader, Stat, useApi, usePortal, UrlTabs, type TableQuery } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { financeApi, str } from './api.ts';
import { downloadPdf, queryPath, type PaymentTotals } from './billing.ts';
import { Loading, Log, Problem, RangePicker, ReadOnlyNote, thisMonth, useManager } from './common.tsx';
import { PaymentDrawer } from './PaymentDetail.tsx';

/** The table's search and one-value filters as the totals take them. */
export function wordsOf(query: TableQuery): { q: string; status: string; method: string } {
  const of = (field: string) => {
    const f = query.filters.find((x) => x.field === field);
    return f?.value ?? f?.values?.[0] ?? '';
  };
  return { q: query.search, status: of('status'), method: of('method') };
}

const many = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;

export function Payments({ title }: Readonly<{ title: string }>) {
  const manager = useManager();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Payments taken, their detail, and refunds against them." />
      {!manager && <ReadOnlyNote />}
      <UrlTabs label="Payments" items={[{ value: 'list', label: 'Payments', content: <PaymentList /> }, { value: 'records', label: 'Add or correct', content: <Log module="payments" title="Payment records" /> }]} />
    </Stack>
  );
}

function PaymentList() {
  const { org, definition } = usePortal();
  const [range, setRange] = useState(thisMonth);
  const [words, setWords] = useState({ q: '', status: '', method: '' });
  const [open, setOpen] = useState<string | null>(null);
  const refetch = useRef<(() => void) | null>(null);
  const api = `${financeApi(org.slug)}/payments`;
  const chosen = { ...words, ...range };
  const totals = useApi<PaymentTotals>(queryPath(`${api}/summary`, chosen));
  const t = totals.data;
  const pdf = () => void downloadPdf(queryPath(`${api}/pdf`, chosen), `payments-${range.from}-${range.to}.pdf`).catch((e: unknown) => notifyError(errorMessage(e)));
  return (
    <Stack spacing={2}>
      <Card title="Totals" action={<Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}><RangePicker {...range} onChange={setRange} /><Button size="small" color="inherit" onClick={pdf}>Download PDF</Button></Stack>}>
        {totals.error ? <Problem error={totals.error} retry={totals.reload} /> : !t ? <Loading /> : (
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <Stat label="Received" value={formatMoney(t.received.total)} hint={many(t.received.count)} />
            <Stat label="Refunded" value={formatMoney(t.refunded.total)} hint={many(t.refunded.count)} />
            <Stat label="Kept" value={formatMoney(t.net)} />
            <Stat label="Pending" value={formatMoney(t.pending.total)} hint={many(t.pending.count)} />
            <Stat label="Failed" value={formatMoney(t.failed.total)} hint={many(t.failed.count)} />
          </Box>
        )}
      </Card>
      <ModuleDataTable
        module={definition.modules.find((m) => m.id === 'payments')!}
        tableId="finance.payments"
        refetchRef={refetch}
        rowLabel={(r) => str(r.values.reference)}
        onRowClick={(r) => setOpen(r.id)}
        onQueryChange={(q) => setWords(wordsOf(q))}
        emptyText="No payment matches."
      />
      {open && <PaymentDrawer key={open} id={open} onClose={() => setOpen(null)} onChange={() => { totals.reload(); refetch.current!(); }} />}
    </Stack>
  );
}
