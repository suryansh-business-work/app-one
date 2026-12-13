import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SiteDesign } from '../api.ts';
import { API, admin, M, member, page, R, site } from '../fixtures.ts';
import { Sites } from './Sites.tsx';

const home = record({ title: 'Home', path: '/', site: 's1', kind: 'page', status: 'published' }, { id: 'p1' });
const about = record({ title: 'About', path: '/about', site: 's1', kind: 'page', status: 'draft' }, { id: 'p2' });
const hero = record({ name: 'Hero', key: 'hero', kind: 'section', site: 's1', status: 'published' }, { id: 'f1' });
const post = record({ title: 'Launch', collection: 'blog', site: 's1', status: 'published', slug: 'launch' }, { id: 'e1' });
const design = (canEdit = true): SiteDesign => ({
  design: { tokens: [{ name: '--color-primary', value: '#4f46e5', group: 'color' }], fonts: [], fontUrls: [], baseCss: '' },
  code: { headHtml: '', bodyEndHtml: '', css: '', js: '' },
  fontsHref: null, css: '', canEdit,
  revisions: [{ revision: 2, section: 'design', restoredFrom: null, savedBy: 'asha@acme.com', savedAt: '2026-12-10T10:00:00Z' }, { revision: 1, section: 'design', restoredFrom: null, savedBy: 'asha@acme.com', savedAt: '2026-12-09T10:00:00Z' }],
});
const open = (path = '/o/acme', who = admin) => renderPage(<Sites title="Sites" />, { ...who, path });

