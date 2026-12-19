import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Close from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import {
  addDays, addMonths, addWeeks, addYears, eachDayOfInterval, endOfDay, endOfMonth, endOfWeek, endOfYear, isSameDay,
  isSameMonth, parseISO, startOfDay, startOfMonth, startOfWeek, startOfYear,
} from 'date-fns';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatPattern } from '../i18n/formats.ts';
import { msg, t, tn } from '../i18n/texts.ts';
import { TOUCH, tokens } from '../theme.ts';

export type CalendarView = 'day' | 'week' | 'month' | 'year' | 'agenda';
export type CalEvent = {
  id: string;
  title: string;
  /** ISO date-time, or YYYY-MM-DD for an all-day item. */
  start: string;
  end?: string | null;
  done?: boolean;
  subtitle?: string;
};
export type Urgency = 'done' | 'overdue' | 'soon' | 'later';

const format = formatPattern;
const WEEK = { weekStartsOn: 1 } as const;
const AGENDA_DAYS = 30;
export const VIEW_LABELS: Readonly<Record<CalendarView, string>> = { day: msg('Day'), week: msg('Week'), month: msg('Month'), year: msg('Year'), agenda: msg('Upcoming') };
const URGENCY_COLOR: Readonly<Record<Urgency, string>> = { done: tokens.textMuted, overdue: tokens.error, soon: tokens.warning, later: tokens.success };
export const URGENCY_LABEL: Readonly<Record<Urgency, string>> = { done: msg('Done'), overdue: msg('Overdue'), soon: msg('Due within a day'), later: msg('Later') };

export const isAllDay = (e: CalEvent) => /^\d{4}-\d{2}-\d{2}$/.test(e.start);
export const startOf = (e: CalEvent) => parseISO(e.start);

/** Done (grey), overdue (red), due within 24 hours (amber) or later (green). An all-day item is due at the day's end. */
export function dueUrgency(event: CalEvent, now = new Date()): Urgency {
  if (event.done) return 'done';
  const due = isAllDay(event) ? endOfDay(startOf(event)) : startOf(event);
  const ms = due.getTime() - now.getTime();
  if (ms < 0) return 'overdue';
  return ms <= 24 * 3600_000 ? 'soon' : 'later';
}

/** The first and last moment a view shows around `date`. */
export function viewRange(view: CalendarView, date: Date): { from: Date; to: Date } {
  switch (view) {
    case 'day': return { from: startOfDay(date), to: endOfDay(date) };
    case 'week': return { from: startOfWeek(date, WEEK), to: endOfWeek(date, WEEK) };
    case 'year': return { from: startOfYear(date), to: endOfYear(date) };
    case 'agenda': return { from: startOfDay(date), to: endOfDay(addDays(date, AGENDA_DAYS - 1)) };
    default: return { from: startOfWeek(startOfMonth(date), WEEK), to: endOfWeek(endOfMonth(date), WEEK) };
  }
}

/** The date one view-step before (-1) or after (1). */
export function stepDate(view: CalendarView, date: Date, by: -1 | 1): Date {
  switch (view) {
    case 'day': return addDays(date, by);
    case 'week': return addWeeks(date, by);
    case 'year': return addYears(date, by);
    case 'agenda': return addDays(date, by * AGENDA_DAYS);
    default: return addMonths(date, by);
  }
}

/** "December 2026", "7 – 13 Dec 2026", "Sun 13 Dec 2026", "2026" or "Upcoming 30 days". */
export function viewTitle(view: CalendarView, date: Date): string {
  const { from, to } = viewRange(view, date);
  switch (view) {
    case 'day': return format(date, 'EEE d MMM yyyy');
    case 'week': return `${format(from, 'd MMM')} – ${format(to, 'd MMM yyyy')}`;
    case 'year': return format(date, 'yyyy');
    case 'agenda': return `${format(from, 'd MMM')} – ${format(to, 'd MMM yyyy')}`;
    default: return format(date, 'MMMM yyyy');
  }
}

/** Events on a day, all-day ones first, then by time. */
export function eventsOn(events: readonly CalEvent[], day: Date): CalEvent[] {
  return events.filter((e) => isSameDay(startOf(e), day)).sort((a, b) => Number(isAllDay(b)) - Number(isAllDay(a)) || startOf(a).getTime() - startOf(b).getTime());
}

/** A week of the grid: a row for assistive technology, while its days sit in the grid's own columns. */
const ROW = { display: 'contents' } as const;

