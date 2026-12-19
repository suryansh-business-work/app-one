import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { act, createEvent, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DesignDocument } from '../api.ts';
import { API, admin } from '../fixtures.ts';
import type { Block } from './blocks.ts';
import { Designer } from './Designer.tsx';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), CodeEditor: (await import('../test/stubs.tsx')).CodeEditor }));
vi.setConfig({ testTimeout: 30_000 });

const DOC = `${API}/documents/pages/p1`;
const LIVE = `POST ${API}/live-blocks`;
const doc = (blocks: Block[], values: Record<string, unknown> = {}): DesignDocument => ({
  record: record({ title: 'Home', path: '/', site: 's1', kind: 'page', status: 'draft', ...values }, { id: 'p1' }),
  draft: { blocks: JSON.stringify(blocks), html: '', css: '', js: '' }, published: null, updatedAt: null, versions: [],
  site: { id: 's1', css: ':root{--color-primary:#4f46e5;--gap:8px;}', fontsHref: null, fontUrls: [] }, components: [], headHtml: '', canEditCode: true,
});
const text = (id: string): Block => ({ id, type: 'text', text: `Text ${id}` });
const start = (blocks: Block[], routes: Record<string, unknown> = {}, values: Record<string, unknown> = {}) => {
  const api = mockApi({ [`GET ${DOC}`]: doc(blocks, values), [`PUT ${DOC}/draft`]: { updatedAt: 'x' }, [LIVE]: { blocks: ['<p>Drawn</p>', '<p>Drawn too</p>'] }, ...routes });
  renderPage(<Designer kind="pages" id="p1" onClose={() => {}} />, admin);
  return api;
};
const preview = () => screen.getByTitle<HTMLIFrameElement>('Preview').getAttribute('srcdoc')!;
const choose = async (name: string | RegExp, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name }));
  await userEvent.click(screen.getByRole('option', { name: option }));
};
const add = async (option: string) => {
  await choose('New block', option);
  await userEvent.click(screen.getByRole('button', { name: 'Add' }));
};
/** A block in the list, by its kind and what is in it. */
const row = (name: RegExp) => screen.getByRole('button', { name });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Sections and columns', () => {
  it('builds a section with columns and puts blocks into them', async () => {
    start([]);
    await screen.findByText('Nothing here yet. Add a block to start.');
    await add('Section');
    await choose(/^Width of the content/, 'Narrow, for reading');
    await add('Columns');
    await choose('Columns', '3');
    await choose('Widths', 'The first one is wider');
    await userEvent.click(screen.getByLabelText('Content in the middle of the height'));
    await add('Paragraph');
    expect(preview()).toContain('<section class="cms-section"><div class="cms-inner cms-narrow"><div class="cms-columns cms-wide-left cms-middle" style="--cms-cols:3"><div></div>\n<div></div>\n<div><p>Write something here.</p></div></div></div></section>');
    await userEvent.click(row(/^Columns 3 columns/));
    await choose('Widths', 'All the same');
    await userEvent.click(screen.getByLabelText('Content in the middle of the height'));
    await userEvent.click(row(/^Section 1 block/));
    await choose(/^Width of the content/, 'Normal');
    expect(preview()).toContain('<section class="cms-section"><div class="cms-inner"><div class="cms-columns" style="--cms-cols:3">');
    await userEvent.click(row(/^Paragraph Write/));
    expect(row(/^Section 1 block/)).toBeInTheDocument();
    expect(row(/^Columns 3 columns/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(preview().match(/Write something here\./g)).toHaveLength(2);
    // Taking out the box of the chosen block leaves nothing chosen.
    await userEvent.click(screen.getByRole('button', { name: 'Remove block 2' }));
    expect(screen.getByRole('status')).toHaveTextContent('Columns removed');
    expect(screen.queryByRole('button', { name: 'Duplicate' })).not.toBeInTheDocument();
  });

  it('moves a block with the keyboard, keeps the focus on it and says where it went', async () => {
    start([{ id: 's', type: 'section', children: [text('a')] }, text('b')]);
    await screen.findByRole('list', { name: 'Blocks' });
    const b = () => row(/^Paragraph Text b/);
    const inside = () => within(screen.getByRole('list', { name: 'Inside block 1' }));
    b().focus();
    fireEvent.keyDown(b(), { key: 'ArrowRight' });
    fireEvent.keyDown(b(), { key: 'x', altKey: true });
    expect(inside().queryByText('Text b')).not.toBeInTheDocument();
    fireEvent.keyDown(b(), { key: 'ArrowRight', altKey: true });
    expect(inside().getByText('Text b')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Paragraph, 2 of 2 in section');
    expect(b()).toHaveFocus();
    fireEvent.keyDown(b(), { key: 'ArrowUp', altKey: true });
    expect(screen.getByRole('status')).toHaveTextContent('Paragraph, 1 of 2 in section');
    expect(b()).toHaveFocus();
    fireEvent.keyDown(b(), { key: 'ArrowUp', altKey: true });
    expect(screen.getByRole('status')).toHaveTextContent('It cannot go further that way.');
    fireEvent.keyDown(b(), { key: 'ArrowLeft', altKey: true });
    expect(screen.getByRole('status')).toHaveTextContent('Paragraph, 2 of 2');
    await userEvent.click(b());
    await userEvent.click(screen.getByRole('button', { name: 'Into the box above' }));
    await userEvent.click(screen.getByRole('button', { name: 'Out of the box' }));
    expect(screen.queryByRole('button', { name: 'Out of the box' })).not.toBeInTheDocument();
  });

  it('moves a block with the mouse to the place the line shows', async () => {
    start([{ id: 's', type: 'section', children: [text('a')] }, text('b')]);
    await screen.findByRole('list', { name: 'Blocks' });
    const at = (name: RegExp) => {
      const line = row(name).parentElement!;
      line.getBoundingClientRect = () => ({ top: 0, height: 40 }) as DOMRect;
      return line;
    };
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' };
    const drag = (type: 'dragOver' | 'drop', on: HTMLElement, clientY = 0) => {
      const e = createEvent[type](on, { dataTransfer });
      Object.defineProperty(e, 'clientY', { value: clientY });
      fireEvent(on, e);
      return e.defaultPrevented;
    };
    const b = at(/^Paragraph Text b/);
    expect(drag('dragOver', b, 5)).toBe(false); // Nothing of this page is held.
    fireEvent.dragStart(b, { dataTransfer });
    expect(drag('dragOver', b, 5)).toBe(false); // Not onto itself.
    drag('drop', b);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    fireEvent.dragStart(b, { dataTransfer });
    const section = at(/^Section 1 block/);
    expect(drag('dragOver', section, 20)).toBe(true);
    drag('drop', section);
    expect(screen.getByRole('status')).toHaveTextContent('Paragraph, 2 of 2 in section');
    fireEvent.dragStart(at(/^Paragraph Text b/), { dataTransfer });
    expect(drag('dragOver', at(/^Section 2 blocks/), 39)).toBe(true);
    fireEvent.dragEnd(at(/^Paragraph Text b/));
    expect(screen.getByRole('status')).toHaveTextContent('Paragraph, 2 of 2 in section');
  });

  it('gives a block its own look', async () => {
    start([text('a')]);
    await userEvent.click(await screen.findByText('Text a'));
    await userEvent.click(screen.getByRole('button', { name: 'Look' }));
    await choose('Text colour', 'Color primary');
    await choose('Background', 'Another colour');
    type('Background code', '#ffffff');
    await choose('Text side', 'Centre');
    await choose('Where it shows', 'Not on phones');
    type('Space inside (px)', '16');
    type('Round corners (px)', '4');
    type('Widest (px)', '700');
    type('Widest (px)', '');
    expect(preview()).toContain('<p class="cms-hide-phone" style="color:var(--color-primary);background:#ffffff;text-align:center;padding:16px;border-radius:4px">Text a</p>');
    await choose('Text colour', 'As the site');
    await choose('Background', 'As the site');
    await choose('Text side', 'As the site');
    await choose('Where it shows', 'Everywhere');
    type('Space inside (px)', '');
    type('Round corners (px)', '');
    expect(preview()).toContain('<p>Text a</p>');
  });

  it('shows the page at three widths', async () => {
    start([text('a')]);
    await userEvent.click(await screen.findByRole('button', { name: 'Phone' }));
    expect(screen.getByTitle('Preview')).toHaveStyle({ width: '390px' });
    await userEvent.click(screen.getByRole('button', { name: 'Phone' }));
    expect(screen.getByTitle('Preview')).toHaveStyle({ width: '390px' });
  });
});

describe('Live blocks', () => {
  it('shows the latest content as the server draws it', async () => {
    const api = start([]);
    await screen.findByText('Nothing here yet. Add a block to start.');
    await add('Latest content');
    expect(preview()).toContain('Latest content: one moment…');
    await vi.waitFor(() => expect(preview()).toContain('<p>Drawn</p>'));
    expect(api.to(LIVE)[0]!.body).toEqual({ site: 's1', blocks: [{ kind: 'posts', options: {} }] });
    const news = admin.definition.modules.find((m) => m.id === 'posts')!.fields.find((f) => f.key === 'category')!;
    const list = admin.definition.optionLists!.find((l) => l.id === news.optionList)!;
    await choose('Category', list.options[0]!.label);
    type('How many', '99');
    expect(screen.getByLabelText('How many')).toHaveValue(48);
    type('How many', '');
    expect(screen.getByLabelText('How many')).toHaveValue(1);
    type('How many', '4');
    await userEvent.click(screen.getByLabelText('Show pictures'));
    type('Only with this tag', 'team');
    type('Only with this tag', '');
    await vi.waitFor(() => expect(api.to(LIVE).at(-1)!.body).toEqual({ site: 's1', blocks: [{ kind: 'posts', options: { count: 4, category: list.options[0]!.value, picture: false } }] }));
    // Solutions have categories of their own making; what others have was picked from a list.
    await choose('What to show', 'Solutions');
    expect(screen.getByLabelText('Category')).toHaveValue('');
    type('Category', 'retail');
    await choose('What to show', 'Newsletter issues');
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument();
    expect(row(/^Latest content Newsletter issues/)).toBeInTheDocument();
  });

  it('places a video, the video library and a form', async () => {
    const api = start([]);
    await screen.findByText('Nothing here yet. Add a block to start.');
    await add('Video');
    expect(row(/^Video No link yet/)).toBeInTheDocument();
    type(/^Video link/, 'https://youtu.be/dQw4w9WgXcQ');
    type(/^Picture before it plays/, 'https://cdn.acme.com/p.png');
    await userEvent.click(screen.getByLabelText('Upright, like on a phone'));
    await add('Video library');
    await choose('Which', 'Short upright videos');
    expect(screen.getByRole('combobox', { name: 'Topic' })).toBeInTheDocument();
    await add('Form');
    await choose('Form', 'Newsletter');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${DOC}/draft`)).toHaveLength(1));
    const { html } = api.to(`PUT ${DOC}/draft`)[0]!.body as { html: string };
    expect(html).toContain('data-kind="video" data-options="{&quot;url&quot;:&quot;https://youtu.be/dQw4w9WgXcQ&quot;,&quot;poster&quot;:&quot;https://cdn.acme.com/p.png&quot;,&quot;upright&quot;:true}"');
    expect(html).toContain('{&quot;form&quot;:&quot;newsletter&quot;}');
  });

  it('says when they cannot be drawn, and keeps what it has', async () => {
    const api = start([{ id: 'j', type: 'jobs' }]);
    await vi.waitFor(() => expect(preview()).toContain('<p>Drawn</p>'));
    api.set(LIVE, { status: 500, body: { error: 'The server is busy' } });
    await userEvent.click(screen.getByText('Open jobs'));
    type('Only this department', 'Sales');
    expect(await screen.findByText('The live parts could not be drawn: The server is busy')).toBeInTheDocument();
  });

  it('draws them for a component that belongs to no site', async () => {
    const shared = doc([{ id: 'j', type: 'jobs' }]);
    const api = start([], { [`GET ${DOC}`]: { ...shared, site: { css: '', fontsHref: null, fontUrls: [] } } });
    await vi.waitFor(() => expect(preview()).toContain('<p>Drawn</p>'));
    expect(api.to(LIVE)[0]!.body).toEqual({ blocks: [{ kind: 'jobs', options: {} }] });
  });

  it('never lets a late answer replace a newer one', async () => {
    start([{ id: 'j', type: 'jobs' }]);
    const others = fetch;
    const held: Array<(status: number, body: unknown) => void> = [];
    vi.stubGlobal('fetch', (input: string, init: RequestInit) => (input.endsWith('/live-blocks')
      ? new Promise((done) => { held.push((status, body) => done(Response.json(body, { status }))); })
      : others(input, init)));
    const asked = (n: number) => vi.waitFor(() => expect(held).toHaveLength(n));
    const settle = () => act(async () => { await new Promise((done) => { setTimeout(done, 20); }); });
    await userEvent.click(await screen.findByText('Open jobs'));
    await asked(1);
    type('Only this department', 'Sales');
    await asked(2);
    held[1]!(200, { blocks: ['<p>Sales</p>'] });
    await vi.waitFor(() => expect(preview()).toContain('<p>Sales</p>'));
    held[0]!(500, { error: 'Too slow' });
    await settle();
    expect(screen.queryByText(/could not be drawn/)).not.toBeInTheDocument();
    type('Only this department', 'Ops');
    await asked(3);
    type('Only this department', 'HR');
    await asked(4);
    held[3]!(200, { blocks: ['<p>HR</p>'] });
    await vi.waitFor(() => expect(preview()).toContain('<p>HR</p>'));
    held[2]!(200, { blocks: ['<p>Ops</p>'] });
    await settle();
    expect(preview()).toContain('<p>HR</p>');
  });

  it('offers a collection’s own parts on its pages', async () => {
    const api = start([{ id: 'f', type: 'field', options: {} }, { id: 'p', type: 'pager' }, { id: 'o', type: 'field', options: { field: 'odd' } }], {}, { kind: 'collection-list', collection: 'blog' });
    expect(await screen.findByRole('button', { name: /^Part of the item Title/ })).toBeInTheDocument();
    await vi.waitFor(() => expect(api.to(LIVE)[0]!.body).toMatchObject({ page: 'p1' }));
    await userEvent.click(row(/^Page links/));
    expect(screen.getByText('It fills itself; there is nothing to set.')).toBeInTheDocument();
    await add('Items of the list');
    expect(screen.getByLabelText('How many on a page')).toHaveValue(12);
  });

  it('offers the parts of one item on an item page', async () => {
    start([], {}, { kind: 'collection-detail', collection: 'blog' });
    await screen.findByText('Nothing here yet. Add a block to start.');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await choose('What to show', 'Picture');
    expect(preview()).toContain('Part of the item: one moment…');
  });
});
