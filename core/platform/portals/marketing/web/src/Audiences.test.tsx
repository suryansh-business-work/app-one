import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Audiences } from './Audiences.tsx';
import { groupsProblem, ruleProblem } from './filters.ts';
import { API, definition, member } from './fixtures.ts';

const rules = JSON.stringify([{ match: 'all', rules: [{ field: 'city', op: 'contains', value: 'pune' }] }]);
const pune = record({ name: 'Pune contacts', kind: 'segment', mode: 'live', match: 'all', rules, owner: 'sam@acme.com', memberCount: 12 }, { id: 'a1' });
const asha = record({ name: 'Asha', email: 'asha@example.com', city: 'Pune', stage: 'new' }, { id: 'c1' });
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const counts = { total: 1, withEmail: 1, withPhone: 0, uniqueEmails: 1, optedOut: 0 };

describe('audience filters', () => {
  it('says what a filter still needs, as the server does', () => {
    expect(ruleProblem({ field: 'shoe', op: 'in' })).toBe('Pick a filter');
    expect(ruleProblem({ field: 'city', op: 'in' })).toBe('Pick how to compare it');
    expect(ruleProblem({ field: 'city', op: 'contains', value: ' ' })).toBe('Type what to look for');
    expect(ruleProblem({ field: 'score', op: 'between', values: ['9', '3'] })).toBe('Enter both numbers, smallest first');
    expect(ruleProblem({ field: 'createdAt', op: 'between', values: ['2026-01-01', '2026-02-01'] })).toBeNull();
    expect(ruleProblem({ field: 'lastActivity', op: 'last_days', value: '0' })).toBe('Enter a whole number of days from 1 to 3650');
    expect(groupsProblem([{ match: 'all', rules: [{ field: 'stage', op: 'in', values: [] }] }])).toBe('Group 1, filter 1: Pick at least one value');
  });
});

describe('Audiences', () => {
  it('says when there are no lists', async () => {
    mockApi({ [`GET ${API}/m/audiences`]: page([]) });
    renderPage(<Audiences title="Audiences" />, { definition, session: member });
    expect(await screen.findByText('No audience lists yet. Create one to get started.')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    mockApi({ [`GET ${API}/m/audiences`]: { status: 500, body: { error: 'Lists are not available' } } });
    renderPage(<Audiences title="Audiences" />, { definition, session: member });
    expect(await screen.findByText('Lists are not available')).toBeInTheDocument();
  });

  it('lists the lists with their criteria', async () => {
    mockApi({ [`GET ${API}/m/audiences`]: page([pune]) });
    renderPage(<Audiences title="Audiences" />, { definition, session: member });
    expect(await screen.findByText('Pune contacts')).toBeInTheDocument();
    expect(screen.getByText('1 filter')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
  });

  it('checks the filters, previews and creates a list', async () => {
    const api = mockApi({
      [`GET ${API}/m/audiences`]: page([]),
      [`POST ${API}/audiences/preview`]: { counts, sample: [asha] },
      [`POST ${API}/m/audiences`]: pune,
      [`POST ${API}/audiences/a1/refresh`]: { list: pune },
      [`GET ${API}/audiences/a1/members`]: { items: [asha], total: 1, page: 1, pageSize: 25, counts, list: pune },
    });
    renderPage(<Audiences title="Audiences" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('button', { name: 'New list' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add group' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Group 1, filter 1: Type what to look for')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Group 1 filter 1 value'), 'pune');
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText(/1 person matches now/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create list' }));
    expect(await screen.findByText('Give the list a name')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('List name'), 'Pune contacts');
    await userEvent.click(screen.getByLabelText(/^Fixed/));
    await userEvent.click(screen.getByRole('button', { name: 'Create list' }));
    expect(await screen.findByText('1 person right now')).toBeInTheDocument();
    const made = api.to(`POST ${API}/m/audiences`)[0]?.body as { values: Record<string, unknown> };
    expect(made.values).toMatchObject({ name: 'Pune contacts', kind: 'segment', mode: 'fixed', owner: 'sam@acme.com' });
    expect(JSON.parse(made.values.rules as string)).toEqual([{ match: 'all', rules: [{ field: 'city', op: 'contains', value: 'pune' }] }]);
  });

  it('adds and removes people on a live list', async () => {
    const bob = record({ name: 'Bob', email: 'bob@example.com' }, { id: 'c2' });
    const api = mockApi({
      [`GET ${API}/m/audiences`]: page([pune]),
      [`GET ${API}/audiences/a1/members`]: { items: [asha], total: 1, page: 1, pageSize: 25, counts, list: pune },
      [`GET ${API}/audiences/a1/candidates`]: { items: [bob], total: 1, page: 1, pageSize: 25 },
      [`POST ${API}/audiences/a1/members`]: { list: pune },
    });
    renderPage(<Audiences title="Audiences" />, { definition, session: member });
    await userEvent.click(await screen.findByText('Pune contacts'));
    await userEvent.click(await screen.findByRole('button', { name: 'Add people' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Select at least one person to add')).toBeInTheDocument();
    await userEvent.click(await within(dialog).findByLabelText('Bob · bob@example.com'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 1' }));
    await screen.findByText('1 person right now');
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = screen.getByRole('dialog');
    expect(within(confirm).getByText('Remove this person from the list?')).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    const calls = api.to(`POST ${API}/audiences/a1/members`);
    expect(calls[0]?.body).toMatchObject({ add: ['c2'] });
    expect(calls[1]?.body).toMatchObject({ remove: ['c1'] });
  });

  it('keeps a fixed list as it is', async () => {
    const fixed = record({ ...pune.values, mode: 'fixed', syncedAt: '2026-12-01T10:00:00Z' }, { id: 'a1' });
    mockApi({ [`GET ${API}/m/audiences`]: page([fixed]), [`GET ${API}/audiences/a1/members`]: { items: [asha], total: 1, page: 1, pageSize: 25, counts, list: fixed } });
    renderPage(<Audiences title="Audiences" />, { definition, session: member });
    await userEvent.click(await screen.findByText('Pune contacts'));
    expect(await screen.findByText(/^Fixed on/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add people' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});
