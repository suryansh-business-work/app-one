import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, admin, M, page, R, site } from '../fixtures.ts';
import { Navigation, ordered } from './Navigation.tsx';

vi.setConfig({ testTimeout: 30_000 });

const about = record({ label: 'About', url: '/about', area: 'header', sortOrder: 1, active: true, site: 's1' }, { id: 'n1', createdAt: '2026-12-01T00:00:00Z' });
const blog = record({ label: 'Blog', url: '/blog', area: 'header', sortOrder: 0, active: true, site: 's1' }, { id: 'n2', createdAt: '2026-12-02T00:00:00Z' });
const loose = record({ label: 'Careers', url: 'https://jobs.acme.com', area: 'header', newTab: true, active: false }, { id: 'n3', createdAt: '2026-11-01T00:00:00Z' });
const routes = { [`GET ${M('sites')}`]: page([site]), [`GET ${M('nav-items')}`]: page([about, blog, loose]) };
const open = (path = '/o/acme') => renderPage(<Navigation title="Navigation" />, { ...admin, path });

describe('Navigation', () => {
  it('orders links by number, then by when they were added', () => {
    expect(ordered([about, loose, blog]).map((r) => r.id)).toEqual(['n2', 'n1', 'n3']);
  });

  it('lists the header links in order', async () => {
    mockApi(routes);
    open();
    expect(await screen.findByText('Blog')).toBeInTheDocument();
    const labels = screen.getAllByRole('button', { name: /^Move .* up$/ }).map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Move Blog up', 'Move About up', 'Move Careers up']);
    expect(screen.getByText('Hidden')).toBeInTheDocument();
    expect(screen.getByText('New tab')).toBeInTheDocument();
  });

  it('moves a link and sends the new order', async () => {
    const api = mockApi({ ...routes, [`POST ${API}/navigation/reorder`]: { changed: 2 } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Move About up' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/navigation/reorder`)).toHaveLength(1));
    expect(api.to(`POST ${API}/navigation/reorder`)[0]!.body).toEqual({ ids: ['n1', 'n2', 'n3'] });
  });

  it('reads the footer of one site', async () => {
    const api = mockApi({ ...routes, [`GET ${M('nav-items')}`]: page([]) });
    open('/o/acme?site=s1');
    await userEvent.click(await screen.findByRole('tab', { name: 'Footer' }));
    expect(await screen.findByText('No footer links yet.')).toBeInTheDocument();
    const last = api.to(`GET ${M('nav-items')}`).at(-1)!.query;
    expect([last.get('f.area'), last.get('f.site')]).toEqual(['footer', 's1']);
  });

  it('checks a new link and adds it to the chosen site', async () => {
    const api = mockApi({ ...routes, [`GET ${M('nav-items')}`]: page([]), [`POST ${M('nav-items')}`]: about });
    open('/o/acme?site=s1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add link' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Link/), 'javascript:alert(1)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Give the link a label')).toBeInTheDocument();
    expect(within(dialog).getByText('Use a site path like /about, an http(s) link, mailto: or tel:')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Label/), 'Contact');
    await userEvent.clear(within(dialog).getByLabelText(/^Link/));
    await userEvent.type(within(dialog).getByLabelText(/^Link/), '/contact');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('nav-items')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('nav-items')}`)[0]!.body).toEqual({ values: { label: 'Contact', url: '/contact', area: 'header', group: null, sortOrder: null, newTab: false, active: true, site: 's1' } });
  });

  it('still adds a link when the sites and pages cannot load', async () => {
    mockApi({ [`GET ${M('nav-items')}`]: page([]), [`GET ${M('sites')}`]: { status: 500, body: { error: 'Broken' } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add link' }));
    expect(within(screen.getByRole('dialog')).queryByRole('combobox', { name: 'Page' })).not.toBeInTheDocument();
  });

  it('names a link picked from the list, and leaves it unnamed for another address', async () => {
    mockApi({ ...routes, [`GET ${M('nav-items')}`]: page([record({ label: '', url: '/blog', area: 'header' }, { id: 'n9' })]) });
    open('/o/acme?site=s1');
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('combobox', { name: 'Page' }));
    await userEvent.click(screen.getByRole('option', { name: 'Another address' }));
    expect(within(dialog).getByLabelText(/^Label/)).toHaveValue('');
  });

  it('shows the error when the links cannot load', async () => {
    mockApi({ ...routes, [`GET ${M('nav-items')}`]: { status: 500, body: { error: 'Links are unavailable' } } });
    open();
    expect(await screen.findByText('Links are unavailable')).toBeInTheDocument();
  });

  it('puts links without a number last, whichever side they are on', () => {
    const late = record({ label: 'Late', url: '/late' }, { id: 'n4', createdAt: '2026-12-05T00:00:00Z' });
    expect(ordered([loose, late, about]).map((r) => r.id)).toEqual(['n1', 'n3', 'n4']);
    expect(ordered([about, late, loose]).map((r) => r.id)).toEqual(['n1', 'n3', 'n4']);
  });

  it('shows a link’s group, edits it and saves the change', async () => {
    const grouped = record({ label: 'Press', url: '/press', area: 'footer', group: 'Company', sortOrder: 2, active: true }, { id: 'n5', version: 4 });
    const api = mockApi({ ...routes, [`GET ${M('nav-items')}`]: page([grouped]), [`PUT ${R('nav-items', 'n5')}`]: grouped });
    open();
    expect(await screen.findByText('· Company')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Press' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Edit link')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Order')).toHaveValue(2);
    await userEvent.click(within(dialog).getByLabelText('Open in a new tab'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`PUT ${R('nav-items', 'n5')}`)).toHaveLength(1));
    expect(api.to(`PUT ${R('nav-items', 'n5')}`)[0]!.body).toEqual({
      values: { label: 'Press', url: '/press', area: 'footer', group: 'Company', sortOrder: 2, newTab: true, active: true }, version: 4,
    });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('adds a link for every site and can cancel', async () => {
    const api = mockApi({ ...routes, [`GET ${M('nav-items')}`]: page([]), [`POST ${M('nav-items')}`]: about });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add link' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Add link' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Label/), 'Home');
    await userEvent.type(within(dialog).getByLabelText(/^Link/), '/');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('nav-items')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('nav-items')}`)[0]!.body).toEqual({ values: { label: 'Home', url: '/', area: 'header', group: null, sortOrder: null, newTab: false, active: true } });
  });

  it('fills a link from one of the site’s pages or collections', async () => {
    const lab = record({ name: 'Lab', key: 'lab', collections: ['newsroom'] }, { id: 's2' });
    const pages = [record({ title: 'Pricing', path: '/pricing', site: 's1' }, { id: 'p1' })];
    const api = mockApi({ ...routes, [`GET ${M('sites')}`]: page([site, lab]), [`GET ${M('pages')}`]: page(pages) });
    open('/o/acme?site=s1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add link' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('combobox', { name: 'Page' }));
    await vi.waitFor(() => expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Another address', 'Blog (/blog)', 'Careers (/careers)', 'Pricing (/pricing)']));
    await userEvent.click(screen.getByRole('option', { name: 'Pricing (/pricing)' }));
    expect(within(dialog).getByLabelText(/^Label/)).toHaveValue('Pricing');
    expect(within(dialog).getByLabelText(/^Link/)).toHaveValue('/pricing');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Page' }));
    await userEvent.click(screen.getByRole('option', { name: 'Another address' }));
    expect(within(dialog).getByLabelText(/^Link/)).toHaveValue('');
    expect(within(dialog).getByLabelText(/^Label/)).toHaveValue('Pricing');
    expect(api.to(`GET ${M('pages')}`).at(-1)!.query.get('f.site')).toBe('s1');
  });

  it('chooses a site and goes back to every site', async () => {
    const api = mockApi(routes);
    open();
    await screen.findByText('Blog');
    await userEvent.click(screen.getByRole('combobox', { name: 'Site' }));
    await userEvent.click(screen.getByRole('option', { name: 'Acme' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('nav-items')}`).at(-1)!.query.get('f.site')).toBe('s1'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Site' }));
    await userEvent.click(screen.getByRole('option', { name: 'Every site' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('nav-items')}`).at(-1)!.query.get('f.site')).toBeNull());
  });

  it('removes a link, and shows why a remove or a move failed', async () => {
    const api = mockApi({
      ...routes,
      [`DELETE ${R('nav-items', 'n2')}`]: { status: 204 },
      [`DELETE ${R('nav-items', 'n1')}`]: { status: 409, body: { error: 'Someone else changed this link' } },
      [`POST ${API}/navigation/reorder`]: { status: 500, body: { error: 'Could not reorder' } },
    });
    open();
    await screen.findByText('Blog');
    const remove = async (label: string, answer: string) => {
      await userEvent.click(screen.getByRole('button', { name: `Remove ${label}` }));
      await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: answer }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await remove('Blog', 'Cancel');
    expect(api.to(`DELETE ${R('nav-items', 'n2')}`)).toHaveLength(0);
    await remove('Blog', 'Remove');
    await vi.waitFor(() => expect(api.to(`DELETE ${R('nav-items', 'n2')}`)).toHaveLength(1));
    expect(api.to(`DELETE ${R('nav-items', 'n2')}`)[0]!.query.get('version')).toBe('1');
    await remove('About', 'Remove');
    expect(await screen.findByText('Someone else changed this link')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Move Blog down' }));
    expect(await screen.findByText('Could not reorder')).toBeInTheDocument();
  });
});
