import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ColorModeProvider } from '../colorMode.tsx';
import { EventCalendar, EventDrawer, VIEW_LABELS, dueUrgency, eventsOn, isAllDay, stepDate, viewRange, viewTitle, type CalEvent } from './EventCalendar.tsx';

const themed = (ui: ReactElement) => render(<ColorModeProvider initial="light">{ui}</ColorModeProvider>);

const now = new Date(2026, 11, 13, 10, 0);
const events: CalEvent[] = [
  { id: 'call', title: 'Call Asha', start: '2026-12-13T09:00:00', subtitle: 'Creator lead' },
  { id: 'deck', title: 'Send deck', start: '2026-12-13T15:00:00' },
  { id: 'renew', title: 'Renewal', start: '2026-12-13' },
  { id: 'later', title: 'Follow up Ravi', start: '2026-12-20T09:00:00' },
  { id: 'done', title: 'Old task', start: '2026-12-12T10:00:00', done: true },
  { id: 'jan', title: 'New year call', start: '2027-01-05T10:00:00' },
];
const byId = (id: string) => events.find((e) => e.id === id)!;

describe('calendar dates', () => {
  it('colours events by how soon they are due', () => {
    expect(dueUrgency(byId('done'), now)).toBe('done');
    expect(dueUrgency(byId('call'), now)).toBe('overdue');
    expect(dueUrgency(byId('deck'), now)).toBe('soon');
    expect(dueUrgency(byId('renew'), now)).toBe('soon');
    expect(dueUrgency(byId('later'), now)).toBe('later');
    expect(dueUrgency({ id: 'x', title: 'x', start: '2000-01-01' })).toBe('overdue');
    expect(isAllDay(byId('renew'))).toBe(true);
  });

  it('works out ranges, steps and titles of each view', () => {
    expect(viewRange('day', now)).toEqual({ from: new Date(2026, 11, 13), to: new Date(2026, 11, 13, 23, 59, 59, 999) });
    expect(viewRange('week', now).from).toEqual(new Date(2026, 11, 7));
    expect(viewRange('month', now)).toEqual({ from: new Date(2026, 10, 30), to: new Date(2027, 0, 3, 23, 59, 59, 999) });
    expect(viewRange('year', now).to).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
    expect(viewRange('agenda', now).to).toEqual(new Date(2027, 0, 11, 23, 59, 59, 999));
    expect(stepDate('day', now, 1).getDate()).toBe(14);
    expect(stepDate('week', now, -1).getDate()).toBe(6);
    expect(stepDate('month', now, 1).getMonth()).toBe(0);
    expect(stepDate('year', now, 1).getFullYear()).toBe(2027);
    expect(stepDate('agenda', now, 1).getDate()).toBe(12);
    expect(viewTitle('day', now)).toBe('Sun 13 Dec 2026');
    expect(viewTitle('week', now)).toBe('7 Dec – 13 Dec 2026');
    expect(viewTitle('month', now)).toBe('December 2026');
    expect(viewTitle('year', now)).toBe('2026');
    expect(viewTitle('agenda', now)).toBe('13 Dec – 11 Jan 2027');
    expect(VIEW_LABELS.agenda).toBe('Upcoming');
  });

  it('lists a day\'s events, all-day ones first', () => {
    expect(eventsOn(events, now).map((e) => e.id)).toEqual(['renew', 'call', 'deck']);
  });
});

