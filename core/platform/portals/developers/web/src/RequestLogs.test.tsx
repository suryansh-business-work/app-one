import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import portal from '../../portal.json';
import { ApiDocs } from './ApiDocs.tsx';
import { ApiKeys } from './ApiKeys.tsx';
import { custom } from './custom.tsx';
import { IntegrationLogs, logTone } from './IntegrationLogs.tsx';
import { outcomeTone, RequestLogs } from './RequestLogs.tsx';

const definition = portal as PortalDefinition;
const STATS = '/api/o/acme/requests/stats';
const stats = {
  from: '2026-12-06', to: '2026-12-12', total: 4, failed: 1, errorRate: 0.25, avgMs: 12.5, p95Ms: 40,
  byOutcome: [], perDay: [{ day: '2026-12-12', total: 4, failed: 1 }],
};
const call = record({ summary: 'GET /api/v1/whoami 429', outcome: 'refused', statusCode: 429, durationMs: 3, apiKey: 'k1', occurredAt: '2026-12-12T10:00:00Z' }, { id: 'q1', refs: { apiKey: { id: 'k1', title: 'CI key', deleted: false } } });

describe('Request logs', () => {
  it('shows the period figures and every call, by outcome', async () => {
    const api = mockApi({ [`GET ${STATS}`]: stats, 'GET /api/o/acme/m/api-requests': { items: [call], total: 1, page: 1, pageSize: 25 } });
    renderPage(<RequestLogs title="Request logs" />, { definition });
    expect(await screen.findByText('12.5 ms')).toBeInTheDocument();
    expect(screen.getByText('40 ms')).toBeInTheDocument();
    expect(screen.getByText('25% of requests')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Requests per day' })).toBeInTheDocument();
    expect(await screen.findByText('GET /api/v1/whoami 429')).toBeInTheDocument();
    expect(screen.getByText('CI key')).toBeInTheDocument();
    expect(api.to(`GET ${STATS}`)[0]?.query.get('days')).toBe('7');
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 30 days' }));
    expect(api.to(`GET ${STATS}`).at(-1)?.query.get('days')).toBe('30');
    await userEvent.click(screen.getByRole('tab', { name: 'Refused key' }));
    expect(api.to('GET /api/o/acme/m/api-requests').at(-1)?.query.get('f.outcome')).toBe('refused');
  });

  it('says when no key was used and when the figures fail', async () => {
    const api = mockApi({ [`GET ${STATS}`]: { ...stats, total: 0, failed: 0, errorRate: null, avgMs: null, p95Ms: null }, 'GET /api/o/acme/m/api-requests': { items: [], total: 0, page: 1, pageSize: 25 } });
    const view = renderPage(<RequestLogs title="Request logs" />, { definition });
    expect(await screen.findByText('No calls with an API key in this period.')).toBeInTheDocument();
    expect(screen.getByText('No requests')).toBeInTheDocument();
    expect(await screen.findByText('No requests logged yet.')).toBeInTheDocument();
    view.unmount();
    api.set(`GET ${STATS}`, { status: 403, body: { error: 'You do not have access to this organization in this portal.' } });
    renderPage(<RequestLogs title="Request logs" />, { definition });
    expect(await screen.findByText('You do not have access to this organization in this portal.')).toBeInTheDocument();
  });

  it('colours outcomes and statuses', () => {
    expect(outcomeTone('outcome', 'server-error')).toBe('bad');
    expect(outcomeTone('method', 'get')).toBeUndefined();
    expect(logTone('status', 'retrying')).toBe('warn');
    expect(logTone('kind', 'callback')).toBe('info');
    expect(logTone('origin', 'website')).toBeUndefined();
  });

  it('gives each custom section its page', () => {
    expect(custom).toEqual({ 'api-keys': ApiKeys, 'api-requests': RequestLogs, 'api-docs': ApiDocs, 'integration-logs': IntegrationLogs });
  });
});

describe('Integration logs', () => {
  it('lists calls by status, filters by kind and shows the request and answer', async () => {
    const log = record({ summary: 'Applicant created', kind: 'api-request', status: 'failed', integration: 'website', request: '{"name":"Asha"}', response: '{"error":"duplicate"}', error: 'Duplicate applicant' }, { id: 'l1' });
    const api = mockApi({ 'GET /api/o/acme/m/integration-logs': { items: [log], total: 1, page: 1, pageSize: 25 } });
    renderPage(<IntegrationLogs title="Integration logs" />, { definition });
    await userEvent.click(await screen.findByRole('tab', { name: 'Failed' }));
    expect(api.calls.at(-1)?.query.get('f.status')).toBe('failed');
    await userEvent.click(screen.getByRole('combobox', { name: 'Kind' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Callback' }));
    expect(api.calls.at(-1)?.query.get('f.kind')).toBe('callback');
    await userEvent.click(await screen.findByText('Applicant created'));
    expect(screen.getByLabelText('Request').textContent).toContain('"name": "Asha"');
    expect(screen.getByLabelText('Response').textContent).toContain('"error": "duplicate"');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  });
});
