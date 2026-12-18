import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { FunnelAnswer, FunnelSteps } from './api.ts';
import { API, M, emptyPage, show, window2 } from './fixtures.ts';
import { Funnels, stepsOf } from './Funnels.tsx';

const checkout = record({ name: 'Checkout', steps: 'screen:Home\nevent:purchase', windowDays: 3, platform: 'ios' }, { id: 'f1' });
const result: FunnelAnswer = {
  window: window2,
  steps: [{ kind: 'screen', value: 'Home' }, { kind: 'event', value: 'purchase' }],
  result: [
    { entered: 10, conversionFromPrevious: null, conversionFromStart: 100, dropped: 6, medianMsFromPrevious: null },
    { entered: 4, conversionFromPrevious: 40, conversionFromStart: 40, dropped: 0, medianMsFromPrevious: 90_000 },
  ],
  afterStopping: [[{ key: 'Help', count: 4 }, { key: '', count: 2 }], []],
  truncated: false,
};
const known: FunnelSteps = {
  events: [{ step: 'event:purchase', label: 'purchase', count: 40 }],
  screens: [{ step: 'screen:Home', label: 'Home', count: 90 }],
  elements: [{ step: 'element:Checkout|pay', label: 'Pay now (Checkout)', count: 20 }],
  ready: [{ name: 'A visit to purchase', steps: ['event:screen_view', 'event:purchase'] }],
};

describe('stepsOf', () => {
  it('reads one step per line; a bare line is an event', () => {
    expect(stepsOf('screen:Home\n\nsign_up\nelement:Checkout|pay')).toEqual([
      { kind: 'screen', value: 'Home' },
      { kind: 'event', value: 'sign_up' },
      { kind: 'element', value: 'Checkout|pay' },
    ]);
  });
});

describe('Funnels', () => {
  it('checks the steps and the window before running', async () => {
    const api = mockApi({ [`GET ${M}/funnels`]: emptyPage });
    show(<Funnels title="Funnels" />);
    await userEvent.type(screen.getByLabelText('Steps'), 'screen:Home');
    await userEvent.clear(screen.getByLabelText('Days to finish'));
    await userEvent.type(screen.getByLabelText('Days to finish'), '40');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(screen.getByText('A funnel has 2 to 8 steps, one per line')).toBeInTheDocument();
    expect(screen.getByText('Allow 1 to 30 days to finish')).toBeInTheDocument();
    expect(api.to(`POST ${API}/funnel`)).toHaveLength(0);
  });

  it('runs a saved funnel on its platform and shows each step', async () => {
    const api = mockApi({ [`GET ${M}/funnels`]: { ...emptyPage, items: [checkout], total: 1 }, [`POST ${API}/funnel`]: result });
    show(<Funnels title="Funnels" />);
    await userEvent.click(await screen.findByRole('combobox', { name: 'Saved funnel' }));
    await userEvent.click(screen.getByRole('option', { name: 'Checkout' }));
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('1. Screen: Home')).toBeInTheDocument();
    expect(screen.getByText('1.5 min')).toBeInTheDocument();
    const after = within(screen.getByRole('table', { name: 'Stopped at 1. Screen: Home: where they went' }));
    expect(after.getByText('Help')).toBeInTheDocument();
    expect(after.getByText('Nowhere: they left')).toBeInTheDocument();
    expect(screen.queryByText(/Stopped at 2/)).not.toBeInTheDocument();
    const call = api.to(`POST ${API}/funnel`)[0]!;
    expect(call.body).toEqual({ steps: 'screen:Home\nevent:purchase', windowDays: 3 });
    expect(call.query.get('platform')).toBe('ios');
  });

  it('builds the steps from what the apps sent, or takes a ready-made funnel', async () => {
    mockApi({ [`GET ${M}/funnels`]: emptyPage, [`GET ${API}/funnel-steps`]: known });
    show(<Funnels title="Funnels" />);
    const add = screen.getByRole('combobox', { name: 'Add a step' });
    await userEvent.type(add, 'hom');
    await userEvent.click(await screen.findByRole('option', { name: 'Home · 90' }));
    expect(screen.getByLabelText('Steps')).toHaveValue('screen:Home');
    expect(add).toHaveValue('');
    await userEvent.type(add, 'pay');
    await userEvent.click(await screen.findByRole('option', { name: 'Pay now (Checkout) · 20' }));
    expect(screen.getByLabelText('Steps')).toHaveValue('screen:Home\nelement:Checkout|pay');
    await userEvent.type(add, 'zzz');
    expect(await screen.findByText('Nothing sent by that name in the last 30 days')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('combobox', { name: 'Saved funnel' }));
    await userEvent.click(screen.getByRole('option', { name: 'Ready-made: A visit to purchase' }));
    expect(screen.getByLabelText('Steps')).toHaveValue('event:screen_view\nevent:purchase');
  });

  it('shows the server field error', async () => {
    mockApi({ [`GET ${M}/funnels`]: emptyPage, [`POST ${API}/funnel`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { steps: 'Every step needs a value.' } } } });
    show(<Funnels title="Funnels" />);
    await userEvent.type(screen.getByLabelText('Steps'), 'a{enter}b');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('Every step needs a value.')).toBeInTheDocument();
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('clears the form for a saved funnel with no steps, and shows clicks and unnamed steps', async () => {
    let calls = 0;
    const api = mockApi({
      [`GET ${M}/funnels`]: { ...emptyPage, items: [record({}, { id: 'f2' })], total: 1 },
      [`POST ${API}/funnel`]: () => {
        calls += 1;
        if (calls === 1) throw new TypeError('Network down');
        return { ...result, steps: [{ kind: 'element', value: 'Checkout|pay' }] };
      },
    });
    show(<Funnels title="Funnels" />);
    await userEvent.type(screen.getByLabelText('Steps'), 'old step');
    await userEvent.click(await screen.findByRole('combobox', { name: 'Saved funnel' }));
    await userEvent.click(await screen.findByRole('option', { name: 'f2' }));
    expect(screen.getByLabelText('Steps')).toHaveValue('');
    expect(screen.getByLabelText('Days to finish')).toHaveValue(7);
    await userEvent.click(screen.getByRole('combobox', { name: 'Saved funnel' }));
    await userEvent.click(screen.getByRole('option', { name: 'Write the steps here' }));
    await userEvent.type(screen.getByLabelText('Steps'), 'element:Checkout|pay{enter}event:buy');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await screen.findByText('1. Click: Checkout|pay')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '2.' })).toBeInTheDocument();
    expect(api.to(`POST ${API}/funnel`).at(-1)?.query.has('platform')).toBe(false);
  });
});