function weeksOf(start: Date, end: Date): Date[][] {
  const days = eachDayOfInterval({ start, end });
  return Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7));
}

const timeOf = (e: CalEvent) => (isAllDay(e) ? t('All day') : format(startOf(e), 'HH:mm'));

function EventChip({ event, now, onOpen, dense }: Readonly<{ event: CalEvent; now: Date; onOpen: (e: CalEvent) => void; dense?: boolean }>) {
  const urgency = dueUrgency(event, now);
  return (
    <Box component="button" type="button" onClick={() => onOpen(event)} aria-label={`${event.title}, ${timeOf(event)}, ${t(URGENCY_LABEL[urgency])}`}
      sx={{ all: 'unset', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 0.5, width: '100%', cursor: 'pointer', borderRadius: 0.5, px: dense ? 0.5 : 1, minHeight: dense ? 24 : 36, [TOUCH]: { minHeight: 44 }, fontSize: dense ? '0.8125rem' : '0.9375rem', lineHeight: 1.5,
        borderLeft: `3px solid ${URGENCY_COLOR[urgency]}`, bgcolor: tokens.raised, color: urgency === 'done' ? tokens.textMuted : tokens.text, textDecoration: urgency === 'done' ? 'line-through' : 'none',
        '&:hover': { bgcolor: tokens.hover }, '&:focus-visible': { outline: `2px solid ${tokens.focus}` } }}>
      {!dense && <Box component="span" sx={{ color: tokens.textMuted, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{timeOf(event)}</Box>}
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{event.title}</Box>
    </Box>
  );
}

function DayList({ events, now, onOpen, empty = t('Nothing scheduled.') }: Readonly<{ events: readonly CalEvent[]; now: Date; onOpen: (e: CalEvent) => void; empty?: string }>) {
  if (events.length === 0) return <Typography variant="body2" color="text.secondary">{empty}</Typography>;
  return <Stack spacing={0.5}>{events.map((e) => <EventChip key={e.id} event={e} now={now} onOpen={onOpen} />)}</Stack>;
}

/** An event's details in a side drawer: title, time, urgency, then whatever the page adds (`children`). */
export function EventDrawer({ event, onClose, now = new Date(), actions, children }: Readonly<{ event: CalEvent | null; onClose: () => void; now?: Date; actions?: ReactNode; children?: ReactNode }>) {
  const urgency = event ? dueUrgency(event, now) : 'later';
  return (
    <Drawer anchor="right" open={Boolean(event)} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 420 } }, role: 'dialog', 'aria-label': event?.title ?? t('Event') } }}>
      {event && (
        <Stack spacing={2} sx={{ p: 2.5 }}>
          <Stack direction="row" sx={{ alignItems: 'flex-start', gap: 1 }}>
            <Box sx={{ flexGrow: 1 }}>
              <Typography variant="h6" component="h2">{event.title}</Typography>
              {event.subtitle && <Typography variant="body2" color="text.secondary">{event.subtitle}</Typography>}
            </Box>
            <IconButton aria-label={t('Close')} onClick={onClose}><Close /></IconButton>
          </Stack>
          <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="body2">{isAllDay(event) ? t('{{date}}, all day', { date: format(startOf(event), 'EEE d MMM yyyy') }) : format(startOf(event), 'EEE d MMM yyyy, HH:mm')}</Typography>
            <Chip size="small" label={t(URGENCY_LABEL[urgency])} sx={{ bgcolor: URGENCY_COLOR[urgency], color: tokens.onAccent }} />
          </Stack>
          {children}
          {actions && <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>{actions}</Stack>}
        </Stack>
      )}
    </Drawer>
  );
}

export type EventCalendarProps = Readonly<{
  events: readonly CalEvent[];
  view?: CalendarView;
  onViewChange?: (view: CalendarView) => void;
  date?: Date;
  onDateChange?: (date: Date) => void;
  /** Called with the dates on screen (load events for that range). */
  onRangeChange?: (range: { from: Date; to: Date }) => void;
  /** Open an event yourself; without it the built-in drawer shows it with `renderDetails`. */
  onEventClick?: (event: CalEvent) => void;
  renderDetails?: (event: CalEvent) => ReactNode;
  renderActions?: (event: CalEvent) => ReactNode;
  views?: readonly CalendarView[];
  loading?: boolean;
  /** Events shown in a month cell before "+N more". */
  perDay?: number;
  now?: Date;
}>;

