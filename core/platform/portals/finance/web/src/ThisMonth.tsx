/** This month so far against the same days of last month: money in, money back, spend and what is left. */
import { Card, formatDate, formatMoney, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { Loaded, Rows, Tiles, type Cell } from './common.tsx';
import { monthPath, type MonthAnswer, type MonthRow } from './desk.ts';

/** Every figure's name, and whether more of it is good news. */
const NAMES: Record<string, [label: string, moreIsGood: boolean]> = {
  received: ['Received', true], refunded: ['Refunded', false], net: ['Net revenue', true], spent: ['Spent', false], left: ['Left after spend', true],
  paidOut: ['Paid out', true], payments: ['Payments', true], failed: ['Failed payments', false],
};
const nameOf = (r: MonthRow): [string, boolean] => NAMES[r.key] ?? [r.key, true];
const show = (r: MonthRow, n: number) => (r.money ? formatMoney(n) : String(n));
const change = (pct: number) => `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}%`;

function Change({ row: r }: Readonly<{ row: MonthRow }>) {
  if (r.deltaPct === null) return <>—</>;
  const [, moreIsGood] = nameOf(r);
  return <StatusChip label={change(r.deltaPct)} tone={r.deltaPct === 0 ? 'neutral' : r.deltaPct > 0 === moreIsGood ? 'good' : 'bad'} />;
}

const COLUMNS: Array<Cell<MonthRow>> = [
  { label: 'Figure', value: (r) => nameOf(r)[0] },
  { label: 'This month', value: (r) => show(r, r.value), align: 'right' },
  { label: 'Last month', value: (r) => show(r, r.before), align: 'right' },
  { label: 'Change', value: (r) => <Change row={r} />, align: 'right' },
];

export function ThisMonth({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const month = useApi<MonthAnswer>(monthPath(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The month so far, against the same days of last month." />
      <Loaded from={month}>
        {(d) => (
          <>
            <Tiles items={d.rows.filter((r) => ['net', 'spent', 'left'].includes(r.key)).map((r) => [nameOf(r)[0], show(r, r.value), `${show(r, r.before)} last month`])} />
            <Card title={`${formatDate(d.from)} to ${formatDate(d.to)}`}>
              <Rows label="This month against last month" rows={d.rows} columns={COLUMNS} keyOf={(r) => r.key} empty="" />
            </Card>
          </>
        )}
      </Loaded>
    </Stack>
  );
}
