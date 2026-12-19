import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, member, ME } from './fixtures.ts';
import { HandOver } from './HandOver.tsx';
import type { HandOvers } from './people.ts';

const PATH = `${ME}/delegations`;
const item = (id: string, state: 'planned' | 'running' | 'over', toEmail = 'ravi@acme.com', note = '') =>
  ({ ...record({ toEmail, startDate: '2026-12-20', endDate: '2026-12-24', note }, { id }), state });
const page = (over: Partial<HandOvers> = {}): HandOvers => ({
  items: [], colleagues: [{ name: 'Ravi Kumar', email: 'ravi@acme.com', jobTitle: 'Seller' }, { name: null, email: 'nia@acme.com', jobTitle: null }], standsInFor: [], reports: 2, today: '2026-12-10', ...over,
});
const show = () => renderPage(<HandOver title="Hand over approvals" />, { definition, session: member });
const dialog = () => within(screen.getByRole('dialog'));
const day = (label: RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });

describe('Handing over approvals', () => {
  it('hands over to a colleague for some days', async () => {
    const api = mockApi({ [`GET ${PATH}`]: page(), [`POST ${PATH}`]: { status: 201, body: {} } });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Hand over approvals' }));
    day(/First day/, '2026-12-09');
    day(/Last day/, '2026-12-08');
    await userEvent.click(dialog().getByRole('button', { name: 'Hand over' }));
    for (const text of ['Choose who answers for you.', 'Choose today or a later day.', 'The last day cannot be before the first day.']) expect(await dialog().findByText(text)).toBeInTheDocument();
    await userEvent.click(dialog().getByRole('combobox', { name: /To/ }));
    expect(await screen.findByRole('option', { name: 'nia@acme.com' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'Ravi Kumar, Seller' }));
    day(/First day/, '2026-12-20');
    day(/Last day/, '2026-12-24');
    await userEvent.click(dialog().getByRole('button', { name: 'Hand over' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${PATH}`)[0]!.body).toEqual({ toEmail: 'ravi@acme.com', startDate: '2026-12-20', endDate: '2026-12-24', note: '' });
    expect(api.to(`GET ${PATH}`)).toHaveLength(2);
  });

  it('ends one after a question, and closes the form', async () => {
    const api = mockApi({ [`GET ${PATH}`]: page({ items: [item('h1', 'running', 'RAVI@acme.com', 'Thank you'), item('h2', 'over', 'old@acme.com')] }), [`POST ${PATH}/h1/end`]: { status: 500, body: { error: 'Not now.' } } });
    show();
    expect(await screen.findByText('Thank you')).toBeInTheDocument();
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('old@acme.com')).toBeInTheDocument();
    const end = async (answer: string) => {
      await userEvent.click(screen.getAllByRole('button', { name: 'End it' })[0]!);
      await userEvent.click((await screen.findAllByRole('button', { name: answer })).at(-1)!);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await end('Cancel');
    expect(api.to(`POST ${PATH}/h1/end`)).toHaveLength(0);
    await end('End it');
    expect(await screen.findByText('Not now.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    api.set(`POST ${PATH}/h1/end`, {});
    await end('End it');
    await waitFor(() => expect(api.to(`GET ${PATH}`)).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Hand over approvals' }));
    await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says for whom I stand in, also without reports of my own', async () => {
    mockApi({ [`GET ${PATH}`]: page({ reports: 0, standsInFor: ['ravi@acme.com', 'nia@acme.com'] }) });
    show();
    expect(await screen.findByText(/^Today you answer for Ravi Kumar, nia@acme.com/)).toBeInTheDocument();
    expect(screen.getByText(/nothing to hand over/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand over approvals' })).not.toBeInTheDocument();
  });
});
