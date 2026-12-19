import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Enrollments } from './Enrollments.tsx';
import { API, definition, member, owner } from './fixtures.ts';
import { dismiss } from './planner/fixtures.ts';

const history = JSON.stringify([{ at: '2026-12-10T10:00:00Z', kind: 'enrolled', step: 0, text: 'Enrolled' }, { at: '2026-12-12T10:00:00Z', kind: 'sent', step: 1, text: 'Email sent' }]);
const sam = { ...record({ title: 'Sam in Welcome', status: 'active', stepIndex: 1, nextAt: '2026-12-22T10:00:00Z', history }, { id: 'e1' }), refs: { sequence: { title: 'Welcome' }, contact: { title: 'Sam' } } };
const kim = record({ title: 'Kim in Welcome', status: 'done' }, { id: 'e2' });
const open = (session = owner, routes: Record<string, unknown> = {}) => {
  const api = mockApi({ [`GET ${API}/m/enrollments`]: { items: [sam, kim], total: 2, page: 1, pageSize: 25 }, ...routes });
  renderPage(<Enrollments title="Enrollments" />, { definition, session });
  return api;
};
const press = async (name: string, scope: HTMLElement) => userEvent.click(await within(scope).findByRole('button', { name }));

describe('Enrollments', () => {
  it('shows what a person got, newest first, and pauses them', async () => {
    const api = open(owner, { [`POST ${API}/enrollments/e1/pause`]: { status: 409, body: { error: 'Already paused' } } });
    await userEvent.click(await screen.findByText('Sam in Welcome'));
    const drawer = await screen.findByRole('dialog', { name: 'Sam in Welcome' });
    expect(within(drawer).getAllByRole('listitem').map((l) => l.textContent?.split(': ')[1])).toEqual(['Email sent', 'Enrolled']);
    await press('Pause', drawer);
    await dismiss('Already paused');
    api.set(`POST ${API}/enrollments/e1/pause`, {});
    await press('Pause', drawer);
    expect(await screen.findByText('Paused.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('takes a person out after asking', async () => {
    const api = open(owner, { [`POST ${API}/enrollments/e2/remove`]: {} });
    await userEvent.click(await screen.findByText('Kim in Welcome'));
    const drawer = await screen.findByRole('dialog', { name: 'Kim in Welcome' });
    expect(within(drawer).queryByRole('button', { name: 'Pause' })).toBeNull();
    await press('Take out', drawer);
    await press('Cancel', await screen.findByRole('dialog', { name: 'Take this person out?' }));
    await press('Take out', drawer);
    await press('Take out', await screen.findByRole('dialog', { name: 'Take this person out?' }));
    expect(await screen.findByText('Taken out of the sequence.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/enrollments/e2/remove`)).toHaveLength(1);
  });

  it('changes many at once', async () => {
    const api = open(owner, {
      [`POST ${API}/enrollments/e1/pause`]: {}, [`POST ${API}/enrollments/e2/pause`]: { status: 409, body: { error: 'Done' } },
      [`POST ${API}/enrollments/e1/remove`]: {}, [`POST ${API}/enrollments/e2/remove`]: {},
    });
    const both = async () => {
      for (const n of ['Sam', 'Kim']) await userEvent.click(await screen.findByRole('checkbox', { name: `Select ${n} in Welcome` }));
    };
    await both();
    await press('Pause', document.body);
    expect(await screen.findByText('1 paused, 1 could not change.')).toBeInTheDocument();
    await both();
    await press('Take out', document.body);
    expect(await screen.findByText('Take 2 people out of their sequences?')).toBeInTheDocument();
    await press('Take out', await screen.findByRole('dialog'));
    expect(await screen.findByText('2 taken out.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/enrollments/e1/remove`)).toHaveLength(1);
  });

  it('is read-only for a member', async () => {
    open(member);
    await userEvent.click(await screen.findByText('Sam in Welcome'));
    const drawer = await screen.findByRole('dialog', { name: 'Sam in Welcome' });
    expect(within(drawer).queryByRole('button', { name: 'Pause' })).toBeNull();
    await press('Close', drawer);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
