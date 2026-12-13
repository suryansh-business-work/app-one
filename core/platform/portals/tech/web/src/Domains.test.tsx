import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Compare, Expiry } from './api.ts';
import { Certificates, PortMapping, StagingHosts } from './Domains.tsx';
import { emptyPage, M, options, TECH } from './fixtures.ts';

const domains = [{ id: 'd1', domain: 'example.com' }];
const compare: Compare = {
  productionCount: 3, stagingCount: 1, matched: 0, missingStaging: 1, missingProduction: 0, differs: 1, inSync: false,
  pairedTypes: ['A', 'AAAA', 'CNAME'], types: [],
  pairs: [
    { id: 'A|api', type: 'A', name: 'api', host: 'api.example.com', stagingName: 'staging.api', stagingHost: 'staging.api.example.com', productionValues: ['10.0.0.3'], stagingValues: [], ttl: 600, state: 'missing-staging', fixable: true },
    { id: 'A|app', type: 'A', name: 'app', host: 'app.example.com', stagingName: 'staging.app', stagingHost: 'staging.app.example.com', productionValues: ['10.0.0.1'], stagingValues: ['10.9.9.9'], ttl: 600, state: 'value-differs', fixable: true },
  ],
};

describe('Staging hosts', () => {
  it('compares a domain and syncs one host', async () => {
    const api = mockApi({
      [`GET ${TECH}/dns/staging`]: (call: { query: URLSearchParams }) => (call.query.get('domain') ? { domains, domain: domains[0], compare } : { domains, compare: null }),
      [`POST ${TECH}/dns/staging/sync`]: { updated: 0, created: 1, removed: 0 },
    });
    renderPage(<StagingHosts title="Staging hosts" />, options());
    await userEvent.click(await screen.findByLabelText('Domain'));
    await userEvent.click(await screen.findByRole('option', { name: 'example.com' }));
    const table = await screen.findByRole('table', { name: 'Hosts' });
    const api1 = within(table).getByText('api.example.com').closest('tr')!;
    expect(within(api1).getByText('No staging')).toBeInTheDocument();
    await userEvent.click(within(api1).getByRole('button', { name: 'Sync staging' }));
    expect(await screen.findByText(/staging\.api\.example\.com now matches production/)).toBeInTheDocument();
    expect(api.to(`POST ${TECH}/dns/staging/sync`)[0]?.body).toEqual({ domain: 'd1', type: 'A', name: 'api' });
  });
});

describe('Port mapping', () => {
  it('lists each host with where it goes', async () => {
    mockApi({ [`GET ${TECH}/dns/routes`]: { routes: [{ id: 'r1', domain: 'api.example.com', location: '/', target: 'http://127.0.0.1:4000', host: '127.0.0.1', port: 4000, tls: true }] } });
    renderPage(<PortMapping title="Port mapping" />, options());
    expect(await screen.findByText('http://127.0.0.1:4000')).toBeInTheDocument();
    expect(screen.getByText('4000')).toBeInTheDocument();
  });

  it('says when nothing is mapped', async () => {
    mockApi({ [`GET ${TECH}/dns/routes`]: { routes: [] } });
    renderPage(<PortMapping title="Port mapping" />, options());
    expect(await screen.findByText('No DNS record has a proxy target yet.')).toBeInTheDocument();
  });
});

describe('Certificates', () => {
  it('flags what needs renewing now', async () => {
    const expiry: Expiry = {
      today: '2026-12-12',
      certificates: [{ id: 'c1', name: 'app.example.com', expiresOn: '2026-12-11', daysLeft: -1, level: 'expired', autoRenew: true, renewWarning: false }],
      domains: [{ id: 'd1', name: 'example.com', expiresOn: '2026-12-22', daysLeft: 10, level: 'critical', autoRenew: false, renewWarning: true }],
    };
    mockApi({ [`GET ${TECH}/expiry`]: expiry, [`GET ${M}/ssl-certificates`]: emptyPage });
    renderPage(<Certificates title="SSL certificates" />, options());
    expect(await screen.findByText('2 certificates or domains need renewing now.')).toBeInTheDocument();
    expect(screen.getByText('Expired 1 days ago')).toBeInTheDocument();
    expect(screen.getByText('10 days left')).toBeInTheDocument();
    expect(screen.getByText('Off: renew by hand')).toBeInTheDocument();
  });
});

