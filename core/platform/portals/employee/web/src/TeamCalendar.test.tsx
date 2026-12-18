import { dates, formatDate } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { MonthView } from './api.ts';
import { definition, member, ME } from './fixtures.ts';
import { eventsOf, TeamCalendar } from './TeamCalendar.tsx';

const month = dates.monthOf(dates.todayKey());
const view = (m: string): MonthView => ({
  month: m,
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
      month: '2026-12',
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

  it('marks an optional holiday in the month\'s list', async () => {
    mockApi({ [`GET ${ME}/calendar`]: (c: { query: URLSearchParams }) => ({ ...view(c.query.get('month') ?? ''), holidays: [{ date: `${month}-24`, name: 'Christmas Eve', optional: true }] }) });
    renderPage(<TeamCalendar title="Team calendar" />, { definition, session: member });
    expect(await screen.findByText(`${formatDate(`${month}-24`)} · optional`)).toBeInTheDocument();
  });
});
