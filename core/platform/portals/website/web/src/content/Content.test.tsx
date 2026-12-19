import { checkForm, mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { admin, definition, M, page, R, site } from '../fixtures.ts';
import { Blog, Entries, Newsroom, Products, Solutions } from './Content.tsx';
import { bodyHtml, BODY_MAX, formOf, itemSchema, toLocal } from './form.ts';

// The editor needs a layout jsdom does not have: a plain text box here.
vi.mock('@dashapp/platform-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@dashapp/platform-ui')>()),
  RichTextEditor: ({ label, value, onChange, helperText }: { label: string; value: string; onChange: (v: string) => void; helperText?: string }) => (
    <label>{label}<textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />{helperText}</label>
  ),
}));
vi.setConfig({ testTimeout: 30_000 });

const launch = record({ title: 'Launch', slug: 'launch', status: 'draft', category: 'news', excerpt: 'We are live.', body: 'Hello\n\nWorld', tags: ['news'], imageUrl: 'https://cdn.acme.com/a.png' }, { id: 'b1', version: 4 });
const posts = definition.modules.find((m) => m.id === 'posts')!;
const entries = definition.modules.find((m) => m.id === 'entries')!;
const POSTS = M('posts');
const B1 = R('posts', 'b1');
const open = (path = '/o/acme', Page = Blog) => renderPage(<Page title="Blog" />, { ...admin, path });
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = async (box: HTMLElement, option: string) => {
  await userEvent.click(box);
  await userEvent.click(screen.getByRole('option', { name: option }));
};
const answer = async (label: string) => {
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: label }));
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
};

describe('content values', () => {
  it('shows old plain text as paragraphs and keeps formatting', () => {
    expect(bodyHtml('One & two\nline\n\n\nThree <3')).toBe('<p>One &amp; two<br>line</p><p>Three &lt;3</p>');
    expect(bodyHtml('<p>Kept</p>')).toBe('<p>Kept</p>');
    expect(bodyHtml('')).toBe('');
  });

  it('turns times into this person’s time and back', () => {
    const iso = '2026-12-24T09:30:00.000Z';
    const form = formOf(posts, record({ title: 'A', status: 'draft', publishAt: iso }));
    expect(form.publishAt).toBe(toLocal(iso));
    expect(checkForm(itemSchema(posts), form).value).toMatchObject({ publishAt: iso });
    expect(toLocal('')).toBe('');
  });

  it('starts a new item with its defaults, and names what is missing', () => {
    const form = formOf(entries, null);
    expect(form).toMatchObject({ title: '', status: 'draft', tags: [], noindex: false });
    const { errors } = checkForm(itemSchema(entries, ['site']), { ...form, sortOrder: 'x', body: 'x'.repeat(BODY_MAX + 1) });
    expect(errors).toEqual({
      title: 'Title is required', site: 'Site is required', collection: 'Collection is required', sortOrder: 'Enter a number',
      body: `This is ${BODY_MAX + 1} characters with its formatting; at most ${BODY_MAX} can be kept`,
    });
    expect(checkForm(itemSchema(posts), { ...formOf(posts, launch), category: '', sortOrder: '3' }).value).toMatchObject({ sortOrder: 3, author: null, slug: 'launch' });
  });
});

