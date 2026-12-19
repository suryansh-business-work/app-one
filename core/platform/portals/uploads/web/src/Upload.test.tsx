import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { click, closed, detail, drawing, file, folders, LIB, photo, pick, rules, saved, show, type, upload } from './test/fixtures.ts';
import { rulesText, Upload } from './Upload.tsx';

const UP = `${LIB}/uploads`;
const setup = (routes = {}) => {
  const api = mockApi({
    [`GET ${LIB}/folders`]: folders, [`GET ${LIB}/rules`]: rules(), [`GET ${LIB}/files/f1`]: detail(file()),
    [`POST ${UP}`]: { id: 'u1', partSize: 999, parts: 1 }, [`PUT ${UP}/u1/parts/0`]: { status: 204 }, [`POST ${UP}/u1/finish`]: saved(file()), ...routes,
  });
  show(<Upload title="Upload" />);
  return api;
};
const ready = () => waitFor(() => expect(screen.getByRole('button', { name: 'Choose files' })).toBeEnabled());
const pdf = (name = 'plan.pdf') => new File(['abc'], name, { type: 'application/pdf' });
const entry = (name: string) => screen.findByRole('listitem', { name });

test('the rules in words', () => {
  expect(rulesText({ imageMaxMb: 5, imageFormats: ['jpg', 'png'], videoFormats: [] })).toBe('Images up to 5 MB (JPG, PNG)');
});

