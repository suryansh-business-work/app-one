import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Files, filesQuery } from './Files.tsx';
import { click, closed, crmFile, detail, file, folders, LIB, people, photo, pick, said, show, type } from './test/fixtures.ts';

const LIST = `GET ${LIB}/files`;
const rows = [photo(), file(), crmFile()];
const setup = (routes = {}, path?: string) => {
  const api = mockApi({ [LIST]: { rows, total: 60, people }, [`GET ${LIB}/folders`]: folders, [`GET ${LIB}/files/f1`]: detail(file()), [`GET ${LIB}/files/c1`]: detail(crmFile(), { copies: [file()] }), 'GET /api/o/acme/staff': { items: [] }, ...routes });
  show(<Files title="Files" />, { path });
  return api;
};
const asked = (api: ReturnType<typeof setup>) => Object.fromEntries(api.to(LIST).at(-1)!.query);
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));

test('a query names only what was asked', () => {
  expect(filesQuery({ size: 'm', kind: '', folder: 'top', sort: { field: 'name', dir: 'asc' }, page: 2, pageSize: 25 })).toBe('folder=top&minSize=1048576&maxSize=10485760&sort=name&dir=asc&page=2&pageSize=25');
});

test('lists files and narrows them by filters and folder', async () => {
  const api = setup();
  expect(await screen.findByText('shop.png')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: 'Files' })).toHaveTextContent('Asha Rao');
  expect(screen.getByRole('table', { name: 'Files' })).toHaveTextContent('CRM');
  expect(screen.getByText(/Files in fields a portal keeps private/)).toBeInTheDocument();
  expect(asked(api)).toEqual({ sort: 'createdAt', dir: 'desc', page: '1', pageSize: '25' });
  expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  await pick('Type', 'Image');
  await pick('How it came', 'Through an upload link');
  await pick('Portal', 'CRM');
  await pick('Size', 'Over 50 MB');
  await pick('Who can see it', 'Only me');
  type('From', '2026-12-01');
  type('To', '2026-12-31');
  await waitFor(() => expect(asked(api)).toMatchObject({ kind: 'image', portal: 'crm', source: 'link', minSize: '52428800', visibility: 'private', from: '2026-12-01', to: '2026-12-31' }));
  click('Marketing (2)');
  await waitFor(() => expect(asked(api)).toMatchObject({ kind: 'image', folder: 'd1' }));
  expect(asked(api).portal).toBeUndefined();
  click('Clear filters');
  await waitFor(() => expect(asked(api)).toEqual({ folder: 'd1', sort: 'createdAt', dir: 'desc', page: '1', pageSize: '25' }));
});

test('the other portals open like folders, and the library’s own are left', async () => {
  const api = setup({}, '/o/acme/files?folder=d1');
  await waitFor(() => expect(asked(api).folder).toBe('d1'));
  fireEvent.click(await screen.findByRole('button', { name: 'Sales orders (4)' }));
  await waitFor(() => expect(asked(api)).toMatchObject({ portal: 'crm', module: 'sales-orders' }));
  expect(asked(api).folder).toBeUndefined();
  await pick('Portal', 'Library');
  await waitFor(() => expect(asked(api).portal).toBe('uploads'));
  expect(asked(api).module).toBeUndefined();
  click('All files');
  await waitFor(() => expect(asked(api)).toEqual({ sort: 'createdAt', dir: 'desc', page: '1', pageSize: '25' }));
});

test('shows what came through one upload link, until that is taken off', async () => {
  const api = setup({}, '/o/acme/files?link=l1');
  await waitFor(() => expect(asked(api).link).toBe('l1'));
  const chip = screen.getByText('Sent through one upload link').closest('.MuiChip-root')!;
  fireEvent.click(chip.querySelector('.MuiChip-deleteIcon')!);
  await waitFor(() => expect(asked(api).link).toBeUndefined());
});

test('many files become public for as many days as asked', async () => {
  const BULK = `POST ${LIB}/bulk`;
  const api = setup({ [BULK]: { done: 1, failed: [] } });
  await screen.findByText('shop.png');
  tick('shop.png');
  click('Who can see');
  const share = await screen.findByRole('dialog', { name: 'Who can see 1 file' });
  await pick('Who can see it', 'Public link', share);
  type('Days the public link works', '400');
  fireEvent.click(within(share).getByRole('button', { name: 'Save' }));
  expect(await within(share).findByText('Enter a whole number from 1 to 365.')).toBeInTheDocument();
  expect(api.to(BULK)).toHaveLength(0);
  type('Days the public link works', '14');
  fireEvent.click(within(share).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.to(BULK)[0]!.body).toEqual({ ids: ['p1'], action: 'share', visibility: 'public', days: 14 }));
});

test('narrows by the person who uploaded', async () => {
  const api = setup({ 'GET /api/o/acme/staff': { items: [{ email: 'asha@acme.com', name: 'Asha Rao' }] } });
  await screen.findByText('shop.png');
  const box = screen.getByRole('combobox', { name: 'Uploaded by' });
  fireEvent.mouseDown(box);
  fireEvent.change(box, { target: { value: 'Asha' } });
  fireEvent.click(await screen.findByRole('option', { name: /Asha Rao/ }));
  await waitFor(() => expect(asked(api).person).toBe('asha@acme.com'));
  fireEvent.change(box, { target: { value: '' } });
  await waitFor(() => expect(asked(api).person).toBeUndefined());
});