describe('Domains: every state', () => {
  const fail = { status: 500, body: { error: 'DNS service down' } };

  it('shows each page’s load failure', async () => {
    mockApi({ [`GET ${TECH}/dns/staging`]: fail, [`GET ${TECH}/dns/routes`]: fail, [`GET ${TECH}/expiry`]: fail });
    for (const page of [<StagingHosts key="s" title="Staging hosts" />, <PortMapping key="p" title="Port mapping" />, <Certificates key="c" title="SSL certificates" />]) {
      const { unmount } = renderPage(page, options());
      expect(await screen.findByText('DNS service down')).toBeInTheDocument();
      unmount();
    }
  });

  it('asks for a domain first when there is none', async () => {
    mockApi({ [`GET ${TECH}/dns/staging`]: { domains: [], compare: null } });
    renderPage(<StagingHosts title="Staging hosts" />, options());
    expect(await screen.findByText('Add a domain and its DNS records first.')).toBeInTheDocument();
  });

  it('says when staging matches, lists hosts with no values, and shows a failed sync', async () => {
    const synced: Compare = {
      ...compare, matched: 1, missingStaging: 0, differs: 0, inSync: true,
      pairs: [
        { ...compare.pairs[0]!, id: 'A|www', host: 'www.example.com', stagingHost: 'staging.www.example.com', productionValues: [], stagingValues: ['10.0.0.5'], state: 'missing-production', fixable: true },
        { ...compare.pairs[1]!, state: 'matched', stagingValues: ['10.0.0.1'] },
      ],
    };
    mockApi({
      [`GET ${TECH}/dns/staging`]: (call: { query: URLSearchParams }) => ({ domains, compare: call.query.get('domain') ? synced : null }),
      [`POST ${TECH}/dns/staging/sync`]: { status: 502, body: { error: 'The DNS provider refused the change.' } },
    });
    renderPage(<StagingHosts title="Staging hosts" />, options());
    await userEvent.click(await screen.findByLabelText('Domain'));
    await userEvent.click(await screen.findByRole('option', { name: 'example.com' }));
    expect(await screen.findByText('Staging matches production for every A, AAAA, CNAME host.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Hosts' });
    const www = within(table).getByText('www.example.com').closest('tr')!;
    expect(within(www).getByText('—')).toBeInTheDocument();
    const app = within(table).getByText('app.example.com').closest('tr')!;
    expect(within(app).queryByRole('button', { name: 'Sync staging' })).not.toBeInTheDocument();
    await userEvent.click(within(www).getByRole('button', { name: 'Sync staging' }));
    const alert = await screen.findByText('The DNS provider refused the change.');
    await userEvent.click(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('The DNS provider refused the change.')).not.toBeInTheDocument();
  });

  it('says when a domain has no records to pair', async () => {
    mockApi({ [`GET ${TECH}/dns/staging`]: (call: { query: URLSearchParams }) => ({ domains, compare: call.query.get('domain') ? { ...compare, pairs: [], pairedTypes: ['A'] } : null }) });
    renderPage(<StagingHosts title="Staging hosts" />, options());
    await userEvent.click(await screen.findByLabelText('Domain'));
    await userEvent.click(await screen.findByRole('option', { name: 'example.com' }));
    expect(await screen.findByText('This domain has no A records.')).toBeInTheDocument();
  });

  it('shows a mapping without a port or TLS', async () => {
    mockApi({ [`GET ${TECH}/dns/routes`]: { routes: [{ id: 'r1', domain: 'old.example.com', location: '/', target: 'http://legacy', host: null, port: null, tls: false }] } });
    renderPage(<PortMapping title="Port mapping" />, options());
    const row = (await screen.findByText('http://legacy')).closest('tr')!;
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(within(row).getByText('Plain')).toBeInTheDocument();
  });

  it('words one urgent item, today, no date and auto-renew', async () => {
    const expiry: Expiry = {
      today: '2026-12-12',
      certificates: [
        { id: 'c1', name: 'app.example.com', expiresOn: '2026-12-12', daysLeft: 0, level: 'critical', autoRenew: true, renewWarning: false },
        { id: 'c2', name: 'new.example.com', expiresOn: null, daysLeft: null, level: 'unknown', autoRenew: false, renewWarning: false },
      ],
      domains: [],
    };
    mockApi({ [`GET ${TECH}/expiry`]: expiry, [`GET ${M}/ssl-certificates`]: emptyPage });
    renderPage(<Certificates title="SSL certificates" />, options());
    expect(await screen.findByText('1 certificate or domain needs renewing now.')).toBeInTheDocument();
    expect(screen.getByText('Expires today')).toBeInTheDocument();
    const undated = screen.getByText('new.example.com').closest('tr')!;
    expect(within(undated).getByText('No date', { selector: 'td' })).toBeInTheDocument();
    expect(within(undated).getByText('—')).toBeInTheDocument();
    expect(within(undated).getByText('Off')).toBeInTheDocument();
    expect(within(screen.getByText('app.example.com').closest('tr')!).getByText('On')).toBeInTheDocument();
    expect(screen.getByText('Nothing to track yet.')).toBeInTheDocument();
  });

  it('shows no alarm when nothing is urgent', async () => {
    mockApi({ [`GET ${TECH}/expiry`]: { today: '2026-12-12', certificates: [], domains: [] }, [`GET ${M}/ssl-certificates`]: emptyPage });
    renderPage(<Certificates title="SSL certificates" />, options());
    expect(await screen.findAllByText('Nothing to track yet.')).toHaveLength(2);
    expect(screen.queryByText(/renewing now/)).not.toBeInTheDocument();
  });
});
