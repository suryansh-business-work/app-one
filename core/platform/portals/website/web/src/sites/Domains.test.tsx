import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import type { Domains as Answer, DomainState } from '../api.ts';
import { admin, API, M, page, site } from '../fixtures.ts';
import { Sites } from './Sites.tsx';

const DOMAINS = `${API}/sites/s1/domains`;
const domain = (host: string, state: DomainState, found: string[] = [], checkedAt: string | null = null) => ({
  host, state, found, checkedAt,
  records: [{ type: 'TXT', name: `_dashapp-site.${host}`, value: 'dashapp-site=acme' }, { type: 'CNAME', name: host, value: 'website.dashapp.cloud' }] as Answer['items'][number]['records'],
});
const answer = (items: Answer['items'], more: Partial<Answer> = {}): Answer => ({ items, addresses: ['203.0.113.9'], active: true, ...more });
const base = { [`GET ${M('sites')}`]: page([site]) };
const open = () => renderPage(<Sites title="Sites" />, { ...admin, path: '/o/acme?site=s1&tab=domains' });

it('shows the records to set and says when the site answers there', async () => {
  const api = mockApi({ ...base, [`GET ${DOMAINS}`]: answer([domain('acme.com', 'unknown'), domain('shop.dashapp.cloud', 'ours')]), [`POST ${DOMAINS}/check`]: {} });
  open();
  const card = async (name: string) => within(await screen.findByRole('region', { name }));
  const acme = await card('acme.com');
  expect(acme.getByText('Not checked')).toBeInTheDocument();
  expect(acme.getByLabelText('TXT name for acme.com')).toHaveValue('_dashapp-site.acme.com');
  expect(acme.getByLabelText('CNAME value for acme.com')).toHaveValue('website.dashapp.cloud');
  expect(acme.getByText(/set an A record to 203\.0\.113\.9 there/)).toBeInTheDocument();
  expect((await card('shop.dashapp.cloud')).queryByText(/TXT record/)).not.toBeInTheDocument();

  api.set(`GET ${DOMAINS}`, answer([domain('acme.com', 'elsewhere', ['198.51.100.1'], '2026-12-19T10:00:00Z'), domain('www.acme.com', 'works', ['203.0.113.9'], '2026-12-19T10:00:00Z')], { addresses: [] }));
  await userEvent.click(screen.getByRole('button', { name: 'Check now' }));
  expect(await screen.findByText(/It points to 198\.51\.100\.1 now\. Last checked/)).toBeInTheDocument();
  expect((await card('www.acme.com')).getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://www.acme.com');
  expect(screen.queryByText(/set an A record/)).not.toBeInTheDocument();

  api.set(`POST ${DOMAINS}/check`, { status: 500, body: { error: 'Try again later.' } });
  await userEvent.click(screen.getByRole('button', { name: 'Check now' }));
  expect(await screen.findByText('Try again later.')).toBeInTheDocument();
});

it('asks for a domain first, and says that an off site answers nowhere', async () => {
  mockApi({ ...base, [`GET ${DOMAINS}`]: answer([], { active: false }) });
  open();
  expect(await screen.findByText(/No domains yet/)).toBeInTheDocument();
  expect(screen.getByText(/This site is off/)).toBeInTheDocument();
});
