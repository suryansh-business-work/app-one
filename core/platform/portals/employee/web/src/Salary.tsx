/** My salary: what HR agreed to pay now, the next change and the ones before, line by line. Only its person sees it. */
import { Card, formatDate, formatMoney, KeyValues, SectionHeader, useApi, useChoices, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { mePath, jsonList, num, str, type PayStructures } from './api.ts';
import { Empty, Loading, Problem } from './common.tsx';
import { LineCards, type PayLine } from './Payslips.tsx';

const since = (r: PortalRecord) => `From ${formatDate(str(r.values.effectiveFrom))}`;

function Figures({ structure }: Readonly<{ structure: PortalRecord }>) {
  const reasons = useChoices('pay-structures', 'reason');
  const v = structure.values;
  const currency = str(v.currency) || undefined;
  const money = (key: string) => (num(v[key]) === null ? null : formatMoney(num(v[key]), currency));
  return (
    <KeyValues
      columns={3}
      items={[
        ['Gross a month', money('grossMonthly')],
        ['Fixed', money('fixedMonthly')],
        ['Depends on targets', money('variableMonthly')],
        ['Deductions', money('deductionsMonthly')],
        ['Net a month', money('netMonthly')],
        ['Paid by the employer', money('employerMonthly')],
        ['Cost a year (CTC)', money('annualCtc')],
        ['Reason', str(v.reason) ? reasons.label(v.reason) : null],
      ]}
    />
  );
}

export function Salary({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const pay = useApi<PayStructures>(`${mePath(org.slug)}/pay`);

  if (pay.loading && !pay.data) return <Loading />;
  if (pay.error && !pay.data) return <Problem error={pay.error} retry={pay.reload} />;
  const { current, next, past } = pay.data!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What HR agreed to pay you. Payslips show what each month came to." />
      {!current && !next && <Empty>HR has not set your salary yet.</Empty>}
      {current && (
        <>
          <Card title={`Now · ${since(current)}`}><Figures structure={current} /></Card>
          <LineCards
            lines={jsonList<PayLine>(current.values.lines)}
            currency={str(current.values.currency) || undefined}
            labelOf={(l) => (l.targetLinked ? `${l.label} (depends on targets)` : l.label)}
          />
        </>
      )}
      {next && <Card title={`Next · ${since(next)}`}><Figures structure={next} /></Card>}
      {past.map((p) => <Card key={p.id} title={`Before · ${since(p)}`}><Figures structure={p} /></Card>)}
    </Stack>
  );
}
