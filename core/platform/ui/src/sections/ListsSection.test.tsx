import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderPage } from '../testing.tsx';
import type { OrgList } from '../types.ts';
import { ListsSection } from './ListsSection.tsx';

const LISTS = '/api/o/acme/lists';
const types: OrgList = {
  id: 'lead-types', name: 'Lead types', description: 'Who a lead is.', version: 3, updatedAt: null, updatedBy: null,
  fields: [{ module: 'Leads', field: 'Type' }, { module: 'Templates', field: 'For' }],
  options: [
    { value: 'business', label: 'Business', hidden: false, builtIn: true, used: 0 },
    { value: 'clinic', label: 'Clinic', hidden: false, builtIn: false, used: 2 },
    { value: 'school', label: 'School', hidden: true, builtIn: false, used: 1 },
    { value: 'gym', label: 'Gym', hidden: false, builtIn: false, used: 0 },
  ],
};
const page = (reload = vi.fn()) => ({ reload, ...renderPage(<ListsSection title="Lists" />, { reload }) });
const edit = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Edit Lead types' }));
  return screen.getByRole('dialog', { name: 'Edit lead types' });
};

describe('ListsSection', () => {
  it('shows each list, where it is used and who changed it', async () => {
    mockApi({ [`GET ${LISTS}`]: { items: [types, { ...types, id: 'x', name: 'Sources', updatedAt: '2026-12-01T10:00:00Z', updatedBy: 'asha@acme.com' }] } });
    page();
    expect(await screen.findByText('Lead types')).toBeInTheDocument();
    expect(screen.getAllByText('Who a lead is. Used in Leads: Type, Templates: For.')).toHaveLength(2);
    expect(screen.getAllByText('School (hidden)')).toHaveLength(2);
    expect(screen.getAllByText(/by asha@acme\.com/)).toHaveLength(1);
  });

  it('renames, hides, adds and removes options, then reads the session again', async () => {
    const api = mockApi({ [`GET ${LISTS}`]: { items: [types] }, [`PUT ${LISTS}/lead-types`]: types });
    const { reload } = page();
    const dialog = await edit();
    expect(within(dialog).getByText('Used by 2 records')).toBeInTheDocument();
    expect(within(dialog).getByText('Used by 1 record')).toBeInTheDocument();
    // Built-in and used options stay; the unused one of their own may go.
    expect(within(dialog).queryByRole('button', { name: 'Remove Business' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Remove Clinic' })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Gym' }));
    const names = within(dialog).getAllByRole('textbox', { name: /Name/ });
    await userEvent.clear(names[0]!);
    await userEvent.type(names[0]!, 'Company');
    await userEvent.click(within(dialog).getAllByRole('switch', { name: 'Shown' })[1]!);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add an option' }));
    await userEvent.type(within(dialog).getAllByRole('textbox', { name: /Name/ })[3]!, 'Hotel');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Lead types saved')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(api.to(`PUT ${LISTS}/lead-types`)[0]!.body).toEqual({
      version: 3,
      options: [
        { value: 'business', label: 'Company', hidden: false }, { value: 'clinic', label: 'Clinic', hidden: true },
        { value: 'school', label: 'School', hidden: true }, { label: 'Hotel', hidden: false },
      ],
    });
    expect(api.to(`GET ${LISTS}`)).toHaveLength(2);
  });

  it('shows a problem under its option', async () => {
    mockApi({ [`GET ${LISTS}`]: { items: [types] }, [`PUT ${LISTS}/lead-types`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { 'options.1': 'That name is there twice.' } } } });
    page();
    const dialog = await edit();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('That name is there twice.')).toBeInTheDocument();
  });

  it('shows the newer list when someone saved it meanwhile, and saves over that', async () => {
    const current = { ...types, version: 4, options: [...types.options, { value: 'spa', label: 'Spa', hidden: false, builtIn: false, used: 0 }] };
    const api = mockApi({ [`GET ${LISTS}`]: { items: [types] }, [`PUT ${LISTS}/lead-types`]: { status: 409, body: { error: 'Someone changed this meanwhile.', current } } });
    page();
    const dialog = await edit();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Someone changed this meanwhile.')).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue('Spa')).toBeInTheDocument();
    api.set(`PUT ${LISTS}/lead-types`, current);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Lead types saved')).toBeInTheDocument();
    expect(api.to(`PUT ${LISTS}/lead-types`)[1]!.body).toMatchObject({ version: 4 });
  });

  it('says why the lists did not load, and tries again', async () => {
    const api = mockApi({ [`GET ${LISTS}`]: { status: 500, body: { error: 'The server had a problem.' } } });
    renderPage(<ListsSection title="Lists" />);
    expect(await screen.findByText('The server had a problem.')).toBeInTheDocument();
    api.set(`GET ${LISTS}`, { items: [types] });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    const dialog = await edit();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('saves without a session to read again', async () => {
    mockApi({ [`GET ${LISTS}`]: { items: [types] }, [`PUT ${LISTS}/lead-types`]: types });
    renderPage(<ListsSection title="Lists" />);
    const dialog = await edit();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Lead types saved')).toBeInTheDocument();
  });
});
