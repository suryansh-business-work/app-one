/** Cancellations of a period: what customers had paid, what went back, what the business kept by its rule and what still waits, by month and by reason. */
import { Card, dates, formatDate, formatMoney, orgCurrency, PartsChart, SectionHeader, TrendChart, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { Loaded, RangePicker, Rows, thisMonth, Tiles, type Cell } from './common.tsx';
import { cancellationsPath, type Cancellations as Answer } from './desk.ts';

type Row = Answer['rows'][number];
const money = (label: string, key: 'paid' | 'back' | 'kept' | 'waiting'): Cell<Row> => ({ label, value: (r) => formatMoney(r[key]), align: 'right' });
const COLUMNS: Array<Cell<Row>> = [
  { label: 'Day', value: (r) => formatDate(r.day) },
  { label: 'Cancelled', value: (r) => `${r.from === 'order' ? 'Order' : 'Refund'} ${r.what}` },
  { label: 'Customer', value: (r) => r.customer || '—' },
  { label: 'Reason', value: (r) => r.reason || '—' },
  money('Paid', 'paid'), money('Back', 'back'), money('Kept', 'kept'), money('Waiting', 'waiting'),
];

/** The first day of the month five months ago, so a trend shows from the start. */
const halfYear = () => {
  const now = thisMonth();
  return { from: dates.firstDayOf(dates.shiftMonth(dates.monthOf(now.to), -5)), to: now.to };
};

export function Cancellations({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [range, setRange] = useState(halfYear);
  const answer = useApi<Answer>(cancellationsPath(org.slug, range.from, range.to));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What cancelled orders and bookings cost, and what was kept of them." actions={<RangePicker {...range} onChange={setRange} />} />
      <Loaded from={answer}>
        {(d) => (
          <>
            <Tiles items={[['Cancellations', d.count], ['Had been paid', formatMoney(d.paid)], ['Given back', formatMoney(d.back)], ['Kept', formatMoney(d.kept), 'By the cancellation rule'], ['Still to give back', formatMoney(d.waiting)]]} />
            {d.count > 0 && (
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
                <Card title="By month">
                  <TrendChart title="Cancelled by month" type="bar" axis="category" labels={d.byMonth.map((m) => dates.formatMonth(m.key))} series={[{ key: 'total', label: 'Paid for what was cancelled', data: d.byMonth.map((m) => m.total) }]} format="currency" currency={orgCurrency()} />
                </Card>
                <Card title="By reason"><PartsChart title="Cancelled by reason" parts={d.byReason.map((r) => ({ label: r.key, value: r.count }))} /></Card>
              </Box>
            )}
            <Card title="Each cancellation"><Rows label="Each cancellation" rows={d.rows} columns={COLUMNS} keyOf={(r) => `${r.from}-${r.id}`} empty="Nothing was cancelled in this period." /></Card>
          </>
        )}
      </Loaded>
    </Stack>
  );
}