describe('Sites', () => {
  it('lists the sites with their domains and collections', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([site]) });
    open();
    expect(await screen.findByText('acme.com')).toBeInTheDocument();
    expect(screen.getByText('Blog')).toBeInTheDocument();
    expect(screen.getByText('Careers')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Acme' })).toBeInTheDocument();
  });

  it('says when there are no sites', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([]) });
    open();
    expect(await screen.findByText('No sites yet. Add one to start building pages.')).toBeInTheDocument();
  });

  it('checks a new site and creates it with its collections', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([]), [`POST ${M('sites')}`]: site });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New site' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('Name the site')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Acme Store');
    expect(within(dialog).getByLabelText(/^Key/)).toHaveValue('acme-store');
    await userEvent.type(within(dialog).getByLabelText(/^Domains/), 'store.acme.com');
    await userEvent.click(within(dialog).getByLabelText('Newsroom'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('sites')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('sites')}`)[0]!.body).toEqual({ values: {
      name: 'Acme Store', key: 'acme-store', active: true, domains: ['store.acme.com'], faviconUrl: null, seoTitle: null, seoDescription: null,
      collections: ['newsroom'], newsroomPath: '/newsroom',
    } });
  });

  it('opens a site on its pages and duplicates one', async () => {
    const copy = record({ title: 'About (copy)', path: '/about-copy', status: 'draft' }, { id: 'p3' });
    const api = mockApi({
      [`GET ${M('sites')}`]: page([site]), [`GET ${M('pages')}`]: page([about, home]),
      [`POST ${API}/pages/p2/duplicate`]: { status: 201, body: { page: copy } },
      [`GET ${API}/documents/pages/p3`]: { status: 500, body: { error: 'Designer stub' } },
    });
    open('/o/acme?site=s1');
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Home')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Draft')).toBeInTheDocument();
    await userEvent.click(within(rows[2]!).getByRole('button', { name: 'Duplicate' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText(/^Address/)).toHaveValue('/about-copy');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Duplicate' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/pages/p2/duplicate`)).toHaveLength(1));
    expect(api.to(`POST ${API}/pages/p2/duplicate`)[0]!.body).toEqual({ title: 'About (copy)', path: '/about-copy' });
    expect(await screen.findByText('Designer stub')).toBeInTheDocument();
  });

  it('checks a new page’s address', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${M('pages')}`]: page([]), [`POST ${M('pages')}`]: about, [`GET ${API}/documents/pages/p2`]: { status: 500, body: { error: 'Designer stub' } } });
    open('/o/acme?site=s1');
    await userEvent.click(await screen.findByRole('button', { name: 'New page' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Title/), 'About');
    await userEvent.type(within(dialog).getByLabelText(/^Address/), 'about/');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create page' }));
    expect(within(dialog).getByText(/A path looks like \/about/)).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText(/^Address/));
    await userEvent.type(within(dialog).getByLabelText(/^Address/), '/About');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create page' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('pages')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('pages')}`)[0]!.body).toEqual({ values: { title: 'About', path: '/about', site: 's1', kind: 'page', status: 'draft', showHeader: true, showFooter: true } });
  });

  it('creates a component with a key', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${M('fragments')}`]: page([hero]), [`POST ${M('fragments')}`]: hero, [`GET ${API}/documents/fragments/f1`]: { status: 500, body: { error: 'Designer stub' } } });
    open('/o/acme?site=s1&tab=components');
    expect(await screen.findByText('Hero')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New component' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Site footer');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create component' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('fragments')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('fragments')}`)[0]!.body).toEqual({ values: { name: 'Site footer', key: 'site-footer', kind: 'section', site: 's1', status: 'draft' } });
  });

  it('counts each collection’s entries', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${M('entries')}`]: page([post]) });
    open('/o/acme?site=s1&tab=collections');
    expect(await screen.findByText('1 entry, 1 published')).toBeInTheDocument();
    expect(screen.getByText('At /blog')).toBeInTheDocument();
    expect(screen.getByText('0 entries, 0 published')).toBeInTheDocument();
  });

  it('saves the design system after checking it', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${API}/sites/s1/design`]: design(), [`PUT ${API}/sites/s1/design`]: { design: design().design, revision: 3 } });
    open('/o/acme?site=s1&tab=design');
    expect(await screen.findByDisplayValue('--color-primary')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add token' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save design system' }));
    expect(screen.getByText('A token is a CSS variable like --color-primary')).toBeInTheDocument();
    expect(api.to(`PUT ${API}/sites/s1/design`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Remove token 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save design system' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/sites/s1/design`)).toHaveLength(1));
    expect(api.to(`PUT ${API}/sites/s1/design`)[0]!.body).toEqual(design().design);
  });

  it('restores an earlier revision', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${API}/sites/s1/design`]: design(), [`POST ${API}/sites/s1/revisions/1/restore`]: {} });
    open('/o/acme?site=s1&tab=design');
    expect(await screen.findByText('Revision 2 (current)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/sites/s1/revisions/1/restore`)).toHaveLength(1));
  });

  it('shows a member the design system without saving', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${API}/sites/s1/design`]: design(false) });
    open('/o/acme?site=s1&tab=code', member);
    expect(await screen.findByText(/Only the organization's owners and admins can change the site's code/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save code' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Script')).toBeDisabled();
  });

  it('saves the site code', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${API}/sites/s1/design`]: design(), [`PUT ${API}/sites/s1/code`]: { code: {}, revision: 3 } });
    open('/o/acme?site=s1&tab=code');
    await userEvent.type(await screen.findByLabelText('In the head'), '<meta name="x">');
    await userEvent.click(screen.getByRole('button', { name: 'Save code' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/sites/s1/code`)).toHaveLength(1));
    expect(api.to(`PUT ${API}/sites/s1/code`)[0]!.body).toEqual({ headHtml: '<meta name="x">', bodyEndHtml: '', css: '', js: '' });
    expect(await screen.findByText('Saved. Pages pick it up straight away.')).toBeInTheDocument();
  });

  it('shows the error when the sites cannot load', async () => {
    mockApi({ [`GET ${M('sites')}`]: { status: 500, body: { error: 'Sites are unavailable' } } });
    open();
    expect(await screen.findByText('Sites are unavailable')).toBeInTheDocument();
  });

  it('edits a site’s settings', async () => {
    const api = mockApi({ [`GET ${M('sites')}`]: page([site]), [`PUT ${R('sites', 's1')}`]: site });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText(/^Key/)).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`PUT ${R('sites', 's1')}`)).toHaveLength(1));
    expect((api.to(`PUT ${R('sites', 's1')}`)[0]!.body as { values: Record<string, unknown> }).values).toMatchObject({ collections: ['blog', 'careers'], blogPath: '/blog', careersPath: '/careers' });
  });
});
