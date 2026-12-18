import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Figures, ProductAnswer } from './api.ts';
import { API, show, tile, window2 } from './fixtures.ts';
import { ProductOverview } from './ProductOverview.tsx';

const zero: Figures = { events: 0, sessions: 0, activeUsers: 0, signedInUsers: 0, screenViews: 0, clicks: 0, avgSessionMs: null, bounceRate: null, eventsPerSession: null, errors: 0 };
const answer = (now: Figures, extra: Partial<ProductAnswer> = {}): ProductAnswer => ({
  window: window2,
  overview: { now, before: zero, series: { buckets: window2.buckets, counts: [3, 2], people: [1, 1] }, sessionsSeries: [1, 0], topEvents: [{ key: 'screen_view', count: 4 }], topScreens: [{ key: 'Home', count: 3 }], platforms: [{ key: 'ios', count: 1 }], versions: [], devices: [{ key: 'mobile', count: 1 }], systems: [{ key: '', count: 1 }], firstScreens: [{ key: 'Landing', count: 1 }] },
  tiles: [tile('product-active-users', 'Active users', 1, 0), tile('product-bounce-rate', 'Bounce rate', 20, 10, 'percent', false)],
  habits: [tile('product-weekly', 'People a week', 3, 2), tile('product-day30', 'Back after 30 days', null, null, 'percent')],
  newUsers: 1,
  returningUsers: 0,
  truncated: false,
  ...extra,
});

describe('ProductOverview', () => {
  it('points to the tracking setup before any event arrives', async () => {
    mockApi({ [`GET ${API}/product`]: answer(zero) });
    show(<ProductOverview title="Product overview" />);
    expect(await screen.findByText(/No events yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tracking setup' })).toHaveAttribute('href', '/o/acme/tracking');
  });

  it('shows the tiles, their change and the top lists', async () => {
    const api = mockApi({ [`GET ${API}/product`]: answer({ ...zero, events: 5, sessions: 1, activeUsers: 1 }, { truncated: true }) });
    show(<ProductOverview title="Product overview" />);
    expect(await screen.findByLabelText('Active users')).toHaveTextContent('1');
    expect(screen.getByLabelText('Bounce rate')).toHaveTextContent('+100% vs the period before');
    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(screen.getByText('iOS')).toBeInTheDocument();
    expect(screen.getByLabelText('People a week')).toHaveTextContent('+50% vs the period before');
    expect(screen.getByLabelText('Back after 30 days')).toHaveTextContent('—No data yet');
    expect(screen.getByText('Mobile')).toBeInTheDocument();
    expect(screen.getByText('Not known')).toBeInTheDocument();
    expect(screen.getByText('Landing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    expect(screen.getByText(/more events than one read takes/)).toBeInTheDocument();
    expect(api.calls[0]?.query.get('days')).toBe('30');
  });

  it('reads one platform', async () => {
    const api = mockApi({ [`GET ${API}/product`]: answer(zero) });
    show(<ProductOverview title="Product overview" />);
    await screen.findByText(/No events yet/);
    await userEvent.click(screen.getByRole('combobox', { name: 'Platform' }));
    await userEvent.click(screen.getByRole('option', { name: 'Android' }));
    expect(api.calls.at(-1)?.query.get('platform')).toBe('android');
  });

  it('says what went wrong and retries', async () => {
    const api = mockApi({ [`GET ${API}/product`]: { status: 400, body: { error: 'A range can cover at most a year.' } } });
    show(<ProductOverview title="Product overview" />);
    expect(await screen.findByText('A range can cover at most a year.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(api.to(`GET ${API}/product`)).toHaveLength(2);
  });

  it('names platforms it does not know as sent, and one with no name as not given', async () => {
    const busy = answer({ ...zero, events: 5, sessions: 1 });
    mockApi({ [`GET ${API}/product`]: { ...busy, overview: { ...busy.overview, platforms: [{ key: 'tv', count: 2 }, { key: '', count: 1 }] } } });
    show(<ProductOverview title="Product overview" />);
    expect(await screen.findByText('tv')).toBeInTheDocument();
    expect(screen.getByText('Not given')).toBeInTheDocument();
  });
});
