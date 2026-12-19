import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { CRM, definition, member, owner, pick } from '../fixtures.ts';
import type { Choice } from './api.ts';
import { ReplaceChoice } from './ReplaceChoice.tsx';

vi.setConfig({ testTimeout: 30_000 });

const choice = (over: Partial<Choice> = {}): Choice => ({
  id: 'leadSource', label: 'Source', list: null, options: [{ value: 'referral', label: 'Referral' }, { value: 'event', label: 'Event' }],
  held: [{ value: 'referral', label: 'Referral', leads: 12, offered: true }, { value: 'walk-in', label: 'Walk-in', leads: 1, offered: false }], ...over,
});
const jobs = { 'GET /api/o/acme/jobs': { items: [], total: 0 } };
const open = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Change a value on leads' }));
  return screen.findByRole('dialog', { name: 'Change a value on leads' });
};

it('is not there for someone who may not change every lead', () => {
  const api = mockApi({});
  const { container } = renderPage(<ReplaceChoice />, { session: member, definition });
  expect(within(container).queryByRole('button', { name: 'Change a value on leads' })).not.toBeInTheDocument();
  expect(api.calls).toHaveLength(0);
});

it('changes one value for another and says how many leads change', async () => {
  let answer: unknown = { status: 422, body: { error: 'No lead has this value.', fields: { from: 'No lead has this value.' } } };
  const api = mockApi({
    ...jobs,
    [`GET ${CRM}/choices`]: { fields: [choice(), choice({ id: 'lostReason', label: 'Lost reason', held: [] })], canManage: true },
    [`POST ${CRM}/choices/replace`]: () => answer,
  });
  renderPage(<ReplaceChoice />, { session: owner, definition });
  const dialog = await open();
  const change = within(dialog).getByRole('button', { name: 'Change' });
  expect(await within(dialog).findByRole('combobox', { name: 'Value now' })).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(change);
  for (const text of ['Pick what to change.', 'Pick the value to change.', 'Pick the value they get.']) expect(await within(dialog).findByText(text)).toBeInTheDocument();

  await userEvent.click(within(dialog).getByRole('combobox', { name: 'What to change' }));
  // A field that no lead has a value for has nothing to change.
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Source']);
  await userEvent.click(screen.getByRole('option', { name: 'Source' }));
  await userEvent.click(within(dialog).getByRole('combobox', { name: 'Value now' }));
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Referral (12 leads)', 'Walk-in (1 lead, no longer offered)']);
  await userEvent.click(screen.getByRole('option', { name: /^Referral/ }));
  await pick('Change it to', 'Event', dialog);
  await userEvent.click(change);
  expect((await within(dialog).findAllByText('No lead has this value.')).length).toBeGreaterThan(1);

  answer = { id: 'j1', kind: 'lead-choices', label: 'x', status: 'queued', total: 12, succeeded: 0, failed: 0 };
  await userEvent.click(change);
  expect(await screen.findByText('Changing 12 leads in the background.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(api.to(`POST ${CRM}/choices/replace`)[1]!.body).toEqual({ field: 'leadSource', from: 'referral', to: 'event' });
});

it('shows what is wrong with the other two fields, and a job that does not know its leads yet', async () => {
  let answer: unknown = { status: 422, body: { error: 'Check the form.', fields: { field: 'Pick what to change.', to: 'Pick the value they get.' } } };
  mockApi({ ...jobs, [`GET ${CRM}/choices`]: { fields: [choice()], canManage: true }, [`POST ${CRM}/choices/replace`]: () => answer });
  renderPage(<ReplaceChoice />, { session: owner, definition });
  const dialog = await open();
  await within(dialog).findByRole('combobox', { name: 'What to change' });
  await pick('What to change', 'Source', dialog);
  await pick('Value now', 'Walk-in (1 lead, no longer offered)', dialog);
  await pick('Change it to', 'Referral', dialog);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Change' }));
  expect(await within(dialog).findByText('Pick what to change.')).toBeInTheDocument();
  expect(within(dialog).getByText('Pick the value they get.')).toBeInTheDocument();
  answer = { id: 'j1', total: null };
  await userEvent.click(within(dialog).getByRole('button', { name: 'Change' }));
  expect(await screen.findByText('Changing 0 leads in the background.')).toBeInTheDocument();
});

it('says so when no lead has a value from a list, and closes', async () => {
  mockApi({ ...jobs, [`GET ${CRM}/choices`]: { fields: [choice({ held: [] })], canManage: true } });
  renderPage(<ReplaceChoice />, { session: owner, definition });
  const dialog = await open();
  expect(await within(dialog).findByText('No lead has a value from a list yet.')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('shows a list that did not load and tries again', async () => {
  let answer: unknown = { status: 500, body: { error: 'The choices are down.' } };
  mockApi({ ...jobs, [`GET ${CRM}/choices`]: () => answer });
  renderPage(<ReplaceChoice />, { session: owner, definition });
  const dialog = await open();
  expect(await within(dialog).findByText('The choices are down.')).toBeInTheDocument();
  answer = { fields: [choice()], canManage: true };
  await userEvent.click(within(dialog).getByRole('button', { name: /try again|retry/i }));
  expect(await within(dialog).findByRole('combobox', { name: 'What to change' })).toBeInTheDocument();
});
