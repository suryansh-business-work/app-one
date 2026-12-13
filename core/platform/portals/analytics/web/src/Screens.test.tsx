import { mockApi } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ElementsAnswer, ScreensAnswer } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { Clickstream, Screens } from './Screens.tsx';

const series = { buckets: window2.buckets, counts: [2, 1], people: [1, 1] };
const screens: ScreensAnswer = {
  window: window2,
  screens: [{ screenName: 'Home', views: 3, uniqueUsers: 2, avgTimeMs: 12_400, totalTimeMs: 37_200, entries: 2, exits: 1, exitRate: 33.3, bounceRate: 50 }],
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
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByText('Checkout')).toBeInTheDocument();
    expect(screen.getByText('Nobody came from another screen.')).toBeInTheDocument();
    expect(api.calls.at(-1)?.query.get('name')).toBe('Home');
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
    truncated: false,
  };

  it('lists elements with their CTR', async () => {
    mockApi({ [`GET ${API}/elements`]: elements });
    show(<Clickstream title="Clickstream" />);
    expect(await screen.findByText('Pay now')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
  });

  it('explains what to send when nothing was clicked', async () => {
    mockApi({ [`GET ${API}/elements`]: { ...elements, elements: [] } });
    show(<Clickstream title="Clickstream" />);
    expect(await screen.findByText(/Send an element_click event/)).toBeInTheDocument();
  });

  it('names an element by its id when it has no name, and writes a dash for a missing screen', async () => {
    mockApi({ [`GET ${API}/elements`]: { ...elements, elements: [{ ...elements.elements[0]!, elementName: '', elementType: '', screenName: '' }] } });
    show(<Clickstream title="Clickstream" />);
    expect(await screen.findByRole('cell', { name: 'pay' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '—' })).toBeInTheDocument();
    expect(screen.queryByText(/· button/)).not.toBeInTheDocument();
  });
});
