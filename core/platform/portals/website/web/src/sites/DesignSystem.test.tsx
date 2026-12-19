import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DesignDocument, SiteDesign } from '../api.ts';
import { API, admin, M, member, page, R, site } from '../fixtures.ts';
import { designCss, googleHref } from './DesignPreview.tsx';
import { changes, said } from './SettingsHistory.tsx';
import { Sites } from './Sites.tsx';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), CodeEditor: (await import('../test/stubs.tsx')).CodeEditor }));
vi.setConfig({ testTimeout: 30_000 });

const D = `${API}/sites/s1/design`;
const FONTS = `${API}/fonts`;
const sans = { id: 'x1', name: 'Acme_Sans.woff2', url: 'https://website.dashapp.cloud/media/acme/fonts/x1.woff2', size: 20_480, addedBy: 'asha@acme.com', addedAt: '2026-12-10T10:00:00Z' };
const answer = (design: Partial<SiteDesign['design']> = {}, canEdit = true): SiteDesign => ({
  design: { tokens: [], fonts: [], fontUrls: [], baseCss: '', ...design }, code: { headHtml: '', bodyEndHtml: '', css: '', js: '' }, fontsHref: null, css: '', revisions: [], canEdit,
});
const font = (over: Partial<SiteDesign['design']['fonts'][number]> = {}) => ({ family: 'Inter', source: 'google' as const, weights: [400], italic: false, role: 'body', fallback: 'sans-serif', url: '', ...over });
const base = { [`GET ${M('sites')}`]: page([site]), [`GET ${M('pages')}`]: page([]), [`GET ${M('entries')}`]: page([]), [`GET ${FONTS}`]: { fonts: [] } };
const open = (tab: string, who = admin) => renderPage(<Sites title="Sites" />, { ...who, path: `/o/acme?site=s1&tab=${tab}` });
const change = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const gone = () => vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const agree = async (label: string) => {
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: label }));
  await gone();
};

describe('The design as CSS', () => {
  it('leaves out what is not finished or would break out', () => {
    const d = answer({
      tokens: [{ name: '--a', value: '1px', group: '' }, { name: '--', value: 'x', group: '' }, { name: '--b', value: '1;}', group: '' }],
      fonts: [font({ fallback: ' ' }), font({ family: 'Own', source: 'custom', url: 'https://a.co/o.woff2', weights: [], role: 'heading' }), font({ family: 'Bad"', role: 'accent' }), font({ family: 'None', role: 'none' })],
      baseCss: 'p{}',
    }).design;
    expect(designCss(d)).toBe(':root{--a:1px;--font-body:"Inter",sans-serif;--font-heading:"Own",sans-serif;}\n@font-face{font-family:"Own";src:url("https://a.co/o.woff2");font-weight:400;font-style:normal;font-display:swap}\np{}');
    expect(googleHref([font({ family: 'Open Sans', weights: [700, 400, 700], italic: true }), font({ weights: [] })]))
      .toBe('https://fonts.googleapis.com/css2?family=Open+Sans:ital,wght@0,400;0,700;1,400;1,700&family=Inter:ital,wght@0,400&display=swap');
    expect(googleHref([])).toBeNull();
  });
});

