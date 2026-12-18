/** Round-offs: what rounding bills up to the next rupee added to each payment in the period, and in total. */
import { Card, formatDate, formatMoney, ScrollBox, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useState } from 'react';
import { roundOffsPath, type RoundOffs as Answer } from './api.ts';
import { Empty, Loading, Problem, RangePicker, thisMonth } from './common.tsx';

export function RoundOffs({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [range, setRange] = useState(thisMonth);
  const data = useApi<Answer>(roundOffsPath(org.slug, range.from, range.to));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Bills are rounded up to the next rupee; this is what that added." actions={<RangePicker from={range.from} to={range.to} onChange={setRange} />} />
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
                      <TableCell align="right">Total</TableCell>
                      <TableCell align="right">Round-off</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.data.rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>{formatDate(r.day)}</TableCell>
                        <TableCell>{r.reference ?? '—'}</TableCell>
                        <TableCell>{r.customer ?? '—'}</TableCell>
                        <TableCell align="right">{formatMoney(r.total)}</TableCell>
                        <TableCell align="right">{formatMoney(r.roundOff)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
            )}
          </Card>
        </>
      )}
    </Stack>
  );
}