test('sends many files one after another into the chosen folder', async () => {
  const api = setup();
  expect(screen.getByText('Reading the upload rules…')).toBeInTheDocument();
  await ready();
  expect(screen.getByText(/^Images up to 15 MB \(JPG, PNG, WEBP, GIF\); Videos/)).toBeInTheDocument();
  await pick('Folder', 'Legal');
  await pick('Who can see it', 'Only me');
  const picker = screen.getByLabelText('Files');
  const clicked = vi.spyOn(picker, 'click');
  click('Choose files');
  expect(clicked).toHaveBeenCalled();
  upload('Files', [pdf('a.pdf'), pdf('b.pdf')]);
  expect(screen.getByText('Keep this page open until every file is sent.')).toBeInTheDocument();
  expect(await screen.findByText('2 of 2 sent')).toBeInTheDocument();
  expect(screen.queryByText(/Keep this page open/)).toBeNull();
  expect(api.to(`POST ${UP}`).map((c) => c.body)).toEqual([{ name: 'a.pdf', size: 3, folder: 'd3', visibility: 'private' }, { name: 'b.pdf', size: 3, folder: 'd3', visibility: 'private' }]);
  fireEvent.click(within(await entry('a.pdf')).getByRole('button', { name: 'Open plan.pdf' }));
  expect(await screen.findByRole('dialog', { name: 'plan.pdf' })).toBeInTheDocument();
  click('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('Clear finished');
  expect(screen.queryByText('2 of 2 sent')).toBeNull();
});

test('dropped pictures are made smaller, unless switched off, and a double is told', async () => {
  drawing({ bytes: 1 });
  const api = setup({ [`POST ${UP}/u1/finish`]: saved(photo(), { id: 'p0', name: 'old.png' }) });
  const zone = screen.getByTestId('drop-zone');
  const png = new File(['x'.repeat(2048)], 'shop.png', { type: 'image/png' });
  fireEvent.drop(zone, { dataTransfer: { files: [png] } });
  expect(screen.queryByRole('list', { name: 'Files being sent' })).toBeNull();
  await ready();
  fireEvent.dragOver(zone);
  fireEvent.dragLeave(zone);
  fireEvent.drop(zone, { dataTransfer: { files: [png] } });
  expect(await screen.findByText(/made 2 KB smaller/)).toBeInTheDocument();
  expect(screen.getByText(/the same file is already here as “old.png”/)).toBeInTheDocument();
  expect(api.to(`POST ${UP}`)[0]!.body).toMatchObject({ size: 1, folder: null });
  fireEvent.click(screen.getByRole('switch', { name: 'Make pictures smaller first' }));
  fireEvent.drop(zone, { dataTransfer: { files: [png] } });
  await waitFor(() => expect(api.to(`POST ${UP}`)[1]!.body).toMatchObject({ size: 2048 }));
});

test('a refused file says why, can be tried again or removed', async () => {
  const api = setup({ [`POST ${UP}`]: { status: 400, body: { error: 'This document is 3 MB; the largest taken here is 1 MB.' } } });
  await ready();
  upload('Files', [pdf('a.pdf'), pdf('b.pdf')]);
  await waitFor(() => expect(screen.getAllByRole('alert', { name: '' }).length).toBeGreaterThan(1));
  fireEvent.click(within(await entry('b.pdf')).getByRole('button', { name: 'Remove' }));
  expect(screen.queryByRole('listitem', { name: 'b.pdf' })).toBeNull();
  api.set(`POST ${UP}`, { id: 'u1', partSize: 999, parts: 1 });
  fireEvent.click(within(await entry('a.pdf')).getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('1 of 1 sent')).toBeInTheDocument();
});

test('a picture can be cropped as soon as it is here', async () => {
  drawing();
  const api = setup({ [`POST ${UP}/u1/finish`]: saved(photo()), [`GET ${LIB}/files/p1/content`]: () => new Response(new Blob(['x'])) });
  await ready();
  const png = () => new File(['x'], 'shop.png', { type: 'image/png' });
  upload('Files', [png()]);
  fireEvent.click(await screen.findByRole('button', { name: 'Crop shop.png' }));
  // The tools take the place of "Opening the picture…" once it is read.
  await screen.findByRole('button', { name: 'Save new version' });
  click('Cancel');
  await closed();
  click('Crop shop.png');
  const save = await screen.findByRole('button', { name: 'Save new version' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await closed();
  expect(api.to(`POST ${UP}`)[1]!.body).toMatchObject({ replace: 'p1', edit: true });
});

test('what a failed file left on the server goes when it is removed', async () => {
  const api = setup({ [`POST ${UP}/u1/finish`]: { status: 502, body: { error: 'Away.' } }, [`DELETE ${UP}/u1`]: { status: 204 } });
  await ready();
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
  upload('Files', [pdf('a.pdf')]);
  expect(await screen.findByText(/^Away\. “Try again” goes on/, {}, { timeout: 10_000 })).toBeInTheDocument();
  vi.useRealTimers();
  expect(api.to(`DELETE ${UP}/u1`)).toHaveLength(0);
  click('Remove');
  expect(api.to(`DELETE ${UP}/u1`)).toHaveLength(1);
  expect(screen.queryByRole('listitem', { name: 'a.pdf' })).toBeNull();
}, 30_000);

test('a file on its way can be stopped, and the next one goes on', async () => {
  const real = setup();
  await ready();
  const fetched = globalThis.fetch;
  let first = true;
  vi.stubGlobal('fetch', (path: string, init: RequestInit) => {
    if (!first || !path.endsWith('/parts/0')) return fetched(path, init);
    first = false;
    return new Promise((_, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError'))); });
  });
  upload('Files', [pdf('a.pdf'), pdf('b.pdf')]);
  expect(await screen.findByRole('progressbar', { name: 'Sending a.pdf' })).toBeInTheDocument();
  await waitFor(() => expect(first).toBe(false));
  fireEvent.click(within(await entry('a.pdf')).getByRole('button', { name: 'Stop' }));
  expect(await screen.findByText('1 of 1 sent')).toBeInTheDocument();
  expect(real.to(`DELETE ${UP}/u1`)).toHaveLength(1);
});

test('imports from a link', async () => {
  const IMPORT = `POST ${LIB}/import`;
  const api = setup({ [IMPORT]: { status: 400, body: { error: 'This address is private.' } } });
  await ready();
  click('Import');
  expect(await screen.findByText('Enter a link.')).toBeInTheDocument();
  type(/^Public link/, 'http://example.com/a.pdf');
  click('Import');
  expect(await screen.findByText('The link must start with https://.')).toBeInTheDocument();
  type(/^Public link/, ' https://example.com/a.pdf ');
  type('Name (optional)', 'Plan');
  click('Import');
  expect(await screen.findByText('This address is private.')).toBeInTheDocument();
  api.set(IMPORT, saved(file()));
  click('Import');
  fireEvent.click(await screen.findByRole('button', { name: 'Open plan.pdf' }));
  expect(await screen.findByRole('dialog', { name: 'plan.pdf' })).toBeInTheDocument();
  expect(api.to(IMPORT)[1]!.body).toEqual({ url: 'https://example.com/a.pdf', name: 'Plan', folder: null, visibility: 'team' });
});

test('an import goes to the chosen folder', async () => {
  const api = setup({ [`POST ${LIB}/import`]: saved(file()) });
  await ready();
  await pick('Folder', 'Legal');
  type(/^Public link/, 'https://example.com/a.pdf');
  click('Import');
  await screen.findByText('File imported.');
  expect(api.to(`POST ${LIB}/import`)[0]!.body).toMatchObject({ folder: 'd3', name: '' });
});

test('says when the rules cannot be read', async () => {
  const api = setup({ [`GET ${LIB}/rules`]: { status: 500, body: { error: 'Away.' } } });
  expect(await screen.findByText('Away.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Choose files' })).toBeDisabled();
  api.set(`GET ${LIB}/rules`, rules());
  click(/retry|try again/i);
  await ready();
});
