import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BlockedStats } from './api.ts';
import { BlockedRequests } from './Blocked.tsx';
import { API, asMember } from './fixtures.ts';

const STATS = `GET ${API}/blocked-stats`;
const LIST = `GET ${API}/m/blocked-requests`;
const stats = (more: Partial<BlockedStats> = {}): BlockedStats => ({
  at: '2026-12-19T10:00:00Z', refused: 4, watched: 1,
  hours: [{ at: '2026-12-19T09:00:00Z', refused: 4, watched: 1 }, { at: '2026-12-19T10:00:00Z', refused: 0, watched: 0 }],
  rules: [{ name: 'Sign-in burst', count: 5 }], callers: [{ name: '1.2.3.4', count: 5 }], portals: [{ name: 'crm', count: 5 }], ...more,
});
const page = { items: [record({ summary: '1.2.3.4 went over Sign-in burst', mode: 'enforce' })], total: 1, page: 1, pageSize: 25 };

afterEach(() => vi.useRealTimers());

describe('Blocked requests', () => {
  it('adds up the last 24 hours above the list, which nobody writes by hand', async () => {
    mockApi({ [STATS]: stats(), [LIST]: page });
    renderPage(<BlockedRequests title="Blocked requests" />, asMember);
    const rules = await screen.findByRole('table', { name: 'Rules that stop most' });
    expect(rules).toHaveTextContent('Sign-in burst5');
    expect(screen.getByRole('table', { name: 'Who was stopped most' })).toHaveTextContent('1.2.3.4');
    expect(screen.getByRole('table', { name: 'Where' })).toHaveTextContent('crm');
    expect(await screen.findByText('1.2.3.4 went over Sign-in burst')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new/i })).not.toBeInTheDocument();
  });

  it('reads the figures again every half minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = mockApi({ [STATS]: stats({ refused: 0, watched: 0, rules: [], callers: [], portals: [] }), [LIST]: page });
    renderPage(<BlockedRequests title="Blocked requests" />, asMember);
    expect(await screen.findByText('Only watched')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Where' })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    await waitFor(() => expect(api.to(STATS).length).toBeGreaterThan(1));
  });

  it('says when the figures cannot be read', async () => {
    const api = mockApi({ [STATS]: new Response('{"error":"Away"}', { status: 503 }), [LIST]: page });
    renderPage(<BlockedRequests title="Blocked requests" />, asMember);
    const alert = (await screen.findByText('Away')).closest<HTMLElement>('[role=alert]')!;
    await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.to(STATS)).toHaveLength(2));
  });
});
