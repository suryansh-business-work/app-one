import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Records } from './Records.tsx';
import { API, AT, definition, knownRecord, message, RECORD, source } from './fixtures.ts';
import { Saved } from './Saved.tsx';
import { Search } from './Search.tsx';

const session = sessionAs('intel');
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('Search', () => {
  const show = (path = '/o/acme/search') => renderPage(<Search title="Search" />, { definition, session, path });

  it('finds records, narrows to a portal and opens one', async () => {
    const note = { ...source(2), portal: 'intel', portalName: 'Library', module: 'notes', kind: 'Note', record: 'n1', title: 'Refunds' };
    const calls = mockApi({
      [`GET ${API}/search`]: { total: 2, results: [source(1), note], sources: [{ id: 'crm', name: 'CRM', count: 1 }, { id: 'intel', name: 'Library', count: 1 }] },
      [RECORD]: { status: 404, body: { error: 'Intel does not know this record.' } },
      [`GET ${API}/records/intel/notes/n1`]: knownRecord({ portal: 'intel', module: 'notes', portalName: 'Library', kind: 'Note', record: 'n1', title: 'Refunds', url: '', flagged: true }),
    });
    show();
    expect(calls.calls).toHaveLength(0);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Words to find' }), 'won deal{Enter}');
    expect(await screen.findByText('2 records')).toBeInTheDocument();
    expect(screen.getByText('Deal 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask this as a question' })).toHaveAttribute('href', '/o/acme?ask=won%20deal');
    await userEvent.click(screen.getByRole('button', { name: 'CRM 1' }));
    await waitFor(() => expect(calls.to(`GET ${API}/search`).at(-1)?.query.get('portals')).toBe('crm'));
    await userEvent.click(screen.getByRole('button', { name: 'Everywhere' }));
    await waitFor(() => expect(calls.to(`GET ${API}/search`).at(-1)?.query.get('portals')).toBeNull());
    await userEvent.click(screen.getByText('Deal 1'));
    expect(await screen.findByText('Intel does not know this record.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await closed();
    await userEvent.click(screen.getByText('Refunds'));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText(/Intel treats it as data only/)).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open in the library' })).toHaveAttribute('href', '/o/acme/library?note=n1');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await closed();
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Words to find' }));
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(screen.queryByText('2 records')).not.toBeInTheDocument());
  }, 20_000);

  it('says when nothing fits and when it fails', async () => {
    const calls = mockApi({ [`GET ${API}/search`]: { status: 500, body: { error: 'Search is down.' } } });
    show('/o/acme/search?q=x');
    expect(await screen.findByText('Search is down.')).toBeInTheDocument();
    calls.set(`GET ${API}/search`, { total: 0, results: [], sources: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/No record you can open has these words/)).toBeInTheDocument();
  });
});

describe('Saved answers', () => {
  it('shows what was kept, searches it and lets it go', async () => {
    const calls = mockApi({ [`GET ${API}/saved`]: [message('m1', { saved: true, followUps: ['More?'] })], [`POST ${API}/messages/m1/save`]: message('m1'), [RECORD]: knownRecord({ url: '' }) });
    renderPage(<Saved title="Saved answers" />, { definition, session });
    expect(await screen.findByText('Claim of m1.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More?' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the chat' })).toHaveAttribute('href', '/o/acme?chat=c1');
    await userEvent.click(screen.getByText('[1] Deal 1'));
    // No page of the portal shows this kind of record: there is nothing to open.
    expect(await screen.findByText('Won')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in CRM' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await closed();
    calls.set(`GET ${API}/saved`, []);
    await userEvent.click(screen.getByRole('button', { name: 'Saved' }));
    expect(await screen.findByText(/Nothing saved yet/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search saved answers' }), 'deal');
    expect(await screen.findByText('No saved answer fits.')).toBeInTheDocument();
    await waitFor(() => expect(calls.to(`GET ${API}/saved`).at(-1)?.query.get('q')).toBe('deal'));
  });

  it('says when they do not load', async () => {
    mockApi({ [`GET ${API}/saved`]: { status: 500, body: { error: 'Saved answers are down.' } } });
    renderPage(<Saved title="Saved answers" />, { definition, session });
    expect(await screen.findByText('Saved answers are down.')).toBeInTheDocument();
  });
});

describe('What Intel knows', () => {
  const row = { id: 'r1', portal: 'crm', portalName: 'CRM', module: 'deals', kind: 'Deal', record: 'd1', title: 'Deal 1', at: AT, flagged: true };
  const module = (id: string) => ({ id, name: id === 'deals' ? 'Deals' : 'Leads', records: 30, own: false, lastEventAt: AT });
  const portal = (id: string, name: string, more = {}) => ({ id, name, on: true, url: '', records: 30, modules: [module('deals')], leftOut: [], lastEventAt: AT, lastSnapshotAt: null, ...more });
  const sources = { sources: [portal('crm', 'CRM', { modules: [module('deals'), module('leads')] }), portal('hr', 'HR'), portal('ai', 'AI', { on: false })], events: true, askedAt: null, manager: true };
  const show = (path = '/o/acme/records') => renderPage(<Records title="What Intel knows" />, { definition, session, path });

  it('filters by portal, kind, title and suspicious text, page by page', async () => {
    const calls = mockApi({ [`GET ${API}/records`]: { total: 30, page: 0, pageSize: 25, items: [row, { ...row, id: 'r2', title: 'Deal 2', flagged: false }] }, [`GET ${API}/sources`]: sources, [RECORD]: knownRecord() });
    const last = () => Object.fromEntries(calls.to(`GET ${API}/records`).at(-1)!.query);
    show();
    expect(await screen.findByRole('table', { name: 'Records' })).toHaveTextContent('Suspicious text');
    await userEvent.click(screen.getByRole('button', { name: /next page/i }));
    await waitFor(() => expect(last()).toEqual({ page: '1' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Portal' }));
    // A source that is off has nothing to show.
    expect(screen.queryByRole('option', { name: 'AI' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('option', { name: 'CRM' }));
    await waitFor(() => expect(last()).toEqual({ portal: 'crm' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Kind' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Leads (30)' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Words in the title' }), 'deal');
    await userEvent.click(screen.getByRole('switch', { name: 'Only suspicious text' }));
    await waitFor(() => expect(last()).toEqual({ portal: 'crm', module: 'leads', q: 'deal', flagged: 'true' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Only suspicious text' }));
    await waitFor(() => expect(last()).toEqual({ portal: 'crm', module: 'leads', q: 'deal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Deal 1' }));
    expect(await screen.findByText('Won')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await closed();
  }, 20_000);

  it('says when there is nothing and when it fails', async () => {
    const calls = mockApi({ [`GET ${API}/records`]: { status: 500, body: { error: 'Records are down.' } }, [`GET ${API}/sources`]: sources });
    const view = show();
    expect(await screen.findByText('Records are down.')).toBeInTheDocument();
    calls.set(`GET ${API}/records`, { total: 0, page: 0, pageSize: 25, items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Nothing yet/)).toBeInTheDocument();
    view.unmount();
    show('/o/acme/records?flagged=true');
    expect(await screen.findByText('No record fits.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Only suspicious text' })).toBeChecked();
  });
});
