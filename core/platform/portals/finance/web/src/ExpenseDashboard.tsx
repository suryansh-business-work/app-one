/**
 * The expense dashboard over the ledger: what was spent, what is still owed to the people who paid, this month
 * against last, and where the money went.
 */
import { Card, formatMoney, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { ledgerDashboardPath, optionsPath, type LedgerDashboard, type Options } from './api.ts';
import { Bars, Loading, Problem, RangePicker, thisMonth } from './common.tsx';

const STATUSES: Array<[string, string]> = [['pending', 'Not paid back'], ['partial', 'Partly paid back'], ['full', 'Paid back'], ['rejected', 'Will not be paid back']];

export function ExpenseDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [range, setRange] = useState(thisMonth);
  const data = useApi<LedgerDashboard>(ledgerDashboardPath(org.slug, range.from, range.to));
  const options = useApi<Options>(optionsPath(org.slug));
  const label = (kind: string) => (key: string) => options.data?.[kind]?.find((o) => o.key === key)?.label ?? (key === 'UNSPECIFIED' ? 'Not set' : key);
  const named = (rows: Array<{ key: string; total: number }>, kind: string) => rows.map((r) => ({ ...r, key: label(kind)(r.key) }));

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Spend in the period, and what is still owed back." actions={<RangePicker from={range.from} to={range.to} onChange={setRange} />} />
      {data.error && !data.data ? <Problem error={data.error} retry={data.reload} /> : !data.data ? <Loading /> : (() => {
        const d = data.data.dashboard;
        return (
          <>
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
              <Stat label="Spent in the period" value={formatMoney(d.total)} hint={`${d.count} expenses`} />
              <Stat label="Net of refunds" value={formatMoney(data.data.summary.net)} />
              <Stat label="Paid back" value={formatMoney(d.totalCompensation)} />
              <Stat label="Still owed back" value={formatMoney(d.pendingCompensation)} />
              <Stat label="This month" value={formatMoney(d.currentMonth)} />
              <Stat label="Last month" value={formatMoney(d.previousMonth)} />
            </Box>
            <Card title="By where it stands">
              <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
                {STATUSES.map(([k, l]) => <Stat key={k} label={l} value={formatMoney(d.byStatus[k]?.total ?? 0)} hint={`${d.byStatus[k]?.count ?? 0} expenses`} />)}
              </Box>
            </Card>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
              <Card title="By category"><Bars label="By category" rows={named(d.byCategory, 'category')} format={formatMoney} /></Card>
              <Card title="By what it was for"><Bars label="By what it was for" rows={named(d.byRelatedType, 'related-type')} format={formatMoney} /></Card>
              <Card title="By how it was paid back"><Bars label="By how it was paid back" rows={named(d.byCompensationMethod, 'compensation-method')} format={formatMoney} /></Card>
            </Box>
          </>
        );
      })()}
    </Stack>
  );
}
