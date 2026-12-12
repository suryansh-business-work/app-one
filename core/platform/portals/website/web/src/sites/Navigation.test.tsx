import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, admin, M, page, site } from '../fixtures.ts';
import { Navigation, ordered } from './Navigation.tsx';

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

  it('shows the error when the links cannot load', async () => {
    mockApi({ ...routes, [`GET ${M('nav-items')}`]: { status: 500, body: { error: 'Links are unavailable' } } });
    open();
    expect(await screen.findByText('Links are unavailable')).toBeInTheDocument();
  });
});
