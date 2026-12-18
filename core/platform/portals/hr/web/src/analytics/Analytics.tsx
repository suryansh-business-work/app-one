/** HR analytics: who joined and left, leave and how fast it is decided, against the same number of days before. */
import { Card, PartsChart, ScrollBox, SectionHeader, Stat, TrendChart, dates, formatDate, formatValue, useApi, useChoices } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { hrApi, type Analytics as Answer, type Counted } from '../api.ts';
import { Choice, Loaded, NoAccess, useHr, useParam } from '../common.tsx';
import { BANK_STATUS, LEAVE_STATUS, TENURE, label } from '../labels.ts';

const PERIODS: Array<[string, string]> = [['30', 'Last 30 days'], ['90', 'Last 90 days'], ['180', 'Last 180 days'], ['365', 'Last 365 days']];

export function Analytics({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [asked, setAsked] = useParam('days');
  const days = PERIODS.some(([d]) => d === asked) ? asked! : '90';
  const state = useApi<Answer>(canAct ? hrApi(org, `analytics?days=${days}`) : null);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who joined and left, leave and how fast it is decided, and who the team is made of." />
      <Box sx={{ maxWidth: 260 }}><Choice label="Period" value={days} onChange={setAsked} options={PERIODS} /></Box>
      <Loaded state={state}>
        {(a) => a.months.every((m) => m.headcount === 0 && m.joiners === 0)
          ? <Typography color="text.secondary">Nothing to show yet. The figures start with the first employee.</Typography>
          : <Figures a={a} />}
      </Loaded>
    </Stack>
  );
}

const GRID = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2 } as const;
const STATS = { display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 } as const;

/** "+3 on the 90 days before"; shares compare in percentage points. Nothing without both figures. */
function compared(now: number | null, before: number | null, days: number, share?: boolean): string | undefined {
  if (now === null || before === null) return undefined;
  const by = dates.roundDays((now - before) * (share ? 100 : 1));
  if (by === 0) return `Same as the ${days} days before`;
  return `${by > 0 ? '+' : ''}${formatValue(by, 'number')}${share ? ' points' : ''} on the ${days} days before`;
}

function Figures({ a }: Readonly<{ a: Answer }>) {
  const employment = useChoices('employees', 'employmentType');
  const leaveTypes = useChoices('leave', 'leaveType');
  const { current: now, previous: before, days } = a;
  const figure = (name: string, key: keyof typeof now, share?: boolean) => {
    const value = now[key];
    return <Stat label={name} value={formatValue(value, share ? 'percent' : 'number')} hint={compared(value, before[key], days, share)} />;
  };
  const parts = (rows: Counted, name: (key: string) => string) => rows.map((r) => ({ label: name(r.key) || 'Not set', value: r.count }));
  const months = a.months.map((m) => dates.formatMonth(m.month));
  const trend = { axis: 'category' as const, labels: months };
  return (
    <Stack spacing={2}>
      <Typography color="text.secondary">
        {`${formatDate(a.from)} to ${formatDate(a.to)}, compared with ${formatDate(a.previousFrom)} to ${formatDate(a.previousTo)}.`}
      </Typography>
      <Box sx={STATS} role="group" aria-label="In this period">
        {figure('Head count', 'headcount')}
        {figure('Joined', 'joiners')}
        {figure('Left', 'leavers')}
        {figure('Attrition', 'attrition', true)}
        {figure('Leave requests', 'leaveRequests')}
        {figure('Days of leave taken', 'leaveDays')}
        {figure('Leave approved', 'approvalRate', true)}
        {figure('Days to decide leave', 'decisionDays')}
      </Box>
      <Box sx={STATS} role="group" aria-label="Right now">
        <Stat label="On notice" value={a.waiting.onNotice} />
        <Stat label="Leave waiting" value={a.waiting.leave} />
        <Stat label="Bank changes waiting" value={a.waiting.bank} />
      </Box>
      <Box sx={GRID}>
        <TrendChart title="Head count by month" description="On the last day of each month, or today." {...trend}
          series={[{ key: 'headcount', label: 'People', data: a.months.map((m) => m.headcount) }]} />
        <TrendChart title="Joined and left by month" type="bar" {...trend}
          series={[{ key: 'joiners', label: 'Joined', data: a.months.map((m) => m.joiners) }, { key: 'leavers', label: 'Left', data: a.months.map((m) => m.leavers) }]} />
        <TrendChart title="Leave taken by month" description="Days of approved leave." type="bar" {...trend}
          series={[{ key: 'leaveDays', label: 'Days', data: a.months.map((m) => m.leaveDays) }]} />
        <Departments rows={a.departments} />
        <Card><PartsChart title="People by employment type" parts={parts(a.byType, (k) => employment.label(k))} /></Card>
        <Card><PartsChart title="People by time here" parts={parts(a.byTenure, (k) => label(TENURE, k))} /></Card>
        <Card><PartsChart title="Leave requests by answer" parts={parts(a.leaveByStatus, (k) => label(LEAVE_STATUS, k))} /></Card>
        <Card><PartsChart title="Days of leave by type" parts={parts(a.leaveDaysByType.map((r) => ({ key: r.key, count: r.days })), (k) => leaveTypes.label(k))} /></Card>
        <Card><PartsChart title="Bank changes by answer" parts={parts(a.bankByStatus, (k) => label(BANK_STATUS, k))} /></Card>
      </Box>
    </Stack>
  );
}

function Departments({ rows }: Readonly<{ rows: Answer['departments'] }>) {
  return (
    <Card title="Departments">
      <ScrollBox label="Departments">
        <Table size="small" aria-label="Departments">
          <TableHead><TableRow>{['Department', 'People', 'Joined', 'Left'].map((h, i) => <TableCell key={h} align={i ? 'right' : 'left'}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>
            {rows.map((d) => (
              <TableRow key={d.name}>
                <TableCell>{d.name || 'No department'}</TableCell>
                <TableCell align="right">{d.headcount}</TableCell>
                <TableCell align="right">{d.joiners}</TableCell>
                <TableCell align="right">{d.leavers}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </Card>
  );
}
