import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Estimate, PredictionsAnswer } from './api.ts';
import { API, eventList, profile, show } from './fixtures.ts';
import { lookBackLine, Predictions } from './Predictions.tsx';

vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));

const person = (actor: string, leaving: number, goal: number): Estimate => ({ actor, leaving, goal, reasons: ['Last came 12 days ago', '2 signs of trouble'], lastSeenAt: '2026-12-01T10:00:00Z' });
const base: PredictionsAnswer = { enough: false, people: 3, needed: 20, goals: ['sign_up'], truncated: false, looksAtDays: 28, aheadDays: 14, likelyFrom: 50 };
const back = { picked: 12, cameTrue: 9, cameTrueRate: 75, others: 8, othersRate: 0 };

describe('Predictions', () => {
  it('says how often the same estimate was right', () => {
    expect(lookBackLine(back, 14, 'did not come back')).toBe('How it did: 14 days ago it would have picked 12 people, and 9 of them (75%) did not come back. Of the 8 others, 0%.');
    expect(lookBackLine({ ...back, others: 0, othersRate: null }, 14, 'did not come back')).not.toContain('others');
    expect(lookBackLine({ ...back, picked: 0 }, 14, 'x')).toContain('picked nobody');
    expect(lookBackLine(undefined, 14, 'x')).toContain('Not enough data yet');
  });

  it('says that there is not enough data', async () => {
    mockApi({ [`GET ${API}/predictions`]: base });
    show(<Predictions title="Predictions" />);
    expect(await screen.findByText('Not enough data yet: an estimate needs 20 signed-in people in the last 28 days, and there were 3.')).toBeInTheDocument();
  });

  it('lists who may leave and who may reach a goal, and opens a person', async () => {
    mockApi({
      [`GET ${API}/predictions`]: { ...base, enough: true, people: 40, leaving: 7, reaching: 0, mayLeave: [person('u-1', 75, 5)], mayReach: [], lookBack: { leaving: back, reaching: back } },
      [`GET ${API}/users/u-1`]: profile, [`GET ${API}/event-list`]: eventList([]),
    });
    show(<Predictions title="Predictions" />);
    expect(await screen.findByText('about 75%')).toBeInTheDocument();
    expect(screen.getByText('Last came 12 days ago. 2 signs of trouble')).toBeInTheDocument();
    expect(screen.getByText('The first 1 of 7.')).toBeInTheDocument();
    expect(screen.getByText('Nobody stands out at the moment.')).toBeInTheDocument();
    expect(screen.getAllByText('Estimate')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'u-1' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the chance of a goal, and that no goals are set', async () => {
    mockApi({ [`GET ${API}/predictions`]: { ...base, enough: true, people: 40, goals: [], leaving: 0, reaching: 1, mayLeave: [], mayReach: [person('u-2', 0, 80)] } });
    show(<Predictions title="Predictions" />);
    expect(await screen.findByText('about 80%')).toBeInTheDocument();
    expect(screen.getByText(/no goal events are set/)).toBeInTheDocument();
    expect(screen.getByText('Nobody of 40 looks like leaving.')).toBeInTheDocument();
  });
});
