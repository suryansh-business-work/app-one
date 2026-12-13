import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DesignDocument } from '../api.ts';
import { API, admin, member } from '../fixtures.ts';
import { Designer } from './Designer.tsx';

const DOC = `${API}/documents/pages/p1`;
const doc = (extra: Partial<DesignDocument> = {}): DesignDocument => ({
  record: record({ title: 'Home', path: '/', site: 's1', kind: 'page', status: 'draft' }, { id: 'p1' }),
  draft: { blocks: JSON.stringify([{ id: 'h', type: 'heading', text: 'Welcome', level: 1 }]), html: '<h1>Welcome</h1>', css: 'h1{color:red}', js: 'console.log(1)' },
  published: null,
  updatedAt: '2026-12-10T10:00:00.000Z',
  versions: [],
  site: { css: ':root{--c:#000;}', fontsHref: null, fontUrls: [] },
  components: [{ id: 'f1', key: 'hero', name: 'Hero', html: '<section>Hero</section>', css: '' }],
  canEditCode: true,
  ...extra,
});
const open = (who = admin) => renderPage(<Designer kind="pages" id="p1" onClose={() => {}} />, who);
const preview = () => (screen.getByTitle('Preview') as HTMLIFrameElement).getAttribute('srcdoc') ?? '';

describe('Designer', () => {
  it('opens the saved blocks in a script-free preview', async () => {
    mockApi({ [`GET ${DOC}`]: doc() });
    open();
    expect(await screen.findByText('Welcome')).toBeInTheDocument();
    expect(screen.getByTitle('Preview')).toHaveAttribute('sandbox', '');
    expect(preview()).toContain('<h1>Welcome</h1>');
    expect(preview()).toContain(':root{--c:#000;}');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('adds a component block and saves the draft from where it was opened', async () => {
    const api = mockApi({ [`GET ${DOC}`]: doc(), [`PUT ${DOC}/draft`]: { updatedAt: '2026-12-10T11:00:00.000Z' } });
    open();
    await screen.findByText('Welcome');
    await userEvent.click(screen.getByRole('combobox', { name: 'New block' }));
    await userEvent.click(screen.getByRole('option', { name: 'Component' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Component' }));
    await userEvent.click(screen.getByRole('option', { name: 'Hero' }));
    expect(preview()).toContain('<section>Hero</section>');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(1));
    const body = api.to(`PUT ${DOC}/draft`)[0]!.body as Record<string, string>;
    expect(body.html).toBe('<h1>Welcome</h1>\n<cms-fragment data-key="hero"></cms-fragment>');
    expect(body.baseUpdatedAt).toBe('2026-12-10T10:00:00.000Z');
    expect(body.js).toBe('console.log(1)');
    expect(JSON.parse(body.blocks)).toHaveLength(2);
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
  });

  it('edits, moves and removes blocks', async () => {
    const api = mockApi({ [`GET ${DOC}`]: doc(), [`PUT ${DOC}/draft`]: { updatedAt: 'x' } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await userEvent.clear(screen.getByLabelText('Text'));
    await userEvent.type(screen.getByLabelText('Text'), 'About us');
    await userEvent.click(screen.getByRole('button', { name: 'Move block 2 up' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(1));
    expect((api.to(`PUT ${DOC}/draft`)[0]!.body as { html: string }).html).toBe('<h2>About us</h2>\n<h1>Welcome</h1>');
    await userEvent.click(screen.getByRole('button', { name: 'Remove block 1' }));
    expect(preview()).not.toContain('About us');
  });

  it('keeps a member away from the script and leaves it out of the save', async () => {
    const api = mockApi({ [`GET ${DOC}`]: doc({ canEditCode: false }), [`PUT ${DOC}/draft`]: { updatedAt: 'x' } });
    open(member);
    await screen.findByText('Welcome');
    await userEvent.click(screen.getByRole('tab', { name: 'Script' }));
    expect(screen.getByText(/Only the organization's owners and admins can change a design's script/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'CSS' }));
    await userEvent.type(screen.getByLabelText('CSS of this design'), 'p{{}');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(1));
    const body = api.to(`PUT ${DOC}/draft`)[0]!.body as Record<string, string>;
    expect(body.css).toBe('h1{color:red}p{}');
    expect('js' in body).toBe(false);
  });

  it('warns when someone else saved first', async () => {
    mockApi({ [`GET ${DOC}`]: doc(), [`PUT ${DOC}/draft`]: { status: 409, body: { error: 'Someone else saved this design since you opened it. Reload to see their changes.' } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText(/Someone else saved this design/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('saves then publishes, and can unpublish', async () => {
    const live = doc({ record: record({ title: 'Home', status: 'published' }, { id: 'p1', version: 2 }), published: { html: '', css: '', js: '', version: 1, publishedAt: '2026-12-10T12:00:00Z', publishedBy: 'asha@acme.com' } });
    const api = mockApi({ [`GET ${DOC}`]: doc(), [`PUT ${DOC}/draft`]: { updatedAt: 'x' }, [`POST ${DOC}/publish`]: {}, [`POST ${DOC}/unpublish`]: {} });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add' }));
    api.set(`GET ${DOC}`, live);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await vi.waitFor(() => expect(api.to(`POST ${DOC}/publish`)).toHaveLength(1));
    expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(1);
    expect(await screen.findByText('Published v1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    await vi.waitFor(() => expect(api.to(`POST ${DOC}/unpublish`)).toHaveLength(1));
  });

  it('brings an earlier version back into the draft', async () => {
    const versions = [{ version: 2, publishedAt: '2026-12-09T10:00:00Z', publishedBy: 'asha@acme.com' }, { version: 1, publishedAt: '2026-12-08T10:00:00Z', publishedBy: 'asha@acme.com' }];
    const api = mockApi({
      [`GET ${DOC}`]: doc({ versions }),
      [`POST ${DOC}/versions/1/restore`]: { draft: { blocks: JSON.stringify([{ id: 'o', type: 'text', text: 'Old copy' }]), html: '<p>Old copy</p>', css: '', js: '' }, updatedAt: 'y' },
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Versions (2)' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByText('Version 1'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await vi.waitFor(() => expect(api.to(`POST ${DOC}/versions/1/restore`)).toHaveLength(1));
    expect(await screen.findByText('Version 1 is back in the draft. Publish to make it live.')).toBeInTheDocument();
    expect(preview()).toContain('<p>Old copy</p>');
  });

  it('shows the error when the design cannot load', async () => {
    mockApi({ [`GET ${DOC}`]: { status: 404, body: { error: 'Not found' } } });
    open();
    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });
});
