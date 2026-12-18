import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { CalendarAnswer } from './api.ts';
import { Calendar, eventsOf, monthRange } from './Calendar.tsx';
import { today } from './common.tsx';
import { API, definition, member, owner } from './fixtures.ts';

const day = `${today().slice(0, 7)}-15`;
const answer: CalendarAnswer = {
  connectedAccounts: 1,
  items: [
    { id: 'p1', module: 'posts', title: 'Launch post', at: `${day}T10:00:00Z`, day, status: 'scheduled', network: 'instagram', movable: true },
    { id: 'p2', module: 'posts', title: 'Idea', at: `${day}T12:00:00Z`, day, status: 'draft', network: 'x', movable: true },
    { id: 'c1', module: 'campaigns', title: 'Spring', day, status: 'active', movable: false },
  ],
};

describe('Calendar', () => {
  it('works out the month', () => {
    expect(monthRange('2026-02')).toEqual(['2026-01-25', '2026-03-08']);
    expect(monthRange('2026-12')).toEqual(['2026-11-24', '2027-01-08']);
  });

  it('says when nothing is planned and no account is connected', async () => {
    mockApi({ [`GET ${API}/calendar`]: { items: [], connectedAccounts: 0 } });
    renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    expect(await screen.findByText('Nothing planned or posted in these weeks yet.')).toBeInTheDocument();
    expect(screen.getByText(/No social account is connected yet/)).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    mockApi({ [`GET ${API}/calendar`]: { status: 500, body: { error: 'Could not load the calendar' } } });
    renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    expect(await screen.findByText('Could not load the calendar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('lets only a manager move a scheduled post', async () => {
    mockApi({ [`GET ${API}/calendar`]: answer });
    renderPage(<Calendar title="Calendar" />, { definition, session: member });
    await screen.findByText('Posts in these weeks');
    expect(screen.queryByRole('button', { name: 'Move Launch post' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move Idea' })).toBeInTheDocument();
  });

  it('checks the shift and moves the post', async () => {
    const api = mockApi({ [`GET ${API}/calendar`]: answer, [`POST ${API}/calendar/posts/p1/move`]: { post: {} } });
    renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Launch post' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(await within(dialog).findByText('Pick a time in the future.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Shift by' }));
    const amount = within(dialog).getByLabelText('Amount');
    await userEvent.clear(amount);
    await userEvent.type(amount, '0');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(await within(dialog).findByText('Enter a whole number other than 0, within one year.')).toBeInTheDocument();
    await userEvent.clear(amount);
    await userEvent.type(amount, '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await screen.findByText('Posts in these weeks');
    expect(api.to(`POST ${API}/calendar/posts/p1/move`)[0]?.body).toMatchObject({ amount: 2, unit: 'days' });
  });

  it('sends a draft for approval', async () => {
    const api = mockApi({ [`GET ${API}/calendar`]: answer, [`POST ${API}/posts/p2/submit`]: {} });
    renderPage(<Calendar title="Calendar" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'Send for approval' }));
    expect(api.to(`POST ${API}/posts/p2/submit`)).toHaveLength(1);
    expect(await screen.findByText('Sent for approval.')).toBeInTheDocument();
  });
});

describe('Calendar, more', () => {
  it('shows untitled and failed posts, a failed submit, and nothing for an empty answer', async () => {
    const bare: CalendarAnswer = {
      connectedAccounts: 2,
      items: [
        { id: 'p3', module: 'posts', title: null, day, status: 'draft', network: null, movable: true },
        { id: 'p4', module: 'posts', title: 'Broken', day, endDay: day, status: 'failed', network: 'x', movable: false },
      ],
    };
    mockApi({ [`GET ${API}/calendar`]: bare, [`POST ${API}/posts/p3/submit`]: { status: 409, body: { error: 'Add a picture first' } } });
    renderPage(<Calendar title="Calendar" />, { definition, session: member });
    expect((await screen.findAllByText('— · Untitled')).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(day)).not.toHaveLength(0);
    expect(screen.queryByText(/No social account is connected yet/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Move post' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move Broken' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText('Add a picture first')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Move post' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Untitled.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('renders an empty month for an empty answer', async () => {
    mockApi({ [`GET ${API}/calendar`]: null });
    renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    expect(await screen.findByText('Nothing planned or posted in these weeks yet.')).toBeInTheDocument();
  });

  it('moves a post to a new time, or by hours with the amount checked', async () => {
    const api = mockApi({ [`GET ${API}/calendar`]: answer, [`POST ${API}/calendar/posts/p1/move`]: { post: {} } });
    renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Launch post' }));
    let dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'New time' }));
    expect(within(dialog).getByLabelText('New time')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('New time'), { target: { value: '2999-01-01T10:00' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.to(`POST ${API}/calendar/posts/p1/move`)).toHaveLength(1));
    expect(api.to(`POST ${API}/calendar/posts/p1/move`)[0]?.body).toMatchObject({ to: new Date('2999-01-01T10:00').toISOString() });

    await userEvent.click(await screen.findByRole('button', { name: 'Move Launch post' }));
    dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Shift by' }));
    await userEvent.clear(within(dialog).getByLabelText('Amount'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(await within(dialog).findByText('Enter a whole number other than 0, within one year.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Amount'), '-3');
    await userEvent.click(within(dialog).getByLabelText('Unit'));
    await userEvent.click(await screen.findByRole('option', { name: 'Hours' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.to(`POST ${API}/calendar/posts/p1/move`)).toHaveLength(2));
    expect(api.to(`POST ${API}/calendar/posts/p1/move`)[1]?.body).toMatchObject({ amount: -3, unit: 'hours' });
  });

  it('spreads a campaign over its days on screen', () => {
    const c = { id: 'c1', module: 'campaigns' as const, title: 'Spring', day: '2026-02-01', endDay: '2026-02-09', status: 'completed', movable: false };
    expect(eventsOf([c], '2026-02-03', '2026-02-05').map((e) => e.start)).toEqual(['2026-02-03', '2026-02-04', '2026-02-05']);
    expect(eventsOf([{ ...c, endDay: '2026-02-02', status: null }], '2026-01-25', '2026-03-08').map((e) => [e.start, e.done])).toEqual([['2026-02-01', false], ['2026-02-02', false]]);
  });

  it('filters, opens a post from the calendar and loads another month', async () => {
    const labelled: CalendarAnswer = { ...answer, items: answer.items.map((i) => (i.id === 'p1' ? { ...i, labels: ['launch'] } : i)) };
    const api = mockApi({ [`GET ${API}/calendar`]: labelled });
    renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    await screen.findByText('Posts in these weeks');
    const choose = async (label: string, option: string) => {
      await userEvent.click(screen.getByLabelText(label));
      await userEvent.click(await screen.findByRole('option', { name: option }));
    };
    await choose('Label', 'launch');
    expect(screen.queryByRole('button', { name: 'Move Idea' })).toBeNull();
    await choose('Label', 'Every label');
    await choose('Network', 'X');
    expect(screen.queryByRole('button', { name: 'Move Launch post' })).toBeNull();
    await choose('Network', 'Every network');
    await userEvent.click(screen.getAllByText(/Launch post/)[0]!);
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByRole('link', { name: 'Open Launch post' })).toHaveAttribute('href', '/o/acme/posts?post=p1');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await choose('Show', 'Campaigns');
    expect(screen.queryByText('Posts in these weeks')).toBeNull();
    const before = api.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    await userEvent.click(screen.getByRole('button', { name: 'Month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(before));
  });

  it('moves a post dropped on a day, and leaves it when it misses', async () => {
    const api = mockApi({ [`GET ${API}/calendar`]: answer, [`POST ${API}/calendar/posts/p1/move`]: { post: {} } });
    const { container } = renderPage(<Calendar title="Calendar" />, { definition, session: owner });
    await screen.findByText('Posts in these weeks');
    const kept: Record<string, string> = {};
    const dataTransfer = { setData: (k: string, v: string) => { kept[k] = v; }, getData: (k: string) => kept[k] ?? '' };
    const item = screen.getByRole('button', { name: 'Move Launch post' }).closest('li')!;
    const cell = container.querySelector(`[data-day="${day}"]`)!;
    fireEvent.drop(cell, { dataTransfer });
    fireEvent.dragStart(item, { dataTransfer });
    const outside = screen.getByRole('button', { name: 'Week' });
    fireEvent.dragOver(outside, { dataTransfer });
    fireEvent.drop(outside, { dataTransfer });
    expect(api.to(`POST ${API}/calendar/posts/p1/move`)).toHaveLength(0);
    fireEvent.dragOver(cell, { dataTransfer });
    fireEvent.drop(cell, { dataTransfer });
    expect(await screen.findByText('Post moved.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/calendar/posts/p1/move`)[0]?.body).toMatchObject({ day });
  });
});