describe('Design system', () => {
  it('picks colours and fonts and shows them at once', async () => {
    const api = mockApi({ ...base, [`GET ${D}`]: answer({ tokens: [{ name: '--ink', value: 'rgb(1, 2, 3)', group: '' }] }), [`PUT ${D}`]: {} });
    open('design');
    await userEvent.click(await screen.findByRole('button', { name: 'Add colour' }));
    fireEvent.change(screen.getAllByLabelText('Name')[1]!, { target: { value: '--color-primary' } });
    change('Colour of --color-primary', '#112233');
    expect(screen.getAllByLabelText('Value')[1]).toHaveValue('#112233');
    await userEvent.click(screen.getByRole('button', { name: 'Add font' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Family' }), 'Playfair');
    await userEvent.click(await screen.findByRole('option', { name: 'Playfair Display' }));
    expect(screen.getByLabelText('Fallback')).toHaveValue('serif');
    const sample = () => screen.getByTitle('Sample page').getAttribute('srcdoc')!;
    await vi.waitFor(() => expect(sample()).toContain('--color-primary:#112233;'));
    await vi.waitFor(() => expect(sample()).toContain('family=Playfair+Display'));
    expect(sample()).toContain('<li><span style="background:rgb(1, 2, 3)"></span>Ink</li>');
    change('Base CSS', 'a{');
    expect(screen.getByText('Line 1: the { opened here is never closed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save design system' }));
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(api.to(`PUT ${D}`)).toHaveLength(0);
    change('Base CSS', 'a{}');
    await userEvent.click(screen.getByRole('button', { name: 'Save design system' }));
    await vi.waitFor(() => expect(api.to(`PUT ${D}`)).toHaveLength(1));
  });

  it('brings its own font files', async () => {
    const api = mockApi({ ...base, [`GET ${D}`]: answer(), [`POST ${FONTS}`]: { status: 422, body: { error: 'Check the marked fields', fields: { font: 'This is not a font file.' } } }, [`DELETE ${FONTS}/x1`]: { ok: true } });
    open('design');
    expect(await screen.findByText(/^None yet\. A WOFF2 file/)).toBeInTheDocument();
    const pick = () => userEvent.upload(screen.getByLabelText('Font file'), new File(['wOF2'], 'Acme_Sans.woff2'), { applyAccept: false });
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    await userEvent.click(screen.getByRole('button', { name: 'Upload a font' }));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
    await pick();
    expect(await screen.findByText('This is not a font file.')).toBeInTheDocument();
    api.set(`POST ${FONTS}`, { status: 500, body: { error: 'The disk is full' } });
    await pick();
    expect(await screen.findByText('The disk is full')).toBeInTheDocument();
    api.set(`POST ${FONTS}`, { status: 201, body: sans });
    api.set(`GET ${FONTS}`, { fonts: [sans] });
    await pick();
    expect(await screen.findByText('20 KB, added 10 Dec 2026 by asha@acme.com')).toBeInTheDocument();
    expect(api.to(`POST ${FONTS}`)[2]!.query.get('name')).toBe('Acme_Sans.woff2');
    fireEvent.change(screen.getByLabelText('Font file'), { target: { files: [] } });
    await userEvent.click(screen.getByRole('button', { name: 'Use Acme_Sans.woff2' }));
    expect(screen.getByLabelText('Family')).toHaveValue('Acme Sans');
    expect(screen.getByLabelText('File address')).toHaveValue(sans.url);
    const remove = screen.getByRole('button', { name: 'Delete Acme_Sans.woff2' });
    await userEvent.click(remove);
    await agree('Cancel');
    api.set(`GET ${FONTS}`, { fonts: [] });
    await userEvent.click(remove);
    await agree('Delete');
    expect(await screen.findByText(/^None yet\. A WOFF2 file/)).toBeInTheDocument();
  });

  it('shows a member the fonts without the buttons', async () => {
    mockApi({ ...base, [`GET ${D}`]: answer({ tokens: [{ name: '--ink', value: '#112233', group: '' }] }, false), [`GET ${FONTS}`]: { fonts: [sans] } });
    open('design', member);
    expect(await screen.findByText('Acme_Sans.woff2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload a font' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use Acme_Sans.woff2' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Colour of --ink')).toBeDisabled();
  });

  it('marks broken code and keeps it from being saved', async () => {
    const api = mockApi({ ...base, [`GET ${D}`]: answer() });
    open('code');
    fireEvent.change(await screen.findByLabelText('In the head'), { target: { value: '<script>' } });
    expect(screen.getByText('Line 1: <script> is never closed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save code' }));
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('Earlier settings', () => {
  const H = `GET ${API}/sites/s1/settings-history`;

  it('says what differs in plain words', () => {
    const fields = [{ key: 'name', label: 'Name', type: 'text' as const }, { key: 'active', label: 'Live', type: 'boolean' as const }, { key: 'domains', label: 'Domains', type: 'tags' as const }];
    expect(changes(fields, { name: 'Main', active: true, domains: ['a.co', 'b.co'] }, { name: 'Acme', active: false, domains: [] }))
      .toEqual(['Name: Main, now Acme', 'Live: on, now off', 'Domains: a.co, b.co, now blank']);
    expect(said('x'.repeat(80))).toBe(`${'x'.repeat(60)}…`);
    expect([null, undefined, ''].map(said)).toEqual(['blank', 'blank', 'blank']);
  });

  it('brings the settings of a day back', async () => {
    const old = (version: number, name: string) => ({ version, savedBy: 'asha@acme.com', savedAt: `2026-12-0${version}T10:00:00Z`, values: { ...site.values, name } });
    const api = mockApi({ ...base, [H]: { current: site, items: [old(2, String(site.values.name)), old(1, 'Main')] }, [`PUT ${R('sites', 's1')}`]: site });
    open('pages');
    await userEvent.click(await screen.findByRole('button', { name: 'Earlier settings' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('The same as now')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByText(`Name: Main, now ${String(site.values.name)}`));
    await agree('Bring these back');
    expect(api.to(`PUT ${R('sites', 's1')}`)[0]!.body).toMatchObject({ values: { name: 'Main' }, version: site.version });
  });

  it('has nothing to bring back at first', async () => {
    mockApi({ ...base, [H]: { current: site, items: [] } });
    open('pages');
    await userEvent.click(await screen.findByRole('button', { name: 'Earlier settings' }));
    expect(await screen.findByText('The settings have not changed yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bring these back' })).toBeDisabled();
    await agree('Cancel');
  });
});

describe('Collections', () => {
  const blogList = record({ title: 'Blog, list page', path: '/template-blog-list', site: 's1', kind: 'collection-list', collection: 'blog', status: 'draft' }, { id: 't1', version: 2 });
  const doc = (rec = blogList): DesignDocument => ({
    record: rec, draft: { blocks: '[]', html: '', css: '', js: '' }, headHtml: '', published: null, updatedAt: null, versions: [], site: { css: '', fontsHref: null, fontUrls: [] }, components: [], canEditCode: true,
  });

  it('designs the list page from the standard one', async () => {
    const api = mockApi({ ...base, [`POST ${M('pages')}`]: blogList, [`PUT ${API}/documents/pages/t1/draft`]: { updatedAt: 'x' }, [`GET ${API}/documents/pages/t1`]: doc() });
    open('collections');
    await userEvent.click(await screen.findByRole('button', { name: 'Design the list page of Blog' }));
    expect(await screen.findByRole('heading', { name: 'Blog, list page' })).toBeInTheDocument();
    expect(api.to(`POST ${M('pages')}`)[0]!.body).toMatchObject({ values: { kind: 'collection-list', collection: 'blog', path: '/template-blog-list', site: 's1' } });
    expect((api.to(`PUT ${API}/documents/pages/t1/draft`)[0]!.body as { html: string }).html).toContain('data-kind="items"');
    await userEvent.click(screen.getByRole('button', { name: '← Back' }));
    expect(await screen.findByRole('button', { name: 'Design the item page of Blog' })).toBeInTheDocument();
  });

  it('opens a design that is there, or goes back to the standard page', async () => {
    const item = record({ title: 'Blog, item page', site: 's1', kind: 'collection-detail', collection: 'blog', status: 'published' }, { id: 't2', version: 1 });
    const api = mockApi({ ...base, [`GET ${M('pages')}`]: page([blogList, item]), [`GET ${API}/documents/pages/t2`]: doc(item), [`DELETE ${R('pages', 't1')}`]: { status: 204 } });
    open('collections');
    expect(await screen.findByText('List page: standard, your design is a draft')).toBeInTheDocument();
    expect(screen.getByText('Item page: your design')).toBeInTheDocument();
    const drop = async (label: string) => {
      await userEvent.click(screen.getByRole('button', { name: 'Blog, list page actions' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Use the standard page' }));
      await agree(label);
    };
    await drop('Cancel');
    api.set(`GET ${M('pages')}`, page([item]));
    await drop('Use the standard page');
    expect((await screen.findAllByText('List page: standard')).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Design the item page of Blog' }));
    expect(await screen.findByRole('heading', { name: 'Blog, item page' })).toBeInTheDocument();
  });

  it('keeps those pages out of the list of pages', async () => {
    mockApi({ ...base, [`GET ${M('pages')}`]: page([blogList]) });
    open('pages');
    expect(await screen.findByText('No page matches.')).toBeInTheDocument();
  });
});

describe('Code of a component', () => {
  const hero = record({ name: 'Hero', key: 'hero', kind: 'section', site: 's1', status: 'draft' }, { id: 'f1' });
  const F = `${API}/documents/fragments/f1`;
  const doc = (over: Partial<DesignDocument> = {}): DesignDocument => ({
    record: hero, draft: { blocks: '[{"id":"a","type":"text","text":"Hi"}]', html: '<p>Hi</p>', css: 'p{}', js: 'go()' }, headHtml: '', published: null, updatedAt: 'u1', versions: [],
    site: { id: 's1', css: '', fontsHref: null, fontUrls: [] }, components: [], canEditCode: true, ...over,
  });
  const start = async (over: Partial<DesignDocument> = {}, who = admin) => {
    const api = mockApi({ ...base, [`GET ${M('fragments')}`]: page([hero]), [`GET ${F}`]: doc(over), [`PUT ${F}/draft`]: { updatedAt: 'u2' }, [`POST ${F}/publish`]: {} });
    open('components', who);
    await userEvent.click(await screen.findByRole('button', { name: 'Hero actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit code' }));
    await screen.findByLabelText('HTML');
    return api;
  };

  it('changes it beside its preview and publishes it', async () => {
    const api = await start();
    expect(screen.getByText(/This component is made of blocks/)).toBeInTheDocument();
    change('CSS', 'p{');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    change('CSS', 'p{color:red}');
    change('HTML', '<h2>Hero</h2>');
    change('Script', 'run()');
    expect(screen.getByTitle('Preview').getAttribute('srcdoc')).toContain('<h2>Hero</h2>');
    api.set(`PUT ${F}/draft`, { status: 422, body: { error: 'Check the marked fields', fields: { css: 'Line 1: no' } } });
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Line 1: no')).toBeInTheDocument();
    api.set(`PUT ${F}/draft`, { updatedAt: 'u2' });
    await userEvent.click(screen.getByLabelText('Publish it at once'));
    await agree('Save and publish');
    expect(api.to(`PUT ${F}/draft`)[1]!.body).toEqual({ blocks: '', html: '<h2>Hero</h2>', css: 'p{color:red}', js: 'run()', baseUpdatedAt: 'u1' });
    expect(api.to(`POST ${F}/publish`)).toHaveLength(1);
  });

  it('keeps the script from a member', async () => {
    const api = await start({ canEditCode: false, draft: { blocks: '', html: '<p>Hi</p>', css: '', js: '' }, site: { css: '', fontsHref: null, fontUrls: [] } }, member);
    expect(screen.queryByText(/This component is made of blocks/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Script')).not.toBeInTheDocument();
    await agree('Save draft');
    expect(api.to(`PUT ${F}/draft`)[0]!.body).toEqual({ blocks: '', html: '<p>Hi</p>', css: '', baseUpdatedAt: 'u1' });
    expect(api.to(`POST ${F}/publish`)).toHaveLength(0);
  });
});
