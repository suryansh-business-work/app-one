import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { custom } from './custom.tsx';
import { click, definition, detail, folders, LIB, photo, pick, said, show, storage } from './test/fixtures.ts';

vi.mock('react-chartjs-2', () => import('./test/stubs.tsx'));

const GET = `GET ${LIB}/storage`;
const MB = 1024 * 1024;
const Page = custom.overview!;
const setup = (data = storage(), routes = {}, role: 'admin' | 'member' = 'admin') => {
  const api = mockApi({ [GET]: data, [`GET ${LIB}/files/p1`]: detail(photo()), [`GET ${LIB}/folders`]: folders, ...routes });
  show(<Page title="Storage" />, { role });
  return api;
};

test('every page of the portal’s own sections exists', () => {
  expect(Object.keys(custom).sort()).toEqual(definition.sections.map((s) => s.id).sort());
});

test('counts files per portal and person, and opens the largest', async () => {
  const api = setup();
  expect(await screen.findByText(/12 files counted\. Files in fields a portal keeps private/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'CRM' })).toHaveAttribute('href', '/o/acme/files?portal=crm');
  expect(screen.getByRole('link', { name: 'Asha Rao' })).toHaveAttribute('href', '/o/acme/files?person=asha%40acme.com');
  expect(screen.getByRole('link', { name: 'Through an upload link' })).toHaveAttribute('href', '/o/acme/files?source=link');
  expect(screen.getByRole('link', { name: 'fax' })).toBeInTheDocument();
  expect(screen.queryByText('Space for the library')).toBeNull();
  expect(screen.queryByText(/Admins see all/)).toBeNull();
  await pick('Growth over', 'Last year');
  await waitFor(() => expect(api.to(GET).at(-1)!.query.get('days')).toBe('365'));
  click('shop.png');
  expect(await screen.findByRole('dialog', { name: 'shop.png' })).toBeInTheDocument();
  click('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('asks the portals for their files again', async () => {
  const api = setup(storage(), { [`POST ${LIB}/sync`]: { status: 202, body: null } });
  await screen.findByText(/12 files counted/);
  click('Sync files');
  await said('The portals were asked. Their files appear here over the next minutes.');
  api.set(`POST ${LIB}/sync`, { status: 500, body: { error: 'Try later.' } });
  click('Sync files');
  await said('Try later.');
});

test('warns when the library is nearly full', async () => {
  setup(storage({ limit: 10 * MB }));
  expect(await screen.findByText('9 MB of 10 MB used, the trash and older versions included.')).toBeInTheDocument();
  expect(screen.getByText(/nearly full/)).toBeInTheDocument();
});

test('a member sees their own figures, and a quiet library has no warning', async () => {
  setup(storage({ everyone: false, files: 1, limit: 100 * MB, largest: [] }), {}, 'member');
  expect(await screen.findByText(/Admins see all of them/)).toBeInTheDocument();
  expect(screen.getByText(/^1 file counted/)).toBeInTheDocument();
  expect(screen.getByText('No files yet.')).toBeInTheDocument();
  expect(screen.queryByText(/nearly full/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Sync files' })).toBeNull();
});

test('says when the figures cannot be loaded', async () => {
  const api = setup(storage(), { [GET]: { status: 500, body: { error: 'Away.' } } });
  expect(await screen.findByText('Away.')).toBeInTheDocument();
  api.set(GET, storage());
  fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
  expect(await screen.findByText(/12 files counted/)).toBeInTheDocument();
});
