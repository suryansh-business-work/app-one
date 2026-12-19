/** The Referrals section: who sends friends to the shop, what those buy, and what the shop gave for it. */
import { Card, dates, Empty, formatDateTime, formatMoney, ScrollBox, SectionHeader, SpecChart, type DataColumn } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { useRef, useState } from 'react';
import type { Referral, Referrals } from '../api.ts';
import { RecordLink } from '../common.tsx';
import { FRIEND_LABELS } from '../labels.ts';
import { Answers, Chip, Off, plain, Tiles } from './Answers.tsx';

const rewardOf = (r: Referral) => (r.amount > 0 ? formatMoney(r.amount) : r.coupon);
const COLUMNS: Array<DataColumn<Referral>> = plain([
  { field: 'referrerName', header: 'Customer', hideable: false, render: (r) => <RecordLink section="customers" id={r.referrer}>{r.referrerName}</RecordLink> },
  { field: 'friendName', header: 'Friend', render: (r) => <RecordLink section="customers" id={r.friend}>{r.friendName}</RecordLink> },
  { field: 'status', header: 'Status', render: (r) => <Chip labels={FRIEND_LABELS} value={r.status} /> },
  { field: 'order', header: 'First order' },
  { field: 'value', header: 'Bought for', align: 'right', render: (r) => r.value > 0 && formatMoney(r.value) },
  { field: 'amount', header: 'Reward', align: 'right', value: rewardOf },
  { field: 'why', header: 'Why not' },
  { field: 'createdAt', header: 'Signed up', render: (r) => formatDateTime(r.createdAt) },
]);

function Top({ top }: Readonly<{ top: Referrals['top'] }>) {
  return (
    <Card title="Who sends the most friends">
      {top.length === 0 ? <Empty>Nobody sent a friend yet.</Empty> : (
        <ScrollBox label="Who sends the most friends">
          <Table size="small" aria-label="Who sends the most friends">
            <TableHead><TableRow><TableCell>Customer</TableCell><TableCell align="right">Friends</TableCell><TableCell align="right">Bought</TableCell><TableCell align="right">Their first orders</TableCell><TableCell align="right">Given</TableCell></TableRow></TableHead>
            <TableBody>
              {top.map((t) => (
                <TableRow key={t.customer}>
                  <TableCell><RecordLink section="customers" id={t.customer}>{t.name}</RecordLink></TableCell>
                  <TableCell align="right">{t.friends}</TableCell>
                  <TableCell align="right">{t.rewarded}</TableCell>
                  <TableCell align="right">{formatMoney(t.value)}</TableCell>
                  <TableCell align="right">{formatMoney(t.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollBox>
      )}
    </Card>
  );
}

export function ReferralsPage({ title }: Readonly<{ title: string }>) {
  const [report, setReport] = useState<Referrals | null>(null);
  const reload = useRef<(() => void) | null>(null);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Customers share their code from their account. When a friend’s first order is delivered and paid, they get the reward." />
      {report && !report.on && <Off>Customers get nothing for friends now.</Off>}
      {report && (
        <>
          <Tiles items={[
            { label: 'Friends who signed up', value: report.friends },
            { label: 'Friends who bought', value: report.bought, hint: `${report.conversion}% of them` },
            { label: 'Their first orders', value: formatMoney(report.value) },
            { label: 'Given as store credit', value: formatMoney(report.given) },
            { label: 'Waiting for their first order', value: report.waiting, hint: 'Friends who signed up and did not buy yet' },
            { label: 'Not counted', value: report.refused, hint: 'Such as the same phone number' },
            { label: 'Customers with a code', value: report.codes, hint: `${report.idle} sent nobody yet` },
          ]} />
          <Card>
            <SpecChart spec={{
              id: 'friends', title: 'Friends by month', description: 'Signed up and bought in the last 12 months', type: 'bar', axis: 'category', format: 'number', labels: report.months.map((m) => dates.formatMonth(m.month)),
              series: [{ key: 'joined', label: 'Signed up', data: report.months.map((m) => m.joined) }, { key: 'bought', label: 'Bought', data: report.months.map((m) => m.bought) }],
            }} />
          </Card>
          <Top top={report.top} />
        </>
      )}
      <Answers<Referral, Referrals> path="referrals" label="Friends" columns={COLUMNS} tabs={FRIEND_LABELS} onAnswer={setReport} reload={reload} search="Search customer, friend or order" empty="No friends here." />
    </Stack>
  );
}
