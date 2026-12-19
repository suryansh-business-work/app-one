import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Insight } from './api.ts';
import { API, show, window2 } from './fixtures.ts';
import { badgeOf, Insights, sentenceOf } from './Insights.tsx';

const insight = (over: Partial<Insight> = {}): Insight => ({ kind: 'change', title: 'Deals created', format: 'number', value: 60, previous: 40, change: 50, good: null, target: null, metric: { source: 'records', portal: 'crm', module: 'deals', measure: 'created' }, ...over });

describe('what an insight says', () => {
  it('in a badge', () => {
    expect(badgeOf(insight({ kind: 'target' }))).toEqual({ label: 'Target missed', tone: 'bad' });
    expect(badgeOf(insight({ kind: 'new', good: true }))).toEqual({ label: 'New', tone: 'good' });
    expect(badgeOf(insight())).toEqual({ label: 'Up', tone: 'neutral' });
    expect(badgeOf(insight({ value: 10, good: false }))).toEqual({ label: 'Down', tone: 'warn' });
  });

  it('in a sentence', () => {
    expect(sentenceOf(insight())).toBe('From 40 to 60 (+50%).');
    expect(sentenceOf(insight({ value: 20, change: -50 }))).toBe('From 40 to 20 (-50%).');
    expect(sentenceOf(insight({ format: 'percent' }))).toBe('From 40% to 60%.');
    expect(sentenceOf(insight({ change: null }))).toBe('From 40 to 60.');
    expect(sentenceOf(insight({ kind: 'new', previous: 0 }))).toBe('60 now, none in the period before.');
    expect(sentenceOf(insight({ kind: 'target', target: 80 }))).toBe('60, where the target for this time is 80. It was 40 before.');
  });
});

describe('Insights', () => {
  it('lists what moved, each with what is behind it', async () => {
    mockApi({
      [`GET ${API}/insights`]: { window: window2, insights: [insight(), insight({ title: 'Collected', good: false, metric: { source: 'figures', figure: 'revenue-collected' } })] },
      [`POST ${API}/insights/explain`]: { text: 'Deals are up.', unsupported: [] },
    });
    show(<Insights title="Insights" />);
    const card = await screen.findByRole('article', { name: 'Collected' });
    expect(within(card).getByText('From 40 to 60 (+50%).')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'What is behind Deals created' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sum it up' }));
    expect(await screen.findByText('Deals are up.')).toBeInTheDocument();
  });

  it('says when nothing moved', async () => {
    mockApi({ [`GET ${API}/insights`]: { window: window2, insights: [] } });
    show(<Insights title="Insights" />);
    expect(await screen.findByText(/Nothing moved enough/)).toBeInTheDocument();
  });
});
