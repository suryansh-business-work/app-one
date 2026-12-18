import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EndpointTests, SetupChecks } from './api.ts';
import { State } from './common.tsx';
import { definition, health, ORG } from './fixtures.ts';
import { Health } from './Health.tsx';
import { Overview } from './Overview.tsx';

// jsdom has no canvas to draw on.
vi.mock('react-chartjs-2', () => ({ Bar: () => null, Doughnut: () => null, Line: () => null }));

const HEALTH = `GET ${ORG}/health`;
const CHECKS = `POST ${ORG}/health/checks`;
const TESTS = `POST ${ORG}/api/test-all`;
const SUMMARY = `GET ${ORG}/summary`;
const show = (role: 'owner' | 'member' = 'owner') => renderPage(<Health title="Health" />, { definition, session: sessionAs('developers', role) });

const checks = (pass: number, warn: number, fail: number): SetupChecks => ({
  pass, warn, fail,
  checks: [
    { group: 'API', name: 'Address', result: 'pass', detail: 'https://developers.example.com/api/v1', section: 'api-docs' },
    ...(fail ? [{ group: 'Webhooks', name: 'Order sync', result: 'fail' as const, detail: 'It answered 500.', section: 'webhooks' }] : []),
  ],
});
const tests = (failed: number): EndpointTests => ({
  passed: 1, failed,
  items: [
    { id: 'whoami', title: 'Check a key', method: 'GET', path: '/api/v1/whoami', ok: true, status: 200, ms: 4, error: null, correlationId: 'abc' },
    ...(failed ? [{ id: 'portals', title: 'List the portals', method: 'GET', path: '/api/v1/portals', ok: false, status: 500, ms: 9, error: 'Something went wrong here.', correlationId: 'def' }] : []),
  ],
});

describe('Health', () => {
  it('shows the backlog and how every way in and out does', async () => {
    const api = mockApi({ [HEALTH]: health });
    show();
    const ways = await screen.findByRole('region', { name: 'Ways in and out' });
    expect(within(ways).getByText('1,200 calls, 3 failed')).toBeInTheDocument();
    expect(within(ways).getByText('0 calls, 0 failed')).toBeInTheDocument();
    expect(within(ways).getByText('Nothing yet')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'API clients' })).getByText('429: too many calls')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Webhooks' })).getByText('It answered 500.')).toBeInTheDocument();
    expect(screen.getByText('Given up').parentElement).toHaveTextContent('4');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(api.to(HEALTH)).toHaveLength(2));
  });

  it('says when it does not load, and when there is nothing yet', async () => {
    const api = mockApi({ [HEALTH]: { status: 500, body: { error: 'Database down' } } });
    show('member');
    expect(await screen.findByText('Database down')).toBeInTheDocument();
    expect(screen.getByText("Only the organization's owners and admins can check the setup and run tests.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check the setup' })).not.toBeInTheDocument();
    api.set(HEALTH, { ...health, clients: [], webhooks: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No API clients yet.')).toBeInTheDocument();
    expect(screen.getByText('No webhooks yet.')).toBeInTheDocument();
  });

  it('checks the setup and leads to what is wrong', async () => {
    const api = mockApi({ [HEALTH]: health, [CHECKS]: checks(1, 0, 1) });
    show();
    const run = async () => userEvent.click(await screen.findByRole('button', { name: 'Check the setup' }));
    await run();
    expect(await screen.findByText('1 to fix, 0 to look at, 1 fine.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Setup checks' });
    expect(within(table).getByText('Webhooks: Order sync')).toBeInTheDocument();
    expect(within(table).getAllByRole('link', { name: 'Open' })).toHaveLength(1);
    expect(within(table).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/o/acme/webhooks');
    api.set(CHECKS, checks(1, 2, 0));
    await run();
    expect(await screen.findByText('0 to fix, 2 to look at, 1 fine.')).toBeInTheDocument();
    api.set(CHECKS, checks(1, 0, 0));
    await run();
    expect(await screen.findByText('All 1 checks are fine.')).toBeInTheDocument();
    api.set(CHECKS, { status: 500, body: { error: 'Try again later.' } });
    await run();
    expect(await screen.findByText('Try again later.')).toBeInTheDocument();
  });

  it('runs every safe call and shows which failed', async () => {
    const api = mockApi({ [HEALTH]: health, [TESTS]: tests(1) });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Run all tests' }));
    expect(await screen.findByText('1 of 2 calls failed.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Endpoint tests' });
    expect(within(table).getByText('Something went wrong here.')).toBeInTheDocument();
    expect(within(table).getByText('GET /api/v1/whoami')).toBeInTheDocument();
    api.set(TESTS, tests(0));
    await userEvent.click(screen.getByRole('button', { name: 'Run all tests' }));
    expect(await screen.findByText('All 1 calls work.')).toBeInTheDocument();
  });

  it('shows a state it does not know as it is', () => {
    renderPage(<State value="resting" />, { definition });
    expect(screen.getByText('resting')).toBeInTheDocument();
  });
});

describe('Overview', () => {
  const summary = {
    kpis: [{ id: 'active-keys', label: 'Active API keys', value: 3, format: 'number', hint: 'Keys that can call the API now' }],
    charts: [{ id: 'requests-per-day', title: 'API requests', description: 'Calls each day.', type: 'bar', axis: 'category', labels: ['a'], series: [{ key: 's', label: 'Calls', data: [4] }], format: 'number' }],
  };

  it('shows figures, deliveries, connections and charts that can be arranged', async () => {
    const api = mockApi({ [SUMMARY]: summary, [HEALTH]: health });
    renderPage(<Overview />, { definition });
    expect(await screen.findByText('Active API keys')).toBeInTheDocument();
    const connections = await screen.findByRole('region', { name: 'Connections' });
    expect(within(connections).getByText('API with keys')).toBeInTheDocument();
    expect(within(connections).getByText('Order sync')).toBeInTheDocument();
    expect(within(connections).getByRole('link', { name: 'Health' })).toHaveAttribute('href', '/o/acme/health');
    expect(screen.getByRole('region', { name: 'API requests' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download dashboard as PNG' })).toBeInTheDocument();
    expect(api.to(SUMMARY)[0]?.query.get('today')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps the figures when the health does not load, and tries again', async () => {
    const api = mockApi({ [SUMMARY]: summary, [HEALTH]: { status: 500, body: { error: 'Database down' } } });
    renderPage(<Overview />, { definition });
    expect(await screen.findByText('Database down')).toBeInTheDocument();
    expect(await screen.findByText('Active API keys')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Connections' })).not.toBeInTheDocument();
    api.set(HEALTH, health);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: 'Connections' })).toBeInTheDocument();
  });

  it('says when the figures do not load', async () => {
    mockApi({ [SUMMARY]: { status: 403, body: { error: 'You do not have access.' } }, [HEALTH]: health });
    renderPage(<Overview />, { definition });
    expect(await screen.findByText('You do not have access.')).toBeInTheDocument();
  });
});
