/** The team calendar: holidays, weekly days off, my leave and my colleagues' leave, a month at a time. */
import { Card, dates, formatDate, MonthCalendar, SectionHeader, useApi, useChoices, usePortal, type CalendarEvent } from '@dashapp/platform-ui';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { calendarPath, type MonthView } from './api.ts';
import { Empty, HALF_DAYS, Loading, Problem } from './common.tsx';

/** What the month view shows as calendar chips: holidays first, then leave (mine accent, others violet, pending muted). */
export function eventsOf(view: MonthView, kindOf: (type: string) => string): CalendarEvent[] {
  const holidays: CalendarEvent[] = view.holidays.map((h) => ({
    id: `holiday-${h.date}`,
    from: h.date,
    to: h.date,
    title: h.optional ? `${h.name} (optional)` : h.name,
    tone: 'success',
  }));
  const leave: CalendarEvent[] = view.leave.map((l) => {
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
  return [...holidays, ...leave];
}

export function TeamCalendar({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const kinds = useChoices('leave-requests', 'leaveType');
  const [month, setMonth] = useState(() => dates.monthOf(dates.todayKey()));
  const view = useApi<MonthView>(calendarPath(org.slug, month));
  const data = view.data?.month === month ? view.data : null;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Holidays, weekly days off and the leave of the people you work with." />
      {view.error && <Problem error={view.error} retry={view.reload} />}
      {!data && view.loading ? <Loading /> : (
        <>
          <Card>
            <MonthCalendar month={month} onMonth={setMonth} events={data ? eventsOf(data, kinds.label) : []} weeklyOffs={data?.weeklyOffs ?? []} />
          </Card>
          <Card title="Holidays this month">
            {!data || data.holidays.length === 0 ? <Empty>No holidays this month.</Empty> : (
              <List dense disablePadding>
                {data.holidays.map((h) => (
                  <ListItem key={h.date} disableGutters>
                    <ListItemText primary={h.name} secondary={`${formatDate(h.date)}${h.optional ? ' · optional' : ''}`} />
                  </ListItem>
                ))}
              </List>
            )}
          </Card>
        </>
      )}
    </Stack>
  );
}
