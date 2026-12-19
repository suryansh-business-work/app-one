import { dates, formatDate, sectionPath } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { MonthView } from './api.ts';
import { definition, member, ME } from './fixtures.ts';
import { eventsOf, TeamCalendar } from './TeamCalendar.tsx';

const month = dates.monthOf(dates.todayKey());
const view = (m: string): MonthView => ({
  month: m,
  today: `${m}-01`,
  payDays: [],
  targets: [],
  weeklyOffs: [0, 6],
  holidays: [{ date: `${m}-15`, name: 'Founders day', optional: false }],
  leave: [
    { id: 'a', from: `${m}-10`, to: `${m}-11`, name: 'Asha Rao', email: 'asha@acme.com', status: 'approved', leaveType: 'casual', halfDay: null, mine: true },
    { id: 'b', from: `${m}-12`, to: `${m}-12`, name: 'Ravi Kumar', email: 'ravi@acme.com', status: 'pending', leaveType: 'sick', halfDay: 'first-half', mine: false },
  ],
});

const KINDS: Record<string, string> = { casual: 'Casual', sick: 'Sick' };
const kindOf = (type: string) => KINDS[type] ?? type;

describe('Team calendar', () => {
  it('turns holidays and leave into calendar events', () => {
    const events = eventsOf(view('2026-12'), kindOf);
    expect(events.map((e) => [e.title, e.tone])).toEqual([
      ['Founders day', 'success'],
      ['You: Casual', 'accent'],
      ['Ravi Kumar: Sick, first half (pending)', 'muted'],
    ]);
  });

  it('shows the month and moves to the next one', async () => {
    const next = dates.shiftMonth(month, 1);
    const api = mockApi({ [`GET ${ME}/calendar`]: (c: { query: URLSearchParams }) => view(c.query.get('month') ?? '') });
    renderPage(<TeamCalendar title="Team calendar" />, { definition, session: member });
    const day = (date: string) => document.querySelector<HTMLElement>(`[data-day="${date}"]`);
    await screen.findAllByText('Founders day');
    expect(day(`${month}-15`)).toHaveTextContent('Founders day');
    expect(day(`${month}-12`)).toHaveTextContent('Ravi Kumar: Sick, first half (pending)');
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByText(dates.formatMonth(next))).toBeInTheDocument();
    expect(api.calls.map((c) => c.query.get('month'))).toEqual([month, next]);
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${ME}/calendar`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { month: 'Use a YYYY-MM month' } } } });
    renderPage(<TeamCalendar title="Team calendar" />, { definition, session: member });
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('names leave of an unknown or missing kind, an unknown half, others\' approved leave and optional holidays', () => {
    const base = { from: '2026-12-01', to: '2026-12-01', name: 'Ravi Kumar', email: 'ravi@acme.com', status: 'approved', mine: false };
    const events = eventsOf({
      ...view('2026-12'),
      weeklyOffs: [],
      holidays: [{ date: '2026-12-24', name: 'Christmas Eve', optional: true }],
      leave: [
        { ...base, id: 'c', leaveType: 'study', halfDay: 'evening' },
        { ...base, id: 'd', leaveType: null, halfDay: null },
      ],
    }, kindOf);
    expect(events.map((e) => [e.title, e.tone])).toEqual([
      ['Christmas Eve (optional)', 'success'],
      ['Ravi Kumar: study, evening', 'violet'],
      ['Ravi Kumar: Leave', 'violet'],
    ]);
  });

  it('says what is paid, will be paid and is due', () => {
    const events = eventsOf({
      ...view('2026-12'),
      holidays: [],
      leave: [],
      payDays: [
        { date: '2026-12-01', month: '2026-10', status: 'paid' },
        { date: '2026-12-02', month: '2026-11', status: 'scheduled' },
        { date: '2026-12-31', month: '2026-12', status: 'expected' },
      ],
      targets: [{ id: 't', title: 'Ten deals', date: '2026-12-10', late: true }, { id: 'u', title: 'Five calls', date: '2026-12-20', late: false }],
    }, kindOf);
    const named = (m: string) => dates.formatMonth(m);
    expect(events.map((e) => [e.title, e.tone, e.section])).toEqual([
      [`Salary of ${named('2026-10')} paid`, 'success', 'payslips'],
      [`Salary of ${named('2026-11')}`, 'success', 'payslips'],
      [`Salary of ${named('2026-12')} (expected)`, 'muted', undefined],
      ['Late: Ten deals', 'warning', 'targets'],
      ['Due: Five calls', 'warning', 'targets'],
    ]);
  });

  it('lists the month of the address by day, with links to what has its own page', async () => {
    mockApi({ [`GET ${ME}/calendar`]: { ...view('2026-03'), targets: [{ id: 't', title: 'Ten deals', date: '2026-03-31', late: false }] } });
    renderPage(<TeamCalendar title="Team calendar" />, { definition, session: member, path: '/o/acme?month=2026-03' });
    const lines = within(await screen.findByRole('list', { name: 'Agenda' })).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual([
      `You: Casual${formatDate('2026-03-10')} – ${formatDate('2026-03-11')}`,
      `Ravi Kumar: Sick, first half (pending)${formatDate('2026-03-12')}`,
      `Founders day${formatDate('2026-03-15')}`,
      `Due: Ten deals${formatDate('2026-03-31')}`,
    ]);
    expect(within(lines[3]!).getByRole('link')).toHaveAttribute('href', sectionPath('acme', 'targets'));
  });

  it('opens this month for an address without a real month, and says when it is empty', async () => {
    const api = mockApi({ [`GET ${ME}/calendar`]: { ...view(month), holidays: [], leave: [] } });
    renderPage(<TeamCalendar title="Team calendar" />, { definition, session: member, path: '/o/acme?month=2026-13' });
    expect(await screen.findByText('Nothing in this month.')).toBeInTheDocument();
    expect(api.calls.map((c) => c.query.get('month'))).toEqual([month]);
  });
});
