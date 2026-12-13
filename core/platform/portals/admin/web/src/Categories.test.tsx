import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Categories, toNodes } from './Categories.tsx';
import { ADMIN, M, member, owner } from './fixtures.ts';

const arts = record({ name: 'Arts', level: 'super', slug: 'arts', sortOrder: 1, active: true }, { id: 'c1', version: 4 });
const pottery = record({ name: 'Pottery', level: 'category', parent: 'c1', slug: 'pottery', sortOrder: 0, active: true }, { id: 'c2' });
const wheel = record({ name: 'Wheel', level: 'sub', parent: 'c2', slug: 'wheel', sortOrder: 0, active: false }, { id: 'c3' });
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const page = (session = owner) => renderPage(<Categories title="Categories" />, { session });

describe('Categories', () => {
  it('builds the tree from parent refs', () => {
    expect(toNodes([arts, wheel]).map((n) => [n.id, n.parentId, n.subtitle, n.badge])).toEqual([
      ['c1', null, 'Super category', undefined],
      ['c3', 'c2', 'Sub-category', 'Hidden'],
    ]);
  });

  it('shows an empty tree', async () => {
    mockApi({ [`GET ${M}/categories`]: pageOf([]) });
    page();
    expect(await screen.findByText('No categories yet. Add a super category to start.')).toBeInTheDocument();
  });

  it('checks the fields and adds a category under a super category', async () => {
    const api = mockApi({ [`GET ${M}/categories`]: pageOf([arts]), [`POST ${ADMIN}/categories`]: pottery });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Add under Arts' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Under Arts')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'P');
    await userEvent.clear(within(dialog).getByLabelText('Order'));
    await userEvent.type(within(dialog).getByLabelText('Order'), '1.5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Name must be at least 2 characters')).toBeInTheDocument();
    expect(within(dialog).getByText('Use a whole number from 0 to 9999')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'ottery');
    await userEvent.clear(within(dialog).getByLabelText('Order'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await screen.findByRole('treeitem', { name: 'Arts' });
    expect(api.to(`POST ${ADMIN}/categories`)[0]?.body).toEqual({
      values: { name: 'Pottery', description: '', icon: '', sortOrder: 0, active: true, image: null, level: 'category', parent: 'c1' },
    });
  });

  it('shows a sibling clash from the server under the name', async () => {
    mockApi({
      [`GET ${M}/categories`]: pageOf([arts]),
      [`POST ${ADMIN}/categories`]: { status: 422, body: { error: 'Some fields need attention', fields: { name: 'A sibling with that name already exists' } } },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Add at top' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Arts');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('A sibling with that name already exists')).toBeInTheDocument();
  });

  it('stops at the third level', async () => {
    mockApi({ [`GET ${M}/categories`]: pageOf([arts, pottery, wheel]) });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Add under Wheel' }));
    expect(screen.getByText('A sub-category is the last level: it cannot have children.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deletes a branch with what is under it', async () => {
    const api = mockApi({ [`GET ${M}/categories`]: pageOf([arts, pottery, wheel]), [`DELETE ${ADMIN}/categories/c1`]: { deleted: 3 } });
    page();
    await userEvent.click(await screen.findByRole('treeitem', { name: 'Arts' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Delete “Arts” and the 2 under it? You can restore them from the deleted records.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await screen.findByRole('treeitem', { name: 'Arts' });
    expect(api.to(`DELETE ${ADMIN}/categories/c1`)[0]?.query.get('version')).toBe('4');
  });

  it('lets members look without adding', async () => {
    mockApi({ [`GET ${M}/categories`]: pageOf([arts]) });
    page(member);
    expect(await screen.findByRole('treeitem', { name: 'Arts' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add under Arts' })).not.toBeInTheDocument();
  });
});
