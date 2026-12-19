/** Round-offs: what rounding bills up to a whole amount added to each payment in the period, and in total. Each opens its payment. */
import { Card, formatDate, formatMoney, ScrollBox, SectionHeader, Stat, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { roundOffsPath, type RoundOffs as Answer } from './api.ts';
import { Empty, Loading, Problem, RangePicker, Status, thisMonth } from './common.tsx';
import { Field } from './Field.tsx';
import { PaymentDrawer } from './PaymentDetail.tsx';

const STATUSES = [{ value: '', label: 'All' }, { value: 'success', label: 'Successful' }, { value: 'partially-refunded', label: 'Part refunded' }, { value: 'refunded', label: 'Refunded' }];

export function RoundOffs({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const [range, setRange] = useState(thisMonth);
  const [words, setWords] = useState({ q: '', status: '', method: '' });
  const [open, setOpen] = useState<string | null>(null);
  const q = useDebounced(words.q, 300);
  const data = useApi<Answer>(roundOffsPath(org.slug, { ...range, ...words, q }));
  const methods = definition.modules.find((m) => m.id === 'payments')!.fields.find((f) => f.key === 'method')!.options!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Bills are rounded up to a whole amount; this is what that added." actions={<RangePicker from={range.from} to={range.to} onChange={setRange} />} />
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <Field label="Payment or customer" type="search" value={words.q} onChange={(next) => setWords((w) => ({ ...w, q: next }))} />
        <Field label="Status" value={words.status} onChange={(status) => setWords((w) => ({ ...w, status }))} options={STATUSES} />
        <Field label="Method" value={words.method} onChange={(method) => setWords((w) => ({ ...w, method }))} options={[{ value: '', label: 'All' }, ...methods]} />
      </Box>
      {data.error && !data.data ? <Problem error={data.error} retry={data.reload} /> : !data.data ? <Loading /> : (
        <>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
            <Stat label="Round-off in the period" value={formatMoney(data.data.total)} />
            <Stat label="Payments rounded" value={data.data.count} />
          </Box>
          <Card>
            {data.data.rows.length === 0 ? <Empty>No payment was rounded in this period.</Empty> : (
              <ScrollBox label="Round-offs">
                <Table size="small" aria-label="Round-offs">
                  <TableHead>
                    <TableRow>
                      <TableCell>Day</TableCell>
                      <TableCell>Payment</TableCell>
                      <TableCell>Customer</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell align="right">Total</TableCell>
                      <TableCell align="right">Round-off</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.data.rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>{formatDate(r.day)}</TableCell>
                        <TableCell>{r.reference ?? '—'}</TableCell>
                        <TableCell>{r.customer ?? '—'}</TableCell>
                        <TableCell><Status value={r.status} /></TableCell>
                        <TableCell align="right">{formatMoney(r.total)}</TableCell>
                        <TableCell align="right">{formatMoney(r.roundOff)}</TableCell>
                        <TableCell align="right"><Button size="small" color="inherit" aria-label={`Open ${r.reference ?? 'the payment'}`} onClick={() => setOpen(r.id)}>Open</Button></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
            )}
          </Card>
        </>
      )}
      {open && <PaymentDrawer id={open} onClose={() => setOpen(null)} onChange={data.reload} />}
    </Stack>
  );
}
