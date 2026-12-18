import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DesignDocument } from '../api.ts';
import { API, admin, member } from '../fixtures.ts';
import { Designer } from './Designer.tsx';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), CodeEditor: (await import('../test/stubs.tsx')).CodeEditor }));
vi.setConfig({ testTimeout: 30_000 });

const DOC = `${API}/documents/pages/p1`;
const doc = (extra: Partial<DesignDocument> = {}): DesignDocument => ({
  record: record({ title: 'Home', path: '/', site: 's1', kind: 'page', status: 'draft' }, { id: 'p1' }),
  draft: { blocks: JSON.stringify([{ id: 'h', type: 'heading', text: 'Welcome', level: 1 }]), html: '<h1>Welcome</h1>', css: 'h1{color:red}', js: 'console.log(1)' },
  published: null,
  updatedAt: '2026-12-10T10:00:00.000Z',
  versions: [],
  site: { css: ':root{--c:#000;}', fontsHref: null, fontUrls: [] },
  components: [{ id: 'f1', key: 'hero', name: 'Hero', html: '<section>Hero</section>', css: '' }],
  headHtml: '',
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
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(api.to(`POST ${DOC}/unpublish`)).toHaveLength(0);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Unpublish' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Take it off' }));
    await vi.waitFor(() => expect(api.to(`POST ${DOC}/unpublish`)).toHaveLength(1));
  });

  it('brings an earlier version back into the draft', async () => {
    const versions = [{ version: 2, publishedAt: '2026-12-09T10:00:00Z', publishedBy: 'asha@acme.com' }, { version: 1, publishedAt: '2026-12-08T10:00:00Z', publishedBy: 'asha@acme.com' }];
    const api = mockApi({
      [`GET ${DOC}`]: doc({ versions }),
      [`GET ${DOC}/versions/2`]: { ...versions[0], html: '<p>Newest</p>', css: '' },
      [`GET ${DOC}/versions/1`]: { ...versions[1], html: '<p>Old copy</p>', css: 'p{color:red}' },
      [`POST ${DOC}/versions/1/restore`]: { draft: { blocks: JSON.stringify([{ id: 'o', type: 'text', text: 'Old copy' }]), html: '<p>Old copy</p>', css: '', js: '' }, updatedAt: 'y' },
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Versions (2)' }));
    const dialog = screen.getByRole('dialog');
    await vi.waitFor(() => expect(within(dialog).getByTitle('Version 2').getAttribute('srcdoc')).toContain('<p>Newest</p>'));
    await userEvent.click(within(dialog).getByText('Version 1'));
    await vi.waitFor(() => expect(within(dialog).getByTitle('Version 1').getAttribute('srcdoc')).toContain('<p>Old copy</p>'));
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

  const every = [
    { id: 'i1', type: 'image', alt: 'Team photo' }, { id: 'i2', type: 'image', src: '/team.jpg' }, { id: 'i3', type: 'image' },
    { id: 'u1', type: 'button', text: 'Contact us' }, { id: 'u2', type: 'button' },
    { id: 'm1', type: 'html', html: '<marquee>Hi</marquee>' }, { id: 'm2', type: 'html' },
    { id: 'c1', type: 'component', key: 'hero' }, { id: 'c2', type: 'component' },
    { id: 's1', type: 'spacer', size: 64 }, { id: 's2', type: 'spacer' },
    { id: 'd1', type: 'divider' }, { id: 't1', type: 'text' }, { id: 'h1', type: 'heading', text: 'First line\nsecond' },
  ];
  const summaries = () => within(screen.getByRole('list', { name: 'Blocks' })).getAllByRole('button').filter((b) => !b.getAttribute('aria-label')).map((b) => b.textContent);

  it('sums up every kind of block in the list', async () => {
    mockApi({ [`GET ${DOC}`]: doc({ draft: { blocks: JSON.stringify(every), html: '', css: '', js: '' } }) });
    open();
    await screen.findByRole('list', { name: 'Blocks' });
    expect(summaries()).toEqual([
      'ImageTeam photo', 'Image/team.jpg', 'ImageNo image yet', 'ButtonContact us', 'Button', 'HTML<marquee>Hi</marquee>', 'HTML',
      'Componenthero', 'ComponentChoose a component', 'Spacer64px', 'Spacer32px', 'Divider', 'Paragraph', 'HeadingFirst line',
    ]);
  });

  it('edits the fields of each kind of block', async () => {
    const blocks = [
      { id: 'h', type: 'heading', text: 'Hi' }, { id: 't', type: 'text', text: 'Body' }, { id: 'l', type: 'list', text: 'a' },
      { id: 'q', type: 'quote', text: 'Q' }, { id: 'i', type: 'image' }, { id: 'b', type: 'button', text: 'Go', href: '/' },
      { id: 's', type: 'spacer' }, { id: 'm', type: 'html' }, { id: 'c', type: 'component' },
    ];
    const api = mockApi({ [`GET ${DOC}`]: doc({ draft: { blocks: JSON.stringify(blocks), html: '', css: '', js: '' } }), [`PUT ${DOC}/draft`]: { updatedAt: 'x' } });
    open();
    await screen.findByRole('list', { name: 'Blocks' });
    const pick = async (label: string, n: number) => {
      await userEvent.click(within(screen.getByRole('list', { name: 'Blocks' })).getAllByText(label)[n]!);
    };
    const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

    await pick('Heading', 0);
    expect(screen.getByRole('combobox', { name: 'Level' })).toHaveTextContent('Section (H2)');
    await userEvent.click(screen.getByRole('combobox', { name: 'Level' }));
    await userEvent.click(screen.getByRole('option', { name: 'Sub-section (H3)' }));
    type('CSS class', 'lead');
    await pick('Paragraph', 0);
    type('Text', 'New body');
    await pick('List', 0);
    type(/^Items/, 'a\nb');
    await pick('Quote', 0);
    type('Quote', 'Be kind');
    type('Who said it', 'Asha');
    await pick('Image', 0);
    expect(screen.getByLabelText(/^Image address/)).toHaveValue('');
    type(/^Image address/, '/team.jpg');
    type('Description for screen readers', 'Team');
    await pick('Button', 0);
    type('Label', 'Write to us');
    type(/^Link/, 'mailto:hi@acme.com');
    await pick('Spacer', 0);
    expect(screen.getByLabelText('Height (px)')).toHaveValue(32);
    type('Height (px)', '');
    expect(screen.getByLabelText('Height (px)')).toHaveValue(0);
    type('Height (px)', '48');
    await pick('HTML', 0);
    expect(screen.queryByLabelText('CSS class')).not.toBeInTheDocument();
    expect(screen.getByLabelText('HTML')).toHaveValue('');
    type('HTML', '<b>raw</b>');
    await pick('Component', 0);
    expect(screen.getByRole('combobox', { name: 'Component' })).not.toHaveTextContent('Hero');

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(1));
    expect((api.to(`PUT ${DOC}/draft`)[0]!.body as { html: string }).html).toBe([
      '<h3 class="lead">Hi</h3>', '<p>New body</p>', '<ul><li>a</li><li>b</li></ul>', '<blockquote><p>Be kind</p><cite>Asha</cite></blockquote>',
      '<img src="/team.jpg" alt="Team" loading="lazy">', '<a class="button" href="mailto:hi@acme.com">Write to us</a>',
      '<div style="height:48px" aria-hidden="true"></div>', '<b>raw</b>',
    ].join('\n'));
  });

  it('moves a block down, removes one that is not selected, and empties the list', async () => {
    const blocks = [{ id: 'a', type: 'text', text: 'One' }, { id: 'b', type: 'text', text: 'Two' }];
    mockApi({ [`GET ${DOC}`]: doc({ draft: { blocks: JSON.stringify(blocks), html: '', css: '', js: '' } }) });
    open();
    await screen.findByText('One');
    await userEvent.click(screen.getByRole('button', { name: 'Move block 1 down' }));
    expect(preview()).toContain('<p>Two</p>\n<p>One</p>');
    await userEvent.click(screen.getByText('One'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove block 1' }));
    expect(screen.getByLabelText('Text')).toHaveValue('One');
    await userEvent.click(screen.getByRole('button', { name: 'Remove block 1' }));
    expect(screen.getByText('Nothing here yet. Add a block to start.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Text')).not.toBeInTheDocument();
  });

  it('asks for a published component before one can be placed', async () => {
    mockApi({ [`GET ${DOC}`]: doc({ components: [] }) });
    open();
    await screen.findByText('Welcome');
    await userEvent.click(screen.getByRole('combobox', { name: 'New block' }));
    await userEvent.click(screen.getByRole('option', { name: 'Component' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Publish a section component of this site to place it here.')).toBeInTheDocument();
  });

  it('edits the script of a component and shows a failed save', async () => {
    const fragment = record({ name: 'Footer', status: 'archived' }, { id: 'f1' });
    const api = mockApi({
      [`GET ${API}/documents/fragments/f1`]: doc({ record: fragment, updatedAt: null, draft: { blocks: '', html: '', css: '', js: '' } }),
      [`PUT ${API}/documents/fragments/f1/draft`]: { status: 500, body: { error: 'The design could not be saved' } },
    });
    renderPage(<Designer kind="fragments" id="f1" onClose={() => {}} />, admin);
    expect(await screen.findByRole('heading', { name: 'Footer' })).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('Nothing here yet. Add a block to start.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Script' }));
    fireEvent.change(screen.getByLabelText('Script'), { target: { value: 'track()' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/documents/fragments/f1/draft`)).toHaveLength(1));
    expect(api.to(`PUT ${API}/documents/fragments/f1/draft`)[0]!.body).toMatchObject({ js: 'track()', baseUpdatedAt: null });
    expect(await screen.findByText('The design could not be saved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
  });

  it('tells a member when a design has no script', async () => {
    mockApi({ [`GET ${DOC}`]: doc({ canEditCode: false, draft: { blocks: '', html: '', css: '', js: '' } }) });
    open(member);
    await userEvent.click(await screen.findByRole('tab', { name: 'Script' }));
    expect(screen.getByText("Only the organization's owners and admins can change a design's script.")).toBeInTheDocument();
  });

  it('publishes without saving when nothing changed, and marks a page live without a published copy', async () => {
    const api = mockApi({ [`GET ${DOC}`]: doc({ record: record({ title: 'Home', status: 'published' }, { id: 'p1' }) }), [`POST ${DOC}/publish`]: {} });
    open();
    expect(await screen.findByText('Published')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await vi.waitFor(() => expect(api.to(`POST ${DOC}/publish`)).toHaveLength(1));
    expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(0);
  });

  it('lists no versions until something is published, and closes the list', async () => {
    mockApi({ [`GET ${DOC}`]: doc() });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Versions (0)' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Nothing has been published yet.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Restore' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('puts an earlier version straight back on the site', async () => {
    const versions = [{ version: 1, publishedAt: '2026-12-08T10:00:00Z', publishedBy: 'asha@acme.com' }];
    const api = mockApi({
      [`GET ${DOC}`]: doc({ versions }), [`GET ${DOC}/versions/1`]: { ...versions[0], html: '', css: '' },
      [`POST ${DOC}/versions/1/restore`]: { draft: { blocks: '', html: '<p>Old</p>', css: '', js: '' }, updatedAt: 'y', published: {} },
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Versions (1)' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(await within(dialog).findByLabelText('Put it live straight away'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Restore' }));
    await vi.waitFor(() => expect(api.to(`POST ${DOC}/versions/1/restore`)).toHaveLength(1));
    expect(api.to(`POST ${DOC}/versions/1/restore`)[0]!.query.get('publish')).toBe('true');
    expect(await screen.findByText('Version 1 is live again.')).toBeInTheDocument();
  });

  it('asks before leaving with unsaved changes', async () => {
    const onClose = vi.fn();
    mockApi({ [`GET ${DOC}`]: doc() });
    renderPage(<Designer kind="pages" id="p1" onClose={onClose} />, admin);
    await userEvent.click(await screen.findByRole('button', { name: 'Add' }));
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Leave' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('takes a picture from the library with its description', async () => {
    const photo = record({ name: 'Our team', folder: 'people', file: { id: 'f1', name: 'team.png', mime: 'image/png', size: 10 } }, { id: 'i9' });
    mockApi({ [`GET ${DOC}`]: doc({ draft: { blocks: JSON.stringify([{ id: 'i', type: 'image' }]), html: '', css: '', js: '' } }), [`GET ${API}/m/images`]: { items: [photo], total: 1, page: 1, pageSize: 100 } });
    open();
    await userEvent.click(await screen.findByText('No image yet'));
    await userEvent.click(screen.getByRole('button', { name: 'Choose image address' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Use' }));
    expect(screen.getByLabelText('Image address')).toHaveValue(`${window.location.origin}/media/acme/i9`);
    expect(screen.getByLabelText('Description for screen readers')).toHaveValue('Our team');
    expect(preview()).toContain('/media/acme/i9');
    fireEvent.change(screen.getByLabelText('Image address'), { target: { value: '/team.jpg' } });
    expect(preview()).toContain('src="/team.jpg" alt="Our team"');
  });

  it('opens the preview links of the design', async () => {
    mockApi({ [`GET ${DOC}`]: doc(), [`GET ${DOC}/previews`]: { items: [] } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Share a preview' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('None yet.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('marks the live version', async () => {
    const versions = [{ version: 3, publishedAt: '2026-12-09T10:00:00Z', publishedBy: 'asha@acme.com' }];
    mockApi({ [`GET ${DOC}`]: doc({ versions, published: { html: '', css: '', js: '', version: 3, publishedAt: '2026-12-09T10:00:00Z', publishedBy: 'asha@acme.com' } }) });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Versions (1)' }));
    expect(await within(screen.getByRole('dialog')).findByText('Version 3 (live)')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getByText('9 Dec 2026 by asha@acme.com')).toBeInTheDocument();
  });
});
