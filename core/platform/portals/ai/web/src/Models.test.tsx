import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Models as Data } from './api.ts';
import { API, days, FAILED, group, member, show, totals } from './fixtures.ts';
import { Models } from './Models.tsx';

const rate = record({ model: 'gpt-4o-mini', provider: 'openai', inputPer1m: 0.15, outputPer1m: 0.6 }, { id: 'r1', version: 2 });
const data = (over: Partial<Data> = {}): Data => ({
  rangeDays: 30, totals: totals({ unpricedCalls: 3 }), allTime: { calls: 900, totalTokens: 80000, costUsd: 41.5 }, daily: days(), byTask: [group('support.reply')], byModel: [group('gpt-4o-mini')], unpricedModels: [], rates: [rate], ...over,
});

describe('Model spend and prices', () => {
  it('is for owners and admins', () => {
    mockApi({});
    show(<Models title="Spend and rates" />, { session: member });
    expect(screen.getByText('Only owners and admins see model spend and prices')).toBeInTheDocument();
  });

  it('shows spend by task and model, and the price list', async () => {
    mockApi({ [`GET ${API}/models`]: data() });
    show(<Models title="Spend and rates" />);
    expect(await screen.findByRole('table', { name: 'Spend by task' })).toHaveTextContent('support.reply');
    expect(screen.getByText('$41.50')).toBeInTheDocument();
    expect(screen.getByText('900 calls, 80,000 tokens in the log')).toBeInTheDocument();
    const prices = screen.getByRole('table', { name: 'Prices' });
    expect(within(prices).getByText('$0.15')).toBeInTheDocument();
    expect(within(prices).getByText('OpenAI')).toBeInTheDocument();
  });

  it('lists every model with no price, and shows an unknown provider as a dash', async () => {
    const odd = record({ model: 'local-1', provider: 'homegrown', inputPer1m: 0, outputPer1m: 0 }, { id: 'r2' });
    mockApi({ [`GET ${API}/models`]: data({ unpricedModels: ['mystery-1', 'mystery-2'], rates: [odd] }) });
    show(<Models title="Spend and rates" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No price is set for mystery-1, mystery-2. Their calls count as $0 until you add one. See these calls');
    const row = within(screen.getByRole('table', { name: 'Prices' })).getAllByRole('row')[1]!;
    expect(within(row).getAllByRole('cell')[1]).toHaveTextContent('—');
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${API}/models`]: FAILED });
    show(<Models title="Spend and rates" />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('checks a new price and saves it', async () => {
    const api = mockApi({ [`GET ${API}/models`]: data({ rates: [] }), [`POST ${API}/m/rate-cards`]: rate });
    show(<Models title="Spend and rates" />);
    expect(await screen.findByText('No prices yet. Add the models your calls use.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add a price' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Output, USD per 1M tokens/), '-1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Model is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a number')).toBeInTheDocument();
    expect(within(dialog).getByText('Cannot be negative')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Model/), 'claude-haiku');
    await userEvent.type(within(dialog).getByLabelText(/Input, USD per 1M tokens/), '0.8');
    await userEvent.clear(within(dialog).getByLabelText(/Output, USD per 1M tokens/));
    await userEvent.type(within(dialog).getByLabelText(/Output, USD per 1M tokens/), '4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(api.to(`POST ${API}/m/rate-cards`)[0]?.body).toEqual({ values: { model: 'claude-haiku', provider: 'other', inputPer1m: 0.8, outputPer1m: 4, priceSource: 'manual' } });
  });

  it('prices a model calls use but the list lacks, and edits a price with its version', async () => {
    const api = mockApi({ [`GET ${API}/models`]: data({ unpricedModels: ['mystery-1'] }), [`PUT ${API}/m/rate-cards/r1`]: rate });
    show(<Models title="Spend and rates" />);
    await userEvent.click(await screen.findByRole('button', { name: 'mystery-1' }));
    expect(within(screen.getByRole('dialog')).getByLabelText(/^Model/)).toHaveValue('mystery-1');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Edit gpt-4o-mini' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(api.to(`PUT ${API}/m/rate-cards/r1`)[0]?.body).toMatchObject({ version: 2, values: { model: 'gpt-4o-mini', inputPer1m: 0.15 } });
  });
});
