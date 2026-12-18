/** What is to be paid when: approved releases and withdrawals nobody paid yet, by the day the payout schedule gives them. */
import { Card, formatDate, formatMoney, ScrollBox, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useEffect } from 'react';
import { duePath, type Due } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';

const many = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;

export function DueCard({ tick }: Readonly<{ tick: number }>) {
  const { org } = usePortal();
  const due = useApi<Due>(duePath(org.slug));
  const { reload, data: d } = due;
  useEffect(() => {
    if (tick) reload();
  }, [tick, reload]);
  return (
    <Card title="Due to pay">
      {due.error ? <Problem error={due.error} retry={reload} /> : !d ? <Loading /> : (
        <>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', mb: 1.5 }}>
            <Stat label="Due today or late" value={formatMoney(d.today.total)} hint={many(d.today.count)} />
            <Stat label="Due later" value={formatMoney(d.later.total)} hint={many(d.later.count)} />
          </Box>
          {d.rows.length === 0 ? <Empty>No payment is due.</Empty> : (
            <ScrollBox label="Due to pay">
              <Table size="small" aria-label="Due to pay">
                <TableHead>
                  <TableRow><TableCell>Pay on</TableCell><TableCell>Payee</TableCell><TableCell>From</TableCell><TableCell align="right">Amount</TableCell></TableRow>
                </TableHead>
                <TableBody>
                  {d.rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{formatDate(r.dueOn)} {r.late && <StatusChip label="Late" tone="bad" />}</TableCell>
                      <TableCell>{r.payee ?? '—'}</TableCell>
                      <TableCell>{r.module === 'payouts' ? 'Payment release' : 'Withdrawal'}</TableCell>
                      <TableCell align="right">{formatMoney(r.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </>
      )}
    </Card>
  );
}
