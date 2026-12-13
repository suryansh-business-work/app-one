import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, admin, M, page, site } from '../fixtures.ts';
import { ErrorPages } from './ErrorPages.tsx';

const notFound = record({ title: 'Lost?', path: '/404', site: 's1', kind: 'page', status: 'published' }, { id: 'p404' });
const open = (path = '/o/acme') => renderPage(<ErrorPages title="Error pages" />, { ...admin, path });

describe('Error pages', () => {
  it('asks for a site first', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([]) });
    open();
    expect(await screen.findByText('Add a site first: error pages belong to a site.')).toBeInTheDocument();
  });

  it('shows which error pages exist and which are live', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${M('pages')}`]: page([notFound]) });
    open();
    expect(await screen.findByText('Lost?')).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create 500 page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create 503 page' })).toBeInTheDocument();
    expect(screen.queryByText(/Until a 404 page is published/)).not.toBeInTheDocument();
  });

  it('creates an error page for the site and opens its design', async () => {
    const made = record({ title: 'Back soon', path: '/503', site: 's1', kind: 'page', status: 'draft' }, { id: 'p503' });
    const api = mockApi({
      [`GET ${M('sites')}`]: page([site]), [`GET ${M('pages')}`]: page([]), [`POST ${M('pages')}`]: made,
      [`GET ${API}/documents/pages/p503`]: { status: 500, body: { error: 'Designer stub' } },
    });
    open();
    expect(await screen.findByText(/Until a 404 page is published/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create 503 page' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('pages')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('pages')}`)[0]!.body).toEqual({ values: { title: 'Back soon', site: 's1', path: '/503', kind: 'page', status: 'draft', noindex: true, showHeader: true, showFooter: true, inNavigation: false } });
    expect(await screen.findByText('Designer stub')).toBeInTheDocument();
  });

  it('shows a failed create', async () => {
    mockApi({ [`GET ${M('sites')}`]: page([site]), [`GET ${M('pages')}`]: page([]), [`POST ${M('pages')}`]: { status: 409, body: { error: 'A page already has this address' } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Create 404 page' }));
    expect(await screen.findByText('A page already has this address')).toBeInTheDocument();
  });
});
