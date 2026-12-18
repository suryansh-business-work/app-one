import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EventDetailAnswer, EventsAnswer } from './api.ts';
import { Events } from './Events.tsx';
import { API, eventList, listed, profile, show, toast, window2 } from './fixtures.ts';

// jsdom has no canvas for a chart to draw itself again on; its figures are tested through the table beside it.
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const list: EventsAnswer = {
  window: window2,
  people: 100,
  events: [
    { name: 'screen_view', count: 9, people: 90, lastAt: '2026-12-02T10:00:00Z', adoption: 90 },
    { name: 'purchase', count: 2, people: 2, lastAt: '2026-12-02T10:00:00Z', adoption: 2 },
    { name: 'heartbeat', count: 1, people: 0, lastAt: '2026-12-02T10:00:00Z', adoption: null },
  ],
  series: null,
  truncated: false,
};
const names = async () => screen.findByRole('table', { name: 'Event names' });

describe('Events', () => {
  it('lists event names with how many people use them, and finds one', async () => {
    mockApi({ [`GET ${API}/events`]: list, [`GET ${API}/event-list`]: eventList([]) });
    show(<Events title="Events" />);
    const table = within(await names());
    expect(within(table.getByRole('row', { name: /purchase/ })).getByText('Rarely used')).toBeInTheDocument();
    expect(table.getAllByText('Rarely used')).toHaveLength(1);
    expect(table.getByText(/90%/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText('Find an event'), 'nothing');
    expect(await screen.findByText('No rows match the search and filters.')).toBeInTheDocument();
  });

  it('opens one event: its trend and every time it was sent', async () => {
    const api = mockApi({
      [`GET ${API}/events`]: (c: { query: URLSearchParams }) => (c.query.get('name') ? { ...list, series: { buckets: window2.buckets, counts: [1, 1], people: [1, 1] } } : list),
      [`GET ${API}/event-list`]: eventList([listed()]),
    });
    show(<Events title="Events" />);
    await userEvent.click(within(await names()).getByText('purchase'));
    expect(await screen.findByText('Every purchase')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${API}/event-list`).at(-1)?.query.get('name')).toBe('purchase'));
    expect(screen.queryByRole('combobox', { name: 'Kind' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Show every event' }));
    expect(await screen.findByText('Every event')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${API}/event-list`).at(-1)?.query.has('name')).toBe(false));
  });

  it('says when a period has no events', async () => {
    mockApi({ [`GET ${API}/events`]: { ...list, events: [] }, [`GET ${API}/event-list`]: eventList([]) });
    show(<Events title="Events" />);
    expect(await screen.findByText('No events in this period.')).toBeInTheDocument();
  });
});

describe('the explorer', () => {
  const whole: EventDetailAnswer = { ...listed({ elementText: 'Pay', targetHref: '/done', appVersion: '2.1' }), receivedAt: '2026-12-02T10:00:01Z', sourceName: 'Shop', properties: { plan: 'pro', items: 3 } };

  it('narrows by kind, screen and person, and says when there are more than it counted', async () => {
    const api = mockApi({ [`GET ${API}/events`]: list, [`GET ${API}/event-list`]: eventList([listed({ platform: '', screenName: '' })], { more: true }) });
    show(<Events title="Events" />);
    expect(await screen.findByText(/There are more than this count says/)).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Events' })).getAllByText('—')).toHaveLength(2);
    await userEvent.click(screen.getByRole('combobox', { name: 'Kind' }));
    await userEvent.click(screen.getByRole('option', { name: 'Errors' }));
    await userEvent.type(screen.getByLabelText('On screen'), 'Checkout');
    await userEvent.type(screen.getByLabelText('Person id'), ' u-1 ');
    await waitFor(() => {
      const { query } = api.to(`GET ${API}/event-list`).at(-1)!;
      expect([query.get('kind'), query.get('screen'), query.get('person'), query.has('element')]).toEqual(['errors', 'Checkout', 'u-1', false]);
    });
  });

  it('opens an event with its properties, then the person who sent it', async () => {
    const api = mockApi({
      [`GET ${API}/events`]: list,
      [`GET ${API}/event-list`]: eventList([listed()]),
      [`GET ${API}/event-list/e1`]: whole,
      [`GET ${API}/users/u-1`]: profile,
      [`GET ${API}/person-data`]: { person: 'u-1', events: 1, sessions: 1, devices: 1 },
      [`POST ${API}/person-data/delete`]: { person: 'u-1', events: 1, sessions: 1 },
    });
    show(<Events title="Events" />);
    const table = await screen.findByRole('table', { name: 'Events' });
    await userEvent.click(await within(table).findByText('u-1'));
    const drawer = within(await screen.findByRole('dialog'));
    expect(await drawer.findByRole('rowheader', { name: 'plan' })).toBeInTheDocument();
    expect(drawer.getByRole('cell', { name: '3' })).toBeInTheDocument();
    expect(drawer.getByText('Shop')).toBeInTheDocument();
    expect(drawer.getByText('web 2.1')).toBeInTheDocument();
    await userEvent.click(drawer.getByRole('button', { name: 'u-1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete this person’s data' }));
    await userEvent.type(await screen.findByRole('textbox', { name: /Reason/ }), 'Asked for it');
    await screen.findByText('1 events and 1 visits from 1 devices.');
    const before = api.to(`GET ${API}/event-list`).length;
    await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await toast('The tracking data of u-1 is deleted.');
    await waitFor(() => expect(api.to(`GET ${API}/event-list`)).toHaveLength(before + 1));
  });

  it('says when an event came without properties, and closes', async () => {
    mockApi({ [`GET ${API}/events`]: list, [`GET ${API}/event-list`]: eventList([listed()]), [`GET ${API}/event-list/e1`]: { ...whole, properties: {} }, [`GET ${API}/users/u-1`]: profile });
    show(<Events title="Events" />);
    const table = await screen.findByRole('table', { name: 'Events' });
    await userEvent.click(await within(table).findByText('u-1'));
    expect(await screen.findByText('Sent without properties.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(within(table).getByText('u-1'));
    await userEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'u-1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
