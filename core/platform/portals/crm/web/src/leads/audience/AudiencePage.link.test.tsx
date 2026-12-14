import { mockApi, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from '../../fixtures.ts';
import { AudiencePage } from './AudiencePage.tsx';
import type { AudienceRow } from './api.ts';

vi.setConfig({ testTimeout: 30_000 });

const row = (id: string, name: string): AudienceRow => ({
  id, name, phone: '+91 98765 43210', whatsapp: null, email: null, stage: 'new', stageName: 'New', city: 'Pune', area: null, leadType: 'business',
  tags: [], aiTags: [], leftOut: false, replied: false, createdAt: '2026-12-01T00:00:00Z',
});
const onPage = [row('a', 'Blue Cafe'), row('b', 'Red Cafe')];
const routes = (byId: (c: ApiCall) => unknown) => ({
  [`GET ${CRM}/audience/stats`]: { total: 2, replied: 0, converted: 0, optedOut: 0, sendable: 2 },
  [`GET ${CRM}/audience/facets`]: { fields: [] },
  [`GET ${CRM}/audience/lists`]: { items: [] },
  [`POST ${CRM}/audience/table`]: (c: ApiCall) => ((c.body as { ids?: string[] }).ids ? byId(c) : { items: onPage, total: 2, page: 1, pageSize: 25 }),
  [`GET ${CRM}/audience/insight/far`]: { insight: null, aiTags: [], confidence: null, taggedAt: null },
});
const byIdCalls = (calls: ApiCall[]) => calls.filter((c) => c.path === `${CRM}/audience/table` && (c.body as { ids?: string[] }).ids);

describe('Audience › a contact opened from a link', () => {
  it('reads a contact that is not on this page by its id and opens it', async () => {
    const api = mockApi(routes(() => ({ items: [row('far', 'Far Cafe')], total: 1, page: 1, pageSize: 10 })));
    renderPage(<AudiencePage title="Audience" />, { session: member, definition, path: '/o/acme/audience?contact=far' });
    expect(await screen.findByRole('dialog', { name: 'Far Cafe' })).toBeInTheDocument();
    expect(byIdCalls(api.calls)[0]!.body).toMatchObject({ ids: ['far'], page: 1, pageSize: 10 });
  });

  it('sorts by a column, flips it, and moves to another; an unknown dialling code has no country', async () => {
    const api = mockApi(routes(() => ({ items: [], total: 0, page: 1, pageSize: 10 })));
    api.set(`POST ${CRM}/audience/table`, { items: [{ ...row('a', 'Blue Cafe'), phone: '+0 1234 5678' }], total: 1, page: 1, pageSize: 25 });
    renderPage(<AudiencePage title="Audience" />, { session: member, definition, path: '/o/acme/audience' });
    const table = await screen.findByRole('table', { name: 'Audience' });
    const blue = (await within(table).findByText('Blue Cafe')).closest('tr') as HTMLElement;
    expect(within(blue).getAllByRole('cell')[3]).toHaveTextContent('—');
    const last = () => api.to(`POST ${CRM}/audience/table`).at(-1)!.body as { sort?: string; dir?: string };
    fireEvent.click(within(table).getByRole('button', { name: 'Name' }));
    await waitFor(() => expect(last()).toMatchObject({ sort: 'name', dir: 'asc' }));
    fireEvent.click(within(table).getByRole('button', { name: 'Name' }));
    await waitFor(() => expect(last()).toMatchObject({ sort: 'name', dir: 'desc' }));
    fireEvent.click(within(table).getByRole('button', { name: 'Name' }));
    await waitFor(() => expect(last()).toMatchObject({ sort: 'name', dir: 'asc' }));
    fireEvent.click(within(table).getByRole('button', { name: 'City' }));
    await waitFor(() => expect(last()).toMatchObject({ sort: 'city', dir: 'asc' }));
  });

  it('opens nothing when the linked contact is gone or cannot be read', async () => {
    const api = mockApi(routes(() => ({ items: [], total: 0, page: 1, pageSize: 10 })));
    const first = renderPage(<AudiencePage title="Audience" />, { session: member, definition, path: '/o/acme/audience?contact=gone' });
    expect(await screen.findByText('Blue Cafe')).toBeInTheDocument();
    await waitFor(() => expect(byIdCalls(api.calls)).toHaveLength(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    first.unmount();

    const failing = mockApi(routes(() => ({ status: 500, body: { error: 'Table is down' } })));
    renderPage(<AudiencePage title="Audience" />, { session: member, definition, path: '/o/acme/audience?contact=gone' });
    expect(await screen.findByText('Blue Cafe')).toBeInTheDocument();
    await waitFor(() => expect(byIdCalls(failing.calls)).toHaveLength(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Table is down')).not.toBeInTheDocument();
  });
});
