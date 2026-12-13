import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ADMIN, M, member, owner } from './fixtures.ts';
import { Roles } from './Roles.tsx';

const finance = record({ name: 'Finance team', key: 'finance', status: 'active', permissions: '{"finance":"manage","crm":"view"}', permissionCount: 2 }, { id: 'r1', version: 3 });
const ownerRole = record({ name: 'Owner', key: 'owner', status: 'active', system: true, permissions: '{}', permissionCount: 0 }, { id: 'r0' });
const page = (session = owner) => renderPage(<Roles title="Roles and permissions" />, { session });

describe('Roles and permissions', () => {
  it('shows the loading state, then an empty list', async () => {
    mockApi({ [`GET ${M}/roles`]: { items: [], total: 0, page: 1, pageSize: 100 } });
    page();
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(await screen.findByText('No roles yet. Add one to give a group of members the same access.')).toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    mockApi({ [`GET ${M}/roles`]: { status: 500, body: { error: 'Database is down' } } });
    page();
    expect(await screen.findByText('Database is down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the stored levels and saves a changed matrix', async () => {
    const api = mockApi({
      [`GET ${M}/roles`]: { items: [finance], total: 1, page: 1, pageSize: 100 },
      [`PUT ${ADMIN}/roles/r1/permissions`]: finance,
    });
    page();
    expect(await screen.findByRole('radio', { name: 'Finance: Manage' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'CRM: View' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'HR: No access' })).toBeChecked();
    const save = screen.getByRole('button', { name: 'Save permissions' });
    expect(save).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: 'HR: Edit' }));
    await userEvent.click(screen.getByRole('radio', { name: 'CRM: No access' }));
    await userEvent.click(save);
    expect(await screen.findByText('Permissions saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${ADMIN}/roles/r1/permissions`)[0]?.body).toEqual({ permissions: { finance: 'manage', hr: 'edit' }, version: 3 });
  });

  it('checks a new role and fills the key from the name', async () => {
    const api = mockApi({
      [`GET ${M}/roles`]: { items: [finance], total: 1, page: 1, pageSize: 100 },
      [`POST ${ADMIN}/roles`]: record({ name: 'Ops lead', key: 'ops-lead' }, { id: 'r2' }),
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New role' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add role' }));
    expect(await within(dialog).findByText('Name the role')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Ops Lead');
    expect(within(dialog).getByLabelText('Key')).toHaveValue('ops-lead');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add role' }));
    await screen.findByRole('button', { name: 'New role' });
    expect(api.to(`POST ${ADMIN}/roles`)[0]?.body).toEqual({ values: { name: 'Ops Lead', key: 'ops-lead', description: '', status: 'active' } });
  });

  it('keeps system roles and lets members only look', async () => {
    mockApi({ [`GET ${M}/roles`]: { items: [ownerRole], total: 1, page: 1, pageSize: 100 } });
    page(member);
    expect(await screen.findByText('Only organization owners and admins can change this. You can look but not edit.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New role' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'CRM: View' })).toBeDisabled();
  });

  it('deletes a role that is not a system role', async () => {
    const api = mockApi({
      [`GET ${M}/roles`]: { items: [finance, ownerRole], total: 2, page: 1, pageSize: 100 },
      [`DELETE ${ADMIN}/roles/r1`]: null,
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await screen.findByRole('button', { name: 'New role' });
    expect(api.to(`DELETE ${ADMIN}/roles/r1`)[0]?.query.get('version')).toBe('3');
    await userEvent.click(screen.getByRole('button', { name: /Owner/ }));
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });
});

describe('Roles and permissions, more cases', () => {
  const archived = record({ name: 'Old team', key: 'old', status: 'archived', description: 'Kept for history', permissions: '{"hr":"view"}', permissionCount: 1 }, { id: 'r3', version: 1 });
  const bare = record({ name: 'Bare', key: 'bare' }, { id: 'r4' });
  const listOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

  it('words the counts and shows an archived role', async () => {
    mockApi({ [`GET ${M}/roles`]: listOf([archived, bare]) });
    page();
    expect(await screen.findByText('1 portal · archived')).toBeInTheDocument();
    expect(screen.getByText('0 portals')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('Kept for history')).toBeInTheDocument();
  });

  it('keeps the saved levels while the list still has the old version', async () => {
    mockApi({ [`GET ${M}/roles`]: listOf([finance]), [`PUT ${ADMIN}/roles/r1/permissions`]: { ...finance, version: 4, values: { ...finance.values, permissions: '{"finance":"manage","crm":"view","hr":"edit"}' } } });
    page();
    await userEvent.click(await screen.findByRole('radio', { name: 'HR: Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save permissions' }));
    expect(await screen.findByText('Permissions saved.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'HR: Edit' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save permissions' })).toBeDisabled();
  });

  it('shows a failed save', async () => {
    mockApi({ [`GET ${M}/roles`]: listOf([finance]), [`PUT ${ADMIN}/roles/r1/permissions`]: { status: 409, body: { error: 'Someone else changed this role' } } });
    page();
    await userEvent.click(await screen.findByRole('radio', { name: 'HR: View' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save permissions' }));
    expect(await screen.findByText('Someone else changed this role')).toBeInTheDocument();
  });

  it('edits the details of a role', async () => {
    const api = mockApi({ [`GET ${M}/roles`]: listOf([finance]), [`PUT ${ADMIN}/roles/r1`]: finance });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Edit role')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Key')).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Name'), 's');
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Pays the bills');
    await userEvent.click(within(dialog).getByLabelText('Status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Archived' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`PUT ${ADMIN}/roles/r1`)[0]?.body).toEqual({
      values: { name: 'Finance teams', key: 'finance', description: 'Pays the bills', status: 'archived' },
      version: 3,
    });
  });

  it('keeps a key typed by hand, and cancels the dialogs', async () => {
    mockApi({ [`GET ${M}/roles`]: listOf([finance]) });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New role' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Key'), 'ops');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Operations');
    expect(within(dialog).getByLabelText('Key')).toHaveValue('ops');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Roles and permissions, taking access away', () => {
  it('sees a level set back to no access as a change', async () => {
    const api = mockApi({ [`GET ${M}/roles`]: { items: [finance], total: 1, page: 1, pageSize: 100 }, [`PUT ${ADMIN}/roles/r1/permissions`]: finance });
    page();
    await userEvent.click(await screen.findByRole('radio', { name: 'CRM: No access' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save permissions' }));
    await waitFor(() => expect(api.to(`PUT ${ADMIN}/roles/r1/permissions`)).toHaveLength(1));
    expect(api.to(`PUT ${ADMIN}/roles/r1/permissions`)[0]?.body).toEqual({ permissions: { finance: 'manage' }, version: 3 });
  });
});
