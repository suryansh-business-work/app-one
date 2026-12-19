/**
 * The team calendar: holidays, weekly days off, leave, my pay days and the days my targets are due, a month at a time,
 * with the same days as a list below. The month is in the page's address, so it can be shared as a link.
 */
import {
  Card, dates, formatDate, MonthCalendar, SectionHeader, sectionPath, useApi, useChoices, useParam, usePortal, type CalendarEvent,
} from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import { calendarPath, type MonthView, type PayDay } from './api.ts';
import { Empty, HALF_DAYS, Loading, Problem } from './common.tsx';

/** One thing of the month: a chip in the grid, a line in the list, and the page that has more about it. */
export type MonthEvent = CalendarEvent & { section?: string };

const PAY: Record<PayDay['status'], (month: string) => string> = {
  paid: (month) => `Salary of ${month} paid`,
  scheduled: (month) => `Salary of ${month}`,
  expected: (month) => `Salary of ${month} (expected)`,
};

/** Holidays first, then pay days and targets, then leave (mine accent, others violet, pending muted). */
export function eventsOf(view: MonthView, kindOf: (type: string) => string): MonthEvent[] {
  const holidays: MonthEvent[] = view.holidays.map((h) => ({
    id: `holiday-${h.date}`,
    from: h.date,
    to: h.date,
    title: h.optional ? `${h.name} (optional)` : h.name,
    tone: 'success',
  }));
  const pay: MonthEvent[] = view.payDays.map((p) => ({
    id: `pay-${p.month}`,
    from: p.date,
    to: p.date,
    title: PAY[p.status](dates.formatMonth(p.month)),
    tone: p.status === 'expected' ? 'muted' : 'success',
    section: p.status === 'expected' ? undefined : 'payslips',
  }));
  const targets: MonthEvent[] = view.targets.map((t) => ({
    id: `target-${t.id}`,
    from: t.date,
    to: t.date,
    title: `${t.late ? 'Late' : 'Due'}: ${t.title}`,
    tone: 'warning',
    section: 'targets',
  }));
  const leave: MonthEvent[] = view.leave.map((l) => {
    const kind = l.leaveType ? kindOf(l.leaveType) : 'Leave';
    const half = l.halfDay ? `, ${HALF_DAYS[l.halfDay]?.toLowerCase() ?? l.halfDay}` : '';
    const who = l.mine ? 'You' : l.name;
    return {
      id: l.id,
      from: l.from,
      to: l.to,
      title: `${who}: ${kind}${half}${l.status === 'pending' ? ' (pending)' : ''}`,
      tone: l.status === 'pending' ? 'muted' : l.mine ? 'accent' : 'violet',
    };
  });
  return [...holidays, ...pay, ...targets, ...leave];
}

/** The month as a list, by day. */
function Agenda({ events }: Readonly<{ events: MonthEvent[] }>) {
  const { org } = usePortal();
  const byDay = events.toSorted((a, b) => a.from.localeCompare(b.from));
  return (
    <List dense disablePadding aria-label="Agenda">
      {byDay.map((e) => (
        <ListItem key={e.id} disableGutters>
          <ListItemText
            primary={e.section ? <Link variant="body2" href={sectionPath(org.slug, e.section)}>{e.title}</Link> : e.title}
            secondary={e.from === e.to ? formatDate(e.from) : `${formatDate(e.from)} – ${formatDate(e.to)}`}
          />
        </ListItem>
      ))}
    </List>
  );
}

export function TeamCalendar({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const kinds = useChoices('leave-requests', 'leaveType');
  const [asked, setMonth] = useParam('month');
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : dates.monthOf(dates.todayKey());
  const view = useApi<MonthView>(calendarPath(org.slug, month));
  const events = view.data?.month === month ? eventsOf(view.data, kinds.label) : null;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Holidays, days off, pay days, targets that are due and the leave of the people you work with." />
      {view.error && <Problem error={view.error} retry={view.reload} />}
      {!events && view.loading ? <Loading /> : (
        <>
          <Card>
            <MonthCalendar month={month} onMonth={setMonth} events={events ?? []} weeklyOffs={view.data?.weeklyOffs ?? []} />
          </Card>
          <Card title="This month as a list">
            {events?.length ? <Agenda events={events} /> : <Empty>Nothing in this month.</Empty>}
          </Card>
        </>
      )}
    </Stack>
  );
}
