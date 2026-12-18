/**
 * The expense dashboard over the ledger: what was spent, what is still owed to the people who paid, this month
 * against last, and where the money went: by category, by project or client, and by who paid. The ledger's own
 * filters narrow all of it.
 */
import { Card, formatMoney, SectionHeader, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { ledgerDashboardPath, ledgerNamesPath, optionsPath, type LedgerDashboard, type LedgerNames, type Options } from './api.ts';
import { Bars, Loading, Problem, thisMonth } from './common.tsx';
import { LedgerFilters, NO_FILTER, STATUSES } from './LedgerFilters.tsx';

export function ExpenseDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [filter, setFilter] = useState(() => ({ ...NO_FILTER, ...thisMonth() }));
  const data = useApi<LedgerDashboard>(ledgerDashboardPath(org.slug, filter));
  const options = useApi<Options>(optionsPath(org.slug));
  const names = useApi<LedgerNames>(ledgerNamesPath(org.slug));
  const label = (kind: string) => (key: string) => options.data?.[kind]?.find((o) => o.key === key)?.label ?? (key === 'UNSPECIFIED' ? 'Not set' : key);
  const named = (rows: Array<{ key: string; total: number }>, kind: string) => rows.map((r) => ({ ...r, key: label(kind)(r.key) }));

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Spend in the period, and what is still owed back." />
      <LedgerFilters value={filter} onChange={setFilter} options={options.data} names={names.data} />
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
                {STATUSES.map(({ value: k, label: l }) => <Stat key={k} label={l} value={formatMoney(d.byStatus[k]?.total ?? 0)} hint={`${d.byStatus[k]?.count ?? 0} expenses`} />)}
              </Box>
            </Card>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)', xl: 'repeat(3, 1fr)' } }}>
              <Card title="By category"><Bars label="By category" rows={named(d.byCategory, 'category')} format={formatMoney} /></Card>
              <Card title="By what it was for"><Bars label="By what it was for" rows={named(d.byRelatedType, 'related-type')} format={formatMoney} /></Card>
              <Card title="By project, client or event"><Bars label="By project, client or event" rows={d.byRelatedTo} format={formatMoney} /></Card>
              <Card title="By who paid"><Bars label="By who paid" rows={d.byPerson} format={formatMoney} /></Card>
              <Card title="By how it was paid back"><Bars label="By how it was paid back" rows={named(d.byCompensationMethod, 'compensation-method')} format={formatMoney} /></Card>
            </Box>
          </>
        );
      })()}
    </Stack>
  );
}
