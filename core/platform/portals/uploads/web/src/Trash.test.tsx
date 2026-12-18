import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { click, closed, detail, file, folders, LIB, people, show, type } from './test/fixtures.ts';
import { Trash } from './Trash.tsx';

const LIST = `GET ${LIB}/files`;
const BULK = `POST ${LIB}/bulk`;
const gone = file({ deletedAt: '2026-12-05T10:00:00Z', deletedBy: 'asha@acme.com', deleteReason: 'Twice here' });
const setup = (role: 'admin' | 'member' = 'admin') => {
  const api = mockApi({ [LIST]: { rows: [gone], total: 1, people }, [`GET ${LIB}/files/f1`]: detail(gone), [`GET ${LIB}/folders`]: folders, [BULK]: { done: 1, failed: [] }, [`POST ${LIB}/files/f1/restore`]: {} });
  show(<Trash title="Trash" />, { role });
  return api;
};
const tick = async () => fireEvent.click(await screen.findByRole('checkbox', { name: 'Select plan.pdf' }));

test('restores and deletes for good, many at once', async () => {
  const api = setup();
  expect(await screen.findByText('Twice here')).toBeInTheDocument();
  expect(Object.fromEntries(api.to(LIST)[0]!.query)).toEqual({ view: 'trash', sort: 'deletedAt', dir: 'desc', page: '1', pageSize: '25' });
  await tick();
  click('Restore');
  expect(await screen.findByText('Restored 1 file.')).toBeInTheDocument();
  expect(api.to(BULK)[0]!.body).toEqual({ ids: ['f1'], action: 'restore' });
  await tick();
  click('Delete for good');
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await closed();
  await tick();
  click('Delete for good');
  const dialog = await screen.findByRole('dialog', { name: 'Delete 1 for good?' });
  type(/^Reason/, 'Private data');
  api.set(BULK, { done: 0, failed: [{ id: 'f1', error: 'It is gone.' }] });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }));
  expect(await screen.findByText('Deleted for good 0 files. 1 not changed: It is gone.')).toBeInTheDocument();
  expect(api.to(BULK)[1]!.body).toEqual({ ids: ['f1'], action: 'purge', reason: 'Private data' });
});

test('a member opens and restores, but never deletes for good', async () => {
  const api = setup('member');
  await tick();
  expect(screen.queryByRole('button', { name: 'Delete for good' })).toBeNull();
  fireEvent.click(screen.getByText('plan.pdf'));
  const drawer = await screen.findByRole('dialog', { name: 'plan.pdf' });
  fireEvent.click(within(drawer).getByRole('button', { name: 'Restore' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.to(LIST).length).toBeGreaterThan(1);
});
