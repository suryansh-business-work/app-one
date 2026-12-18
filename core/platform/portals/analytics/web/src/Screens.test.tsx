import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ElementsAnswer, ScreensAnswer } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { Clickstream, Score, Screens } from './Screens.tsx';

// jsdom has no canvas for a chart to draw itself again on; its figures are tested through the table beside it.
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const series = { buckets: window2.buckets, counts: [2, 1], people: [1, 1] };
const screens: ScreensAnswer = {
  window: window2,
  screens: [{ screenName: 'Home', views: 3, uniqueUsers: 2, avgTimeMs: 12_400, totalTimeMs: 37_200, entries: 2, exits: 1, exitRate: 33.3, bounceRate: 50, score: 82.4 }],
  detail: null,
  truncated: false,
};

describe('Screens', () => {
  it('lists screens and opens one', async () => {
    const api = mockApi({
      [`GET ${API}/screens`]: (c: { query: URLSearchParams }) => (c.query.get('name')
        ? { ...screens, detail: { screenName: 'Home', views: 3, avgTimeMs: 12_400, series, previousScreens: [], nextScreens: [{ key: 'Checkout', count: 2 }], elements: [], platforms: [] } }
        : screens),
    });
    show(<Screens title="Screens" />);
    expect(await screen.findByText('12.4 sec')).toBeInTheDocument();
    expect(screen.getByText('33.3%')).toBeInTheDocument();
    expect(screen.getByText('82 Good')).toBeInTheDocument();
    expect(screen.getByText('37.2 sec')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('cell', { name: 'Home' }));
    expect(await screen.findByText('Checkout')).toBeInTheDocument();
    expect(screen.getByText('Nobody came from another screen.')).toBeInTheDocument();
    expect(api.calls.at(-1)?.query.get('name')).toBe('Home');
  });

  it('says a score in words, and nothing under 20 views', () => {
    show(<><Score value={60} /><Score value={20} /><Score value={null} /></>);
    expect(screen.getByText('60 Fair')).toBeInTheDocument();
    expect(screen.getByText('20 Poor')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('explains what to send when there are no screen views', async () => {
    mockApi({ [`GET ${API}/screens`]: { ...screens, screens: [] } });
    show(<Screens title="Screens" />);
    expect(await screen.findByText(/Send a screen_view event/)).toBeInTheDocument();
  });
});

describe('Clickstream', () => {
  const elements: ElementsAnswer = {
    window: window2,
    elements: [{ key: 'pay', elementId: 'pay', elementName: 'Pay now', elementType: 'button', screenName: 'Checkout', clicks: 4, uniqueUsers: 3, repeatClicks: 1, screenViews: 8, ctr: 50 }],
    series,
    detail: null,
    truncated: false,
  };
  const detail = { key: 'pay', screenName: 'Checkout', clicks: 4, uniqueUsers: 3, series, people: [{ key: 'd:abcdef123456', count: 3 }], screens: [{ key: 'Cart', count: 1 }], platforms: [{ key: 'ios', count: 4 }], versions: [] };

  it('lists elements with their CTR', async () => {
    mockApi({ [`GET ${API}/elements`]: elements });
    show(<Clickstream title="Clickstream" />);
    expect(await screen.findByText('Pay now · button')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('opens an element: its trend, who clicked it and where', async () => {
    const api = mockApi({ [`GET ${API}/elements`]: (c: { query: URLSearchParams }) => (c.query.get('element') ? { ...elements, detail } : elements) });
    show(<Clickstream title="Clickstream" />);
    await userEvent.click(await screen.findByRole('cell', { name: 'Pay now · button' }));
    expect(await screen.findByRole('heading', { name: 'Clicks on Pay now' })).toBeInTheDocument();
    expect(screen.getByText('4 clicks by 3 people on Checkout')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Who clicked most' })).getByText('Visitor abcdef12')).toBeInTheDocument();
    expect(screen.getByText('Cart')).toBeInTheDocument();
    const { query } = api.calls.at(-1)!;
    expect([query.get('element'), query.get('screen')]).toEqual(['pay', 'Checkout']);
  });

  it('explains what to send when nothing was clicked', async () => {
    mockApi({ [`GET ${API}/elements`]: { ...elements, elements: [] } });
    show(<Clickstream title="Clickstream" />);
    expect(await screen.findByText(/Send an element_click event/)).toBeInTheDocument();
  });

  it('names an element by its id when it has no name, and writes a dash for a missing screen', async () => {
    mockApi({ [`GET ${API}/elements`]: { ...elements, elements: [{ ...elements.elements[0]!, elementName: '', elementType: '', screenName: '' }], detail } });
    show(<Clickstream title="Clickstream" />);
    expect(await screen.findByRole('cell', { name: 'pay' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '—' })).toBeInTheDocument();
    expect(screen.queryByText(/· button/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('cell', { name: 'pay' }));
    expect(await screen.findByRole('heading', { name: 'Clicks on pay' })).toBeInTheDocument();
    expect(screen.getByText('4 clicks by 3 people on a screen with no name')).toBeInTheDocument();
  });
});
