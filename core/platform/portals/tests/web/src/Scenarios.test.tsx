import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Scenario, ScenarioAnswer } from './api.ts';
import { API, bug, choices, definition, member, PROJECTS } from './fixtures.ts';
import { Scenarios } from './Scenarios.tsx';

const LIST = `GET ${API}/scenarios`;
const CHOICES = `GET ${API}/run-choices`;
const open = () => renderPage(<Scenarios title="Scenarios" />, { definition, session: member, path: '/o/acme/scenarios' });
const scenario = (over: Partial<Scenario> = {}): Scenario => ({
  key: 'k1', name: 'a guest pays', suite: 'checkout', file: 'pay.spec.ts', kind: 'e2e', status: 'passed', message: '', durationMs: 900, at: '2026-12-10T10:00:00Z', runs: 4, failed: 0, run: 'r1',
  bug: null, case: null, steps: [], links: [], ...over,
});
const answer = (over: Partial<ScenarioAnswer> = {}): ScenarioAnswer => ({
  items: [
    scenario({
      status: 'failed', message: 'no receipt', failed: 1, bug, case: { id: 'c1', title: 'Pay with a card' },
      steps: [{ name: 'Open the cart', status: 'passed' }, { name: 'Press Pay', status: '' }], links: [{ label: 'Video', url: 'https://ci.example.com/v/1' }],
    }),
    scenario({ key: 'k2', name: 'opens the shop', suite: '' }),
  ],
  runs: 4, more: true, lost: [{ test: 'an old name', case: { id: 'c2', title: 'Open the shop' } }], ...over,
});

describe('Scenarios', () => {
  it('lists every test with its last result, and opens one', async () => {
    const api = mockApi({ ...PROJECTS, [CHOICES]: choices, [LIST]: answer() });
    open();
    const line = (await screen.findByText('a guest pays')).closest('tr')!;
    expect(within(line).getByText('1 of 4')).toBeInTheDocument();
    expect(within(line).getByText('Pay with a card')).toBeInTheDocument();
    expect(screen.getByText('No suite')).toBeInTheDocument();
    expect(screen.getByText(/There are more than these/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Cases without a run' })).getByRole('link', { name: 'Open the shop' })).toHaveAttribute('href', '/o/acme/cases?case=c2');
    expect(Object.fromEntries(api.to(LIST)[0]!.query)).toEqual({ project: 'p1', kind: 'e2e', branch: '' });
    await userEvent.click(screen.getByText('a guest pays'));
    const drawer = await screen.findByRole('dialog');
    expect(within(drawer).getByText('no receipt')).toBeInTheDocument();
    expect(within(drawer).getByText('Press Pay')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Video' })).toHaveAttribute('href', 'https://ci.example.com/v/1');
    expect(within(drawer).getByRole('link', { name: 'Tax is wrong' })).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByText('opens the shop'));
    expect(within(await screen.findByRole('dialog')).queryByText('Steps')).not.toBeInTheDocument();
  });

  it('starts with every kind when there is no journey test, and filters by branch', async () => {
    const api = mockApi({ ...PROJECTS, [CHOICES]: { ...choices, kinds: ['unit'] }, [LIST]: answer({ items: [], more: false, lost: [] }) });
    open();
    expect(await screen.findByText(/No run of this choice has tests/)).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Branch' }));
    await userEvent.click(await screen.findByRole('option', { name: 'feature' }));
    await waitFor(() => expect(Object.fromEntries(api.to(LIST).at(-1)!.query)).toEqual({ project: 'p1', kind: '', branch: 'feature' }));
  });

  it('lets a failed load be tried again', async () => {
    const down = { status: 500, body: { error: 'Try later.' } };
    const api = mockApi({ ...PROJECTS, [CHOICES]: down, [LIST]: { status: 500, body: { error: 'No list now.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
    api.set(CHOICES, choices);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No list now.')).toBeInTheDocument();
  });
});
