import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { deals } from '../test/fixtures.ts';
import { mockApi, renderPage } from '../testing.tsx';
import type { Module } from '../types.ts';
import { ChangeLogButton, ChangeLogDrawer, type RecordChange } from './ChangeLog.tsx';

const module: Module = { ...deals, fields: [...deals.fields, { key: 'owner', label: 'Owner', type: 'ref', module: 'people' }, { key: 'pin', label: 'Pin', type: 'text' }, { key: 'tags', label: 'Tags', type: 'tags' }] };
const change = (extra: Partial<RecordChange>): RecordChange => ({ id: 'c1', record: 'r1', title: 'Big deal', action: 'updated', by: 'asha@acme.com', at: '2026-12-02T10:00:00Z', fields: [], ...extra });
const LOG = 'GET /api/o/acme/changes/deals';

it('shows who changed what in the records of the list, and narrows it down', async () => {
  const user = userEvent.setup();
  const api = mockApi({
    [LOG]: {
      items: [
        change({ fields: [
          { field: 'stage', old: 'new', new: 'won' }, { field: 'owner', old: null, new: 'p1' }, { field: 'pin', hidden: true },
          { field: 'tags', old: [], new: ['a'] }, { field: 'gone', old: '', new: 'kept' },
        ] }),
        change({ id: 'c2', action: 'deleted', title: '' }),
      ],
      total: 60, page: 1, pageSize: 25,
    },
  });
  renderPage(<ChangeLogButton module={module} view="q=big&f.stage=new&sort=name&dir=asc&page=4&pageSize=50" />);
  await user.click(screen.getByRole('button', { name: 'Change log' }));
  const drawer = await screen.findByRole('dialog', { name: /Change log/ });
  const [first, second] = within(await within(drawer).findByRole('list', { name: 'Changes' })).getAllByRole('listitem');
  expect(first).toHaveTextContent(/ChangedBig deal.*by asha@acme.com/);
  const value = (label: string) => within(first!).getByText(label).nextElementSibling;
  expect(value('Stage')).toHaveTextContent('New →became Won');
  expect(value('Owner')).toHaveTextContent('empty →became a record');
  expect(value('Pin')).toHaveTextContent('Changed. The values are private.');
  expect(value('Tags')).toHaveTextContent('empty →became a');
  expect(value('gone')).toHaveTextContent('empty →became kept');
  expect(second).toHaveTextContent(/DeletedDeal/);
  expect(Object.fromEntries(api.to(LOG)[0]!.query)).toEqual({ q: 'big', 'f.stage': 'new', page: '1' });

  await user.click(within(drawer).getByRole('button', { name: 'Go to page 2' }));
  await waitFor(() => expect(api.to(LOG).at(-1)!.query.get('page')).toBe('2'));
  await user.click(within(drawer).getByRole('combobox', { name: 'What happened' }));
  await user.click(await screen.findByRole('option', { name: 'Restored' }));
  await user.click(within(drawer).getByRole('combobox', { name: 'Field' }));
  await user.click(await screen.findByRole('option', { name: 'Stage' }));
  await user.type(within(drawer).getByRole('textbox', { name: 'Who' }), 'asha');
  await waitFor(() => expect(Object.fromEntries(api.to(LOG).at(-1)!.query)).toEqual({ q: 'big', 'f.stage': 'new', by: 'asha', field: 'stage', action: 'restored', page: '1' }));
  await user.click(within(drawer).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

it('shows one record\'s changes, an empty log, and a log that could not be read', async () => {
  const api = mockApi({ [LOG]: { items: [], total: 0, page: 1, pageSize: 25 } });
  const view = renderPage(<ChangeLogDrawer module={module} record="r1" onClose={() => undefined} />);
  expect(await screen.findByText('No changes here. The log keeps a year.')).toBeInTheDocument();
  expect(api.to(LOG)[0]!.query.get('record')).toBe('r1');
  view.unmount();
  mockApi({ [LOG]: { status: 500, body: { error: 'The log is down' } } });
  renderPage(<ChangeLogDrawer module={module} onClose={() => undefined} />);
  expect(await screen.findByText('The log is down')).toBeInTheDocument();
});