/**
 * A full calendar: day, week, month, year and upcoming views, Prev / Today / Next, events coloured by urgency
 * (overdue red, within a day amber, later green, done grey), "+N more" opening the day, and an event drawer.
 */
export function EventCalendar({ events, view: viewProp, onViewChange, date: dateProp, onDateChange, onRangeChange, onEventClick, renderDetails, renderActions, views = ['day', 'week', 'month', 'year', 'agenda'], loading, perDay = 3, now = new Date() }: EventCalendarProps) {
  const [ownView, setOwnView] = useState<CalendarView>('month');
  const [ownDate, setOwnDate] = useState(() => startOfDay(now));
  const view = viewProp ?? ownView;
  const date = dateProp ?? ownDate;
  const [open, setOpen] = useState<CalEvent | null>(null);
  const range = useMemo(() => viewRange(view, date), [view, date]);

  const fromTime = range.from.getTime();
  const toTime = range.to.getTime();
  const rangeChanged = useRef(onRangeChange);
  rangeChanged.current = onRangeChange;
  useEffect(() => { rangeChanged.current?.({ from: new Date(fromTime), to: new Date(toTime) }); }, [fromTime, toTime]);

  const go = (next: Date) => { setOwnDate(next); onDateChange?.(next); };
  const show = (next: CalendarView) => { setOwnView(next); onViewChange?.(next); };
  const openDay = (day: Date) => { go(day); show('day'); };
  const onOpen = (e: CalEvent) => (onEventClick ? onEventClick(e) : setOpen(e));
  const inRange = events.filter((e) => { const t = startOf(e).getTime(); return t >= fromTime && t <= toTime; });

  return (
    <Paper variant="outlined" sx={{ p: { xs: 1, sm: 2 } }}>
      <Stack direction={{ xs: 'column', lg: 'row' }} sx={{ gap: 1.5, alignItems: { lg: 'center' }, mb: 2 }}>
        <Stack direction="row" sx={{ gap: 0.5, alignItems: 'center' }}>
          <IconButton aria-label={t('Previous')} onClick={() => go(stepDate(view, date, -1))}><ChevronLeft /></IconButton>
          <Button color="inherit" variant="outlined" size="small" onClick={() => go(startOfDay(now))}>{t('Today')}</Button>
          <IconButton aria-label={t('Next')} onClick={() => go(stepDate(view, date, 1))}><ChevronRight /></IconButton>
          <Typography variant="h6" component="h2" aria-live="polite" sx={{ ml: 1 }}>{viewTitle(view, date)}</Typography>
        </Stack>
        <Box sx={{ flexGrow: 1 }} />
        <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, v: CalendarView | null) => v && show(v)} aria-label={t('Calendar view')} sx={{ flexWrap: 'wrap' }}>
          {views.map((v) => <ToggleButton key={v} value={v}>{t(VIEW_LABELS[v])}</ToggleButton>)}
        </ToggleButtonGroup>
      </Stack>
      {loading && <LinearProgress aria-label={t('Loading events')} sx={{ mb: 1 }} />}

      {view === 'month' && (
        <Box role="grid" aria-label={viewTitle(view, date)} sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
          <Box role="row" sx={ROW}>
            {eachDayOfInterval({ start: range.from, end: addDays(range.from, 6) }).map((d) => (
              <Box key={`h${d.getDay()}`} role="columnheader" sx={{ p: 0.75, textAlign: 'center', fontSize: '0.8125rem', fontWeight: 600, color: tokens.textSecondary, bgcolor: tokens.raised }}>{format(d, 'EEE')}</Box>
            ))}
          </Box>
          {weeksOf(range.from, range.to).map((week) => <Box key={week[0]!.toISOString()} role="row" sx={ROW}>{week.map((day) => {
            const list = eventsOn(inRange, day);
            const today = isSameDay(day, now);
            return (
              <Box key={day.toISOString()} role="gridcell" data-day={format(day, 'yyyy-MM-dd')}
                sx={{ minHeight: { xs: 68, sm: 128 }, p: { xs: 0, sm: 0.75 }, borderTop: 1, borderLeft: 1, borderColor: 'divider', bgcolor: isSameMonth(day, date) ? undefined : tokens.sunken, minWidth: 0 }}>
                <Button size="small" onClick={() => openDay(day)} aria-label={t('Open {{name}}', { name: format(day, 'd MMMM') })}
                  sx={{ minWidth: { xs: '100%', sm: 36 }, px: 0.75, py: 0, fontWeight: today ? 700 : 500, color: today ? tokens.onAccent : 'text.secondary', borderRadius: 3, ...(today && { bgcolor: tokens.accent, '&:hover': { bgcolor: tokens.accentText } }) }}>
                  {format(day, 'd')}
                </Button>
                <Stack spacing={0.5} sx={{ mt: 0.5, display: { xs: 'none', sm: 'flex' } }}>
                  {list.slice(0, perDay).map((e) => <EventChip key={e.id} event={e} now={now} onOpen={onOpen} dense />)}
                  {list.length > perDay && <Button size="small" color="inherit" onClick={() => openDay(day)} sx={{ justifyContent: 'flex-start', px: 0.5, py: 0, fontSize: '0.8125rem' }}>{t('+{{count}} more', { count: list.length - perDay })}</Button>}
                </Stack>
                {list.length > 0 && <Box sx={{ display: { xs: 'block', sm: 'none' }, textAlign: 'center', fontSize: '0.8125rem', fontWeight: 600, color: tokens.accentText }}>{list.length}</Box>}
              </Box>
            );
          })}</Box>)}
        </Box>
      )}

      {view === 'week' && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(7, minmax(0, 1fr))' }, gap: 1 }}>
          {eachDayOfInterval({ start: range.from, end: range.to }).map((day) => (
            <Box key={day.toISOString()} component="section" aria-label={format(day, 'EEEE d MMMM')} sx={{ minWidth: 0 }}>
              <Button size="small" color="inherit" onClick={() => openDay(day)} sx={{ fontWeight: isSameDay(day, now) ? 700 : 500, px: 0.5 }}>{format(day, 'EEE d')}</Button>
              <DayList events={eventsOn(inRange, day)} now={now} onOpen={onOpen} empty="—" />
            </Box>
          ))}
        </Box>
      )}

      {view === 'day' && <DayList events={eventsOn(inRange, date)} now={now} onOpen={onOpen} />}

      {view === 'agenda' && (
        <Stack spacing={1.5}>
          {inRange.length === 0 && <Typography variant="body2" color="text.secondary">{t('Nothing in the next {{count}} days.', { count: AGENDA_DAYS })}</Typography>}
          {eachDayOfInterval({ start: range.from, end: range.to }).map((day) => {
            const list = eventsOn(inRange, day);
            if (list.length === 0) return null;
            return (
              <Box key={day.toISOString()} component="section" aria-label={format(day, 'EEEE d MMMM')}>
                <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{format(day, 'EEEE d MMMM')}</Typography>
                <DayList events={list} now={now} onOpen={onOpen} />
              </Box>
            );
          })}
        </Stack>
      )}

      {view === 'year' && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)', xl: 'repeat(4, 1fr)' }, gap: 3 }}>
          {Array.from({ length: 12 }, (_, m) => new Date(date.getFullYear(), m, 1)).map((month) => {
            const days = eachDayOfInterval({ start: startOfWeek(month, WEEK), end: endOfWeek(endOfMonth(month), WEEK) });
            return (
              <Box key={month.getMonth()} component="section" aria-label={format(month, 'MMMM yyyy')}>
                <Button size="small" color="inherit" onClick={() => { go(month); show('month'); }} sx={{ fontWeight: 600, px: 0.5 }}>{format(month, 'MMMM')}</Button>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px' }}>
                  {days.map((day) => {
                    const count = isSameMonth(day, month) ? eventsOn(inRange, day).length : 0;
                    return (
                      <Box key={day.toISOString()} component="button" type="button" disabled={!isSameMonth(day, month)} onClick={() => openDay(day)}
                        aria-label={`${format(day, 'd MMMM')}${count ? `, ${tn(count, '{{count}} event', '{{count}} events')}` : ''}`}
                        sx={{ all: 'unset', textAlign: 'center', fontSize: '0.8125rem', lineHeight: '30px', [TOUCH]: { lineHeight: '44px' }, borderRadius: 0.5, cursor: 'pointer', visibility: isSameMonth(day, month) ? 'visible' : 'hidden',
                          fontWeight: count ? 700 : 400, color: count ? tokens.accentText : tokens.textSecondary, bgcolor: count ? tokens.accentSoft : undefined, '&:focus-visible': { outline: `2px solid ${tokens.focus}` } }}>
                        {format(day, 'd')}
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            );
          })}
        </Box>
      )}

      <EventDrawer event={open} onClose={() => setOpen(null)} now={now} actions={open && renderActions?.(open)}>{open && renderDetails?.(open)}</EventDrawer>
    </Paper>
  );
}

