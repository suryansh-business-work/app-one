import { dates } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { MonthView } from './api.ts';
import { member, ME } from './fixtures.ts';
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

describe('Team calendar', () => {
  it('turns holidays and leave into calendar events', () => {
    const events = eventsOf(view('2026-12'));
    expect(events.map((e) => [e.title, e.tone])).toEqual([
      ['Founders day', 'success'],
      ['You: Casual', 'accent'],
      ['Ravi Kumar: Sick, first half (pending)', 'muted'],
    ]);
  });

  it('shows the month and moves to the next one', async () => {
    const next = dates.shiftMonth(month, 1);
    const api = mockApi({ [`GET ${ME}/calendar`]: (c: { query: URLSearchParams }) => view(c.query.get('month') ?? '') });
    renderPage(<TeamCalendar title="Team calendar" />, { session: member });
    const cell = await screen.findByRole('gridcell', { name: `${month}-15` });
    expect(within(cell).getByText('Founders day')).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: `${month}-12` })).toHaveTextContent('Ravi Kumar: Sick, first half (pending)');
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByRole('gridcell', { name: `${next}-15` })).toBeInTheDocument();
    expect(api.calls.map((c) => c.query.get('month'))).toEqual([month, next]);
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${ME}/calendar`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { month: 'Use a YYYY-MM month' } } } });
    renderPage(<TeamCalendar title="Team calendar" />, { session: member });
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
  });
});
