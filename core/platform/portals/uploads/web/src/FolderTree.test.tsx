import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FolderTree, type Spot } from './FolderTree.tsx';
import { click, closed, folders, LIB, pick, show, type } from './test/fixtures.ts';

const setup = (routes = {}, value = '', spot: Spot = { portal: '', module: '' }) => {
  const api = mockApi(routes);
  const on = { onPick: vi.fn(), onSpot: vi.fn(), onChanged: vi.fn() };
  show(<FolderTree folders={folders} value={value} spot={spot} {...on} />);
  return { api, ...on };
};
const act = async (folder: string, what: string) => {
  click(`Actions for ${folder}`);
  fireEvent.click(await screen.findByRole('menuitem', { name: what }));
};

test('shows the tree and picks a folder', () => {
  const { onPick, onSpot } = setup();
  expect(screen.getAllByRole('listitem').map((i) => i.textContent)).toEqual(['All files', 'Not in a folder (4)', 'Legal (0)', 'Marketing (2)', 'Banners (1)',
    'CRM (5)', 'Not linked to a record (1)', 'Sales orders (4)']);
  expect(screen.queryByRole('button', { name: 'Actions for Legal' })).toBeNull();
  click('Banners (1)');
  click('Not in a folder (4)');
  expect(onPick.mock.calls).toEqual([['d2'], ['top']]);
  for (const place of ['CRM (5)', 'Not linked to a record (1)', 'Sales orders (4)']) click(place);
  expect(onSpot.mock.calls).toEqual([[{ portal: 'crm', module: '' }], [{ portal: 'crm', module: 'none' }], [{ portal: 'crm', module: 'sales-orders' }]]);
});

test('the open place is marked, and no folder with it', () => {
  setup({}, 'd1', { portal: 'crm', module: 'sales-orders' });
  expect(document.querySelectorAll('.Mui-selected')).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Sales orders (4)' })).toHaveClass('Mui-selected');
});

test('without files of other portals there is no such list', () => {
  mockApi({});
  show(<FolderTree folders={{ ...folders, portals: [] }} value="" spot={{ portal: '', module: '' }} onPick={vi.fn()} onSpot={vi.fn()} onChanged={vi.fn()} />);
  expect(screen.queryByText('Other portals')).toBeNull();
});

test('creates a folder in the open one', async () => {
  const { api, onChanged } = setup({ [`POST ${LIB}/folders`]: { status: 422, body: { error: 'Check the name.', fields: { name: 'There is one already.' } } } }, 'd1');
  click('New folder');
  click('Create');
  expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
  type(/^Name/, ' Photos ');
  click('Create');
  expect(await screen.findByText('There is one already.')).toBeInTheDocument();
  api.set(`POST ${LIB}/folders`, { status: 422, body: { error: 'Too deep.', fields: { parent: 'Too deep' } } });
  click('Create');
  expect(await screen.findByText('Too deep.')).toBeInTheDocument();
  api.set(`POST ${LIB}/folders`, {});
  click('Create');
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(api.to(`POST ${LIB}/folders`).at(-1)!.body).toEqual({ name: 'Photos', parent: 'd1' });
});

test('a new folder goes to the top from a list that is no folder', async () => {
  setup({}, 'top');
  click('New folder');
  expect(screen.getByRole('combobox', { name: 'Inside' })).toHaveTextContent('No folder (top level)');
  click('Cancel');
  await closed();
});

test('renames and moves, but never into itself', async () => {
  const { api, onChanged } = setup({ [`PUT ${LIB}/folders/d1`]: {}, [`PUT ${LIB}/folders/d2`]: {} });
  await act('Marketing', 'Rename or move');
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Inside' }));
  expect(within(await screen.findByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual(['No folder (top level)', 'Legal']);
  fireEvent.click(screen.getByRole('option', { name: 'Legal' }));
  click('Save');
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(api.to(`PUT ${LIB}/folders/d1`)[0]!.body).toEqual({ name: 'Marketing', parent: 'd3' });
  await closed();
  await act('Banners', 'Rename or move');
  await pick('Inside', 'No folder (top level)');
  click('Save');
  await waitFor(() => expect(api.to(`PUT ${LIB}/folders/d2`)[0]!.body).toEqual({ name: 'Banners', parent: null }));
});

test('a folder inside, a closed menu and deleting', async () => {
  const { api, onPick, onChanged } = setup({ [`DELETE ${LIB}/folders/d2`]: { status: 404, body: { error: 'It is gone.' } }, [`DELETE ${LIB}/folders/d1`]: { moved: 2 } });
  click('Actions for Marketing');
  fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  await act('Marketing', 'New folder inside');
  expect(screen.getByRole('combobox', { name: 'Inside' })).toHaveTextContent('Marketing');
  click('Cancel');
  await closed();
  await act('Banners', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await closed();
  expect(api.calls).toHaveLength(0);
  await act('Banners', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete folder' }));
  expect(await screen.findByText('It is gone.')).toBeInTheDocument();
  api.set(`DELETE ${LIB}/folders/d2`, { moved: 1 });
  await closed();
  await act('Banners', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete folder' }));
  await waitFor(() => expect(onPick).toHaveBeenLastCalledWith('d1'));
  await closed();
  await act('Marketing', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete folder' }));
  await waitFor(() => expect(onPick).toHaveBeenLastCalledWith(''));
  expect(onChanged).toHaveBeenCalledTimes(2);
});