describe('EventCalendar', () => {
  it('shows a month with "+N more", opens events in the drawer and moves between views', async () => {
    const onRangeChange = vi.fn();
    themed(<EventCalendar events={events} now={now} perDay={2} onRangeChange={onRangeChange}
      renderDetails={(e) => <p>Details of {e.title}</p>} renderActions={(e) => <button type="button">Finish {e.title}</button>} />);
    const heading = () => screen.getByRole('heading', { level: 2 });
    expect(heading()).toHaveTextContent('December 2026');
    expect(onRangeChange).toHaveBeenLastCalledWith({ from: new Date(2026, 10, 30), to: new Date(2027, 0, 3, 23, 59, 59, 999) });
    const grid = screen.getByRole('grid', { name: 'December 2026' });
    expect(within(grid).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const day = grid.querySelector<HTMLElement>('[data-day="2026-12-13"]')!;
    expect(within(day).getByRole('button', { name: 'Renewal, All day, Due within a day' })).toBeInTheDocument();
    expect(within(day).queryByRole('button', { name: /Send deck/ })).not.toBeInTheDocument();
    expect(within(grid).getByRole('button', { name: 'Old task, 10:00, Done' })).toBeInTheDocument();
    expect(within(within(grid).getAllByRole('row').at(-1)!).getByRole('button', { name: 'Open 3 January' })).toBeInTheDocument();

    await userEvent.click(within(day).getByRole('button', { name: 'Call Asha, 09:00, Overdue' }));
    let drawer = screen.getByRole('dialog', { name: 'Call Asha' });
    expect(drawer).toHaveTextContent('Creator lead');
    expect(drawer).toHaveTextContent('Sun 13 Dec 2026, 09:00');
    expect(drawer).toHaveTextContent('Overdue');
    expect(within(drawer).getByText('Details of Call Asha')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Finish Call Asha' })).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(day).getByRole('button', { name: /^Renewal/ }));
    drawer = screen.getByRole('dialog', { name: 'Renewal' });
    expect(drawer).toHaveTextContent('Sun 13 Dec 2026, all day');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(within(day).getByRole('button', { name: '+1 more' }));
    expect(heading()).toHaveTextContent('Sun 13 Dec 2026');
    expect(screen.getByRole('button', { name: 'Send deck, 15:00, Due within a day' })).toHaveTextContent('15:00Send deck');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(heading()).toHaveTextContent('Mon 14 Dec 2026');
    expect(screen.getByText('Nothing scheduled.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(heading()).toHaveTextContent('14 Dec – 20 Dec 2026');
    const sunday = screen.getByRole('region', { name: 'Sunday 20 December' });
    expect(within(sunday).getByRole('button', { name: 'Follow up Ravi, 09:00, Later' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Monday 14 December' })).getByText('—')).toBeInTheDocument();
    await userEvent.click(within(sunday).getByRole('button', { name: 'Sun 20' }));
    expect(heading()).toHaveTextContent('Sun 20 Dec 2026');

    await userEvent.click(screen.getByRole('button', { name: 'Year' }));
    expect(heading()).toHaveTextContent('2026');
    const december = screen.getByRole('region', { name: 'December 2026' });
    expect(within(december).getByRole('button', { name: '20 December, 1 event' })).toBeInTheDocument();
    await userEvent.click(within(december).getByRole('button', { name: '13 December, 3 events' }));
    expect(heading()).toHaveTextContent('Sun 13 Dec 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Year' }));
    await userEvent.click(within(screen.getByRole('region', { name: 'January 2026' })).getByRole('button', { name: 'January' }));
    expect(heading()).toHaveTextContent('January 2026');

    await userEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    expect(screen.getByText('Nothing in the next 30 days.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(heading()).toHaveTextContent('13 Dec – 11 Jan 2027');
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Sunday 13 December', 'Sunday 20 December', 'Tuesday 5 January']);
    await userEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    expect(heading()).toHaveTextContent('13 Dec – 11 Jan 2027');
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(heading()).toHaveTextContent('13 Nov – 12 Dec 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open 20 November' }));
    expect(heading()).toHaveTextContent('Fri 20 Nov 2026');
  });

  it('follows a view and date set from outside and hands clicks to the page', async () => {
    const onViewChange = vi.fn();
    const onDateChange = vi.fn();
    const onEventClick = vi.fn();
    themed(<EventCalendar events={events} view="week" date={new Date(2026, 11, 13)} views={['week', 'month']} loading
      onViewChange={onViewChange} onDateChange={onDateChange} onEventClick={onEventClick} />);
    expect(screen.getByRole('progressbar', { name: 'Loading events' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Day' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Call Asha/ }));
    expect(onEventClick).toHaveBeenCalledWith(byId('call'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onDateChange).toHaveBeenCalledWith(new Date(2026, 11, 20));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('7 Dec – 13 Dec 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(onViewChange).toHaveBeenCalledWith('month');
  });
});

describe('EventCalendar week', () => {
  it('marks today in bold in the week view and opens that day', () => {
    const onViewChange = vi.fn();
    const onDateChange = vi.fn();
    themed(<EventCalendar events={events} now={now} view="week" date={now} onViewChange={onViewChange} onDateChange={onDateChange} />);
    const today = screen.getByRole('button', { name: 'Sun 13' });
    const other = screen.getByRole('button', { name: 'Sat 12' });
    expect(getComputedStyle(today).fontWeight).toBe('700');
    expect(getComputedStyle(other).fontWeight).toBe('500');
    fireEvent.click(today);
    expect(onDateChange).toHaveBeenCalledWith(new Date(2026, 11, 13));
    expect(onViewChange).toHaveBeenCalledWith('day');
  });
});

describe('EventDrawer', () => {
  it('shows nothing without an event, and a done one with its own close', async () => {
    const onClose = vi.fn();
    const view = themed(<EventDrawer event={null} onClose={onClose} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.unmount();
    themed(<EventDrawer event={byId('done')} onClose={onClose}><p>Notes</p></EventDrawer>);
    const drawer = screen.getByRole('dialog', { name: 'Old task' });
    expect(drawer).toHaveTextContent('Done');
    expect(drawer).toHaveTextContent('Notes');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});
