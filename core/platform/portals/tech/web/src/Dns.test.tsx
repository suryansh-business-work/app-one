import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { DnsFound, DnsLive } from './api.ts';
import { DnsRecords } from './Dns.tsx';
import { emptyPage, M, options, pick, press, TECH } from './fixtures.ts';

const LIVE = `${TECH}/dns/live`;
const FOUND = `${TECH}/dns/found`;
const at = '2026-12-19T08:00:00Z';
const seen = (id: string, state: string, more: object = {}) => ({ id, host: `${id}.example.com`, type: 'a', value: '203.0.113.7', state, seen: ['203.0.113.7'], error: null, ...more });
const live: DnsLive = {
  items: [seen('www', 'matches'), seen('api', 'differs', { seen: ['203.0.113.8', '203.0.113.9'] }), seen('old', 'missing', { seen: [] }), seen('slow', 'unknown', { seen: [], error: 'The resolver did not answer.' })],
  counts: { matches: 1, differs: 1, missing: 1, unknown: 1 }, checkedAt: at,
};
const domains = { ...emptyPage, items: [record({ domain: 'example.com' }, { id: 'd1' })], total: 1 };
const routes = { [`GET ${LIVE}`]: live, [`GET ${M}/domains`]: domains, [`GET ${M}/dns-records`]: emptyPage };
const open = () => renderPage(<DnsRecords title="DNS records" />, options());

describe('DNS records', () => {
  it('shows what is wrong first, then everything, and checks again', async () => {
    const api = mockApi({ ...routes, [`POST ${LIVE}`]: live });
    open();
    const table = await screen.findByRole('table', { name: 'Records seen' });
    expect(within(table).getByText(/203\.0\.113\.8\s+203\.0\.113\.9/)).toBeInTheDocument();
    expect(within(table).getByText('The resolver did not answer.')).toBeInTheDocument();
    expect(within(table).getByText('Not there')).toBeInTheDocument();
    expect(within(table).queryByText('www.example.com')).not.toBeInTheDocument();
    expect(screen.getByText(`Looked up ${formatDateTime(at)}`)).toBeInTheDocument();
    await press(document.body, 'Show all 4');
    expect(await screen.findByText('www.example.com')).toBeInTheDocument();
    await press(document.body, 'Show only what is wrong');
    expect(screen.queryByText('www.example.com')).not.toBeInTheDocument();
    await press(document.body, 'Check now');
    expect(await screen.findByText('Checked.')).toBeInTheDocument();
    expect(api.to(`POST ${LIVE}`)).toHaveLength(1);
  });

  it('says when nothing is wrong, and when nothing is written down', async () => {
    const api = mockApi({ ...routes, [`GET ${LIVE}`]: { items: [seen('www', 'matches')], counts: { matches: 1 }, checkedAt: at } });
    const { unmount } = open();
    expect(await screen.findByText('Nothing is wrong.')).toBeInTheDocument();
    unmount();
    api.set(`GET ${LIVE}`, { items: [], counts: {}, checkedAt: null });
    open();
    expect(await screen.findByText('No record is written down yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeDisabled();
  });

  it('finds records and writes the chosen ones down', async () => {
    const mx: DnsFound = { type: 'mx', name: '@', value: 'mail.example.com', ttl: 300, priority: 10 };
    const a: DnsFound = { type: 'a', name: 'app', value: '203.0.113.5', ttl: 300, priority: null };
    const api = mockApi({ ...routes, [`GET ${FOUND}`]: { domain: 'example.com', items: [mx, a] }, [`POST ${FOUND}`]: { added: 0, left: ['MX @'] } });
    open();
    expect(await screen.findByRole('button', { name: 'Find' })).toBeDisabled();
    await waitFor(() => expect(api.to(`GET ${M}/domains`)).not.toHaveLength(0));
    await pick(document.body, 'Domain', 'example.com');
    await press(document.body, 'Find');
    const table = await screen.findByRole('table', { name: 'Found records' });
    expect(within(table).getByText('10 mail.example.com')).toBeInTheDocument();
    for (const name of ['Add a app 203.0.113.5', 'Add mx @ mail.example.com', 'Add mx @ mail.example.com']) await userEvent.click(within(table).getByRole('checkbox', { name }));
    await press(document.body, 'Write down 1');
    // A message of the test before may still be in its place.
    expect(await screen.findByText(/fit: MX @\./, {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`GET ${FOUND}`)[0]?.query.get('domain')).toBe('d1');
    expect(api.to(`POST ${FOUND}`)[0]?.body).toEqual({ domain: 'd1', records: [mx] });

    api.set(`POST ${FOUND}`, { added: 1, left: [] });
    await press(document.body, 'Find');
    await press(document.body, 'Write down 2');
    await waitFor(() => expect(screen.queryByRole('table', { name: 'Found records' })).not.toBeInTheDocument());
    api.set(`GET ${FOUND}`, { domain: 'example.com', items: [] });
    await press(document.body, 'Find');
    expect(await screen.findByText('Everything found is written down already.')).toBeInTheDocument();
  }, 20_000);
});