describe('Content sections', () => {
  it('writes a new post: address from the title, checks, then opens it', async () => {
    const api = mockApi({ [`GET ${POSTS}`]: page([]), [`POST ${POSTS}`]: launch, [`GET ${B1}`]: launch });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New post' }));
    expect(screen.getByRole('heading', { name: 'New post' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Title is required')).toBeInTheDocument();
    type(/^Title/, 'Launch');
    expect(screen.getByLabelText('Web address')).toHaveValue('launch');
    type('Web address', 'our-launch');
    type(/^Title/, 'Launch day');
    expect(screen.getByLabelText('Web address')).toHaveValue('our-launch');
    expect(screen.queryByLabelText(/^Go live at/)).not.toBeInTheDocument();
    await choose(screen.getByRole('combobox', { name: /^Status/ }), 'Scheduled');
    type(/^Go live at/, '2027-01-05T10:00');
    type('Text', '<p>Hello</p>');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`POST ${POSTS}`)).toHaveLength(1));
    expect(api.to(`POST ${POSTS}`)[0]!.body).toMatchObject({ values: { title: 'Launch day', slug: 'our-launch', status: 'scheduled', publishAt: new Date('2027-01-05T10:00').toISOString(), body: '<p>Hello</p>', tags: null, excerpt: null } });
    await vi.waitFor(() => expect(screen.getByLabelText('Text')).toHaveValue('<p>Hello</p><p>World</p>'));
    expect(screen.getByRole('heading', { name: 'Launch' })).toBeInTheDocument();
  });

  it('edits, previews and publishes a post, then goes back', async () => {
    const live = { ...launch, version: 5, values: { ...launch.values, status: 'published' } };
    const api = mockApi({ [`GET ${POSTS}`]: page([launch]), [`GET ${B1}`]: launch, [`PUT ${B1}`]: live });
    open();
    await userEvent.click(await screen.findByText('Launch'));
    expect(await screen.findByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('World')).toBeInTheDocument();
    expect(within(dialog).getByText('We are live.')).toBeInTheDocument();
    expect(dialog.querySelector('img')).toHaveAttribute('src', 'https://cdn.acme.com/a.png');
    await answer('Close');
    await userEvent.click(screen.getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByText('Launch is live')).toBeInTheDocument();
    expect(api.to(`PUT ${B1}`)[0]!.body).toMatchObject({ values: { status: 'published' }, version: 4 });
    expect(screen.queryByRole('button', { name: 'Publish now' })).not.toBeInTheDocument();
    type('Text', '<p>More</p>');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`PUT ${B1}`)[1]?.body).toMatchObject({ version: 5 }));
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    expect(await screen.findByRole('button', { name: 'New post' })).toBeInTheDocument();
  });

  it('asks before leaving unsaved work', async () => {
    mockApi({ [`GET ${POSTS}`]: page([]) });
    open('/o/acme?item=new');
    await userEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    expect(within(await screen.findByRole('dialog')).getByText('Untitled')).toBeInTheDocument();
    await answer('Close');
    type(/^Title/, 'Half');
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    await answer('Cancel');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    await answer('Leave');
    expect(await screen.findByRole('button', { name: 'New post' })).toBeInTheDocument();
  });

  it('shows the server’s field errors, and offers the latest when someone else saved', async () => {
    const api = mockApi({ [`GET ${B1}`]: launch, [`PUT ${B1}`]: { status: 422, body: { error: 'Check the form', fields: { slug: 'This address is taken' } } } });
    open('/o/acme?item=b1');
    type(await screen.findByLabelText('Web address').then(() => 'Web address'), 'taken');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('This address is taken')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load the latest' })).not.toBeInTheDocument();
    api.set(`PUT ${B1}`, () => { throw new TypeError('Network is down'); });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Network is down')).toBeInTheDocument();
    api.set(`PUT ${B1}`, { status: 409, body: { error: 'Someone else changed this post' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone else changed this post')).toBeInTheDocument();
    api.set(`GET ${B1}`, { ...launch, version: 9, values: { ...launch.values, title: 'Launch again' } });
    await userEvent.click(screen.getByRole('button', { name: 'Load the latest' }));
    expect(await screen.findByRole('heading', { name: 'Launch again' })).toBeInTheDocument();
  });

  it('deletes a post after asking, and says when one is gone', async () => {
    const api = mockApi({ [`GET ${POSTS}`]: page([]), [`GET ${B1}`]: launch, [`DELETE ${B1}`]: { status: 409, body: { error: 'Try again' } } });
    open('/o/acme?item=b1');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await answer('Delete');
    expect(await screen.findByText('Try again')).toBeInTheDocument();
    api.set(`DELETE ${B1}`, { status: 204 });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await answer('Delete');
    expect(await screen.findByRole('button', { name: 'New post' })).toBeInTheDocument();
  });

  it('says when an item no longer exists', async () => {
    mockApi({ [`GET ${B1}`]: { status: 404, body: { error: 'Not found' } } });
    open('/o/acme?item=b1');
    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });

  it('publishes, unpublishes and deletes many at once', async () => {
    const second = record({ title: 'Guide', slug: 'guide', status: 'draft' }, { id: 'b2', version: 1 });
    const api = mockApi({
      [`GET ${POSTS}`]: page([launch, second]), [`PUT ${B1}`]: launch, [`PUT ${R('posts', 'b2')}`]: second,
      [`DELETE ${B1}`]: { status: 204 }, [`DELETE ${R('posts', 'b2')}`]: { status: 204 },
    });
    open();
    const tick = async (names: string[]) => { for (const name of names) await userEvent.click(within((await screen.findByText(name)).closest('tr')!).getByRole('checkbox')); };
    await tick(['Launch', 'Guide']);
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await vi.waitFor(() => expect(api.to(`PUT ${R('posts', 'b2')}`)[0]?.body).toMatchObject({ values: { status: 'published' } }));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Back to draft' })).not.toBeInTheDocument());
    await tick(['Launch']);
    await userEvent.click(screen.getByRole('button', { name: 'Back to draft' }));
    await vi.waitFor(() => expect(api.to(`PUT ${B1}`)[1]?.body).toMatchObject({ values: { status: 'draft' } }));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Back to draft' })).not.toBeInTheDocument());
    await tick(['Launch']);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete 1 post? The website stops showing them.')).toBeInTheDocument();
    await answer('Delete');
    await vi.waitFor(() => expect(api.to(`DELETE ${B1}`)).toHaveLength(1));
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Back to draft' })).not.toBeInTheDocument());
    await tick(['Launch', 'Guide']);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete 2 items? The website stops showing them.')).toBeInTheDocument();
  });

  it('filters entries by site and asks which site a new one belongs to', async () => {
    const entry = record({ title: 'Case A', slug: 'case-a', site: 's1', collection: 'case-studies', status: 'published' }, { id: 'e1', refs: { site: { id: 's1', title: 'Acme', deleted: false } } });
    const api = mockApi({ [`GET ${M('entries')}`]: page([entry]), [`GET ${M('sites')}`]: page([site]), [`GET ${R('entries', 'e1')}`]: entry });
    open('/o/acme', Entries);
    await userEvent.click(await screen.findByRole('combobox', { name: 'Site' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Acme' }));
    await vi.waitFor(() => expect(api.to(`GET ${M('entries')}`).at(-1)!.query.get('f.site')).toBe('s1'));
    await userEvent.click(screen.getByText('Case A'));
    expect(await screen.findByRole('combobox', { name: /^Site/ })).toHaveValue('Acme');
    expect(screen.queryByRole('button', { name: 'Publish now' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Button' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect((await screen.findByRole('dialog')).querySelector('img')).toBeNull();
    await answer('Close');
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New entry' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Site is required')).toBeInTheDocument();
  });

  it('offers the newsroom and the solutions the same way', async () => {
    mockApi({ [`GET ${M('press-releases')}`]: page([]), [`GET ${M('solutions')}`]: page([]) });
    const view = open('/o/acme', Newsroom);
    expect(await screen.findByText(/^Nothing here yet/)).toBeInTheDocument();
    view.unmount();
    open('/o/acme?item=new', Solutions);
    expect(await screen.findByRole('combobox', { name: /^For/ })).toBeInTheDocument();
  });

  it('writes a product with its price and what it offers', async () => {
    const P = M('products');
    const desk = record({ title: 'Desk', slug: 'desk', status: 'draft', price: 4999 }, { id: 'd1' });
    const api = mockApi({ [`GET ${P}`]: page([]), [`POST ${P}`]: desk, [`GET ${R('products', 'd1')}`]: desk });
    open('/o/acme?item=new', Products);
    fireEvent.change(await screen.findByLabelText(/^Title/), { target: { value: 'Desk' } });
    const offer = within(screen.getByRole('region', { name: 'What it offers' }));
    fireEvent.change(offer.getByLabelText(/^Price/), { target: { value: '4999' } });
    fireEvent.change(offer.getByLabelText(/^Features/), { target: { value: 'Fast' } });
    expect(within(screen.getByRole('region', { name: 'Button' })).getByLabelText(/^Second button label/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`POST ${P}`)[0]?.body).toMatchObject({ values: { title: 'Desk', slug: 'desk', price: 4999, features: 'Fast' } }));
  });
});
