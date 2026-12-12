import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalApp } from './PortalApp.tsx';
import { definition, jsonResponse, record, session } from './test/fixtures.ts';
import type { Session } from './types.ts';

type Call = { url: string; init: RequestInit };

function mockServer(current: Session = session) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const path = url.split('?')[0];
    if (path === '/api/session') return jsonResponse(current);
    if (path === '/api/o/acme/summary') {
      return jsonResponse({
        kpis: [{ id: 'open', label: 'Open deals', value: 12, format: 'number', hint: 'Not won yet' }, { id: 'rate', label: 'Win rate', value: 0.25, format: 'percent', hint: 'Won of all' }],
        charts: [{ id: 'by-stage', title: 'Deals by stage', description: 'Count per stage', type: 'bar', axis: 'category', labels: ['New', 'Won'], series: [{ key: 'count', label: 'Deals', data: [3, 1] }], format: 'number' }],
      });
    }
    if (path === '/api/o/acme/m/deals' && (init.method ?? 'GET') === 'GET') {
      return jsonResponse({ items: [record({ name: 'Big deal', stage: 'won', value: 5000, hot: true }, { source: 'hr.people:9' })], total: 1, page: 1, pageSize: 25 });
    }
    if (path === '/api/o/acme/m/deals' && init.method === 'POST') return jsonResponse(record({ name: 'New one', stage: 'new' }), 201);
    if (path === '/api/o/acme/m/deals/r1' && init.method === 'DELETE') return new Response(null, { status: 204 });
    if (path === '/api/o/acme/m/deals/r1/restore') return jsonResponse(record({ name: 'Big deal' }));
    return jsonResponse({ error: 'Not found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

const goTo = (path: string) => window.history.pushState({}, '', path);

describe('PortalApp', () => {
  beforeEach(() => goTo('/'));

  it('redirects / to the first organization and shows the overview', async () => {
    mockServer();
    render(<PortalApp definition={definition} />);
    expect(await screen.findByText('Open deals')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/o/acme');
    expect(screen.getByText('Deals by stage')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Switch organization' })).toHaveTextContent('Acme Corp');
    expect(screen.getByRole('link', { name: 'dashapp.cloud website' })).toHaveAttribute('href', 'https://dashapp.cloud/');
  });

  it('says so when the user has no organization', async () => {
    mockServer({ ...session, orgs: [] });
    render(<PortalApp definition={definition} />);
    expect(await screen.findByText('No organization yet')).toBeInTheDocument();
  });

  it('shows a not-found panel for an unknown organization', async () => {
    mockServer();
    goTo('/o/umbrella/deals');
    render(<PortalApp definition={definition} />);
    expect(await screen.findByText('Organization not found')).toBeInTheDocument();
  });

  it('lists records, creates one and deletes with undo', async () => {
    const calls = mockServer();
    const user = userEvent.setup();
    goTo('/o/acme/deals');
    render(<PortalApp definition={definition} />);
    const table = await screen.findByRole('table', { name: 'Deals' });
    expect(within(table).getByText('Big deal')).toBeInTheDocument();
    expect(within(table).getByText('from HR')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/o/acme/m/deals?sort=updatedAt&dir=desc&page=1&pageSize=25')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'New deal' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: /^Name/ }), 'New one');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved “New one”.')).toBeInTheDocument();
    const post = calls.find((c) => c.init.method === 'POST');
    expect(JSON.parse(String(post?.init.body))).toEqual({ values: { name: 'New one', stage: 'new', value: null, hot: false } });

    await user.click(within(table).getByRole('button', { name: 'Delete deal' }));
    expect(calls.some((c) => c.init.method === 'DELETE' && c.url === '/api/o/acme/m/deals/r1?version=1')).toBe(true);
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Restored “Big deal”.')).toBeInTheDocument();
  });
});