test('opens a file, goes on to its copy and closes', async () => {
  setup();
  fireEvent.click(await screen.findByText('quote.pdf'));
  fireEvent.click(await screen.findByRole('button', { name: 'plan.pdf (Library)' }));
  expect(await screen.findByRole('button', { name: 'Delete' })).toBeInTheDocument();
  click('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('exports names, not ids', async () => {
  setup();
  await screen.findByText('shop.png');
  let made: Blob | null = null;
  URL.createObjectURL = vi.fn((blob: Blob) => { made = blob; return '#file'; }) as never;
  URL.revokeObjectURL = vi.fn();
  click('Export');
  fireEvent.click(await screen.findByRole('menuitem', { name: 'CSV: this page (3)' }));
  await waitFor(() => expect(made).not.toBeNull());
  const text = await made!.text();
  expect(text).toContain('quote.pdf');
  expect(text).toContain('CRM');
});

test('more columns on demand', async () => {
  setup();
  await screen.findByText('shop.png');
  click('Columns');
  for (const name of ['Width and height', 'How it came', 'Who can see it']) fireEvent.click(await screen.findByRole('menuitemcheckbox', { name }));
  expect(screen.getByText('400 × 200')).toBeInTheDocument();
  expect(screen.getAllByText('Team')).toHaveLength(3);
  expect(screen.getAllByText('Uploaded here')).toHaveLength(3);
  localStorage.clear();
});

test('a link from another page opens on a file and a filter', async () => {
  const api = setup({}, '/o/acme/files?file=f1&portal=crm');
  expect(await screen.findByRole('dialog', { name: 'plan.pdf' })).toBeInTheDocument();
  expect(asked(api).portal).toBe('crm');
});

test('moves, shares and deletes many at once', async () => {
  const BULK = `POST ${LIB}/bulk`;
  const api = setup({ [BULK]: { done: 2, failed: [] } });
  await screen.findByText('shop.png');
  tick('shop.png');
  tick('plan.pdf');
  click('Move');
  expect(await screen.findByRole('dialog', { name: 'Move 2 files' })).toBeInTheDocument();
  await pick('Folder', 'Legal');
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Move 2 files' })).getByRole('button', { name: 'Move' }));
  await said('Moved 2 files.');
  expect(api.to(BULK)[0]!.body).toEqual({ ids: ['p1', 'f1'], action: 'move', folder: 'd3' });
  await closed();

  tick('quote.pdf');
  api.set(BULK, { done: 0, failed: [{ id: 'c1', error: 'It belongs to another portal.' }] });
  click('Who can see');
  const share = await screen.findByRole('dialog', { name: 'Who can see 1 file' });
  await pick('Who can see it', 'Only me', share);
  fireEvent.click(within(share).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.to(BULK)).toHaveLength(2));
  await said('Changed 0 files. 1 not changed: It belongs to another portal.');
  expect(api.to(BULK)[1]!.body).toEqual({ ids: ['c1'], action: 'share', visibility: 'private' });
  await closed();

  tick('plan.pdf');
  api.set(BULK, { done: 1, failed: [] });
  click('Delete');
  const trash = await screen.findByRole('dialog', { name: 'Move 1 file to the trash?' });
  type(/^Reason/, 'Old');
  fireEvent.click(within(trash).getByRole('button', { name: 'Delete' }));
  await said('Deleted 1 file.');
  await closed();

  tick('plan.pdf');
  click('Move');
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await closed();
  tick('shop.png');
  click('Move');
  fireEvent.click(within(await screen.findByRole('dialog', { name: /^Move/ })).getByRole('button', { name: 'Move' }));
  await waitFor(() => expect(api.to(BULK).at(-1)!.body).toMatchObject({ action: 'move', folder: null }));
}, 20_000);

test('shows files as pictures, with search and pages', async () => {
  const api = setup();
  await screen.findByText('shop.png');
  click('Pictures');
  click('Pictures');
  const card = await screen.findByRole('button', { name: 'Open shop.png' });
  expect(card.querySelector('img')).toHaveAttribute('src', `${LIB}/files/p1/content`);
  fireEvent.error(card.querySelector('img')!);
  expect(card.querySelector('img')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Go to page 2' }));
  await waitFor(() => expect(asked(api)).toMatchObject({ page: '2', pageSize: '24' }));
  type('Search files', 'zzz');
  api.set(LIST, { rows: [], total: 0, people });
  expect(await screen.findByText('No files match.')).toBeInTheDocument();
  expect(asked(api)).toMatchObject({ q: 'zzz', page: '1' });
  api.set(LIST, { rows, total: 3, people });
  type('Search files', '');
  fireEvent.click(await screen.findByRole('button', { name: 'Open plan.pdf' }));
  expect(await screen.findByRole('dialog', { name: 'plan.pdf' })).toBeInTheDocument();
});

test('says when pictures or folders cannot be loaded', async () => {
  const api = setup({ [`GET ${LIB}/folders`]: { status: 500, body: { error: 'Folders are away.' } } });
  expect(await screen.findByText('Folders are away.')).toBeInTheDocument();
  api.set(LIST, { status: 500, body: { error: 'Files are away.' } });
  click('Pictures');
  expect(await screen.findByText('Files are away.')).toBeInTheDocument();
});
