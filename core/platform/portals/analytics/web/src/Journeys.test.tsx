import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JourneysAnswer } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { Journeys } from './Journeys.tsx';

const answer: JourneysAnswer = {
  window: window2,
  length: 4,
  start: null,
  sessions: 12,
  journeys: [
    { screens: ['Home', 'Checkout'], ended: false, sessions: 8, people: 7, share: 66.7 },
    { screens: ['Home'], ended: true, sessions: 4, people: 4, share: null },
  ],
  screens: [{ key: 'Home', count: 12 }, { key: 'Checkout', count: 8 }],
  truncated: false,
};

describe('Journeys', () => {
  it('lists the paths, and whether the visit went on', async () => {
    mockApi({ [`GET ${API}/journeys`]: answer });
    show(<Journeys title="Journeys" />);
    expect(await screen.findByRole('heading', { name: '12 visits with a path' })).toBeInTheDocument();
    const on = within(screen.getByRole('row', { name: /Home → Checkout/ }));
    expect(on.getByText('Went on')).toBeInTheDocument();
    expect(on.getByText('66.7%')).toBeInTheDocument();
    expect(screen.getByText('Left')).toBeInTheDocument();
  });

  it('starts from a screen, and follows as many as asked', async () => {
    const api = mockApi({ [`GET ${API}/journeys`]: answer });
    show(<Journeys title="Journeys" />);
    await screen.findByText('Went on');
    await userEvent.click(screen.getByRole('combobox', { name: 'Starting from' }));
    await userEvent.click(screen.getByRole('option', { name: 'Checkout' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('start')).toBe('Checkout'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Screens to follow' }));
    await userEvent.click(screen.getByRole('option', { name: '2' }));
    await waitFor(() => expect(api.calls.at(-1)?.query.get('length')).toBe('2'));
  });

  it('says when nobody opened a screen', async () => {
    mockApi({ [`GET ${API}/journeys`]: { ...answer, sessions: 0, journeys: [], screens: [] } });
    show(<Journeys title="Journeys" />);
    expect(await screen.findByText('No visit opened a screen in this period.')).toBeInTheDocument();
  });
});
