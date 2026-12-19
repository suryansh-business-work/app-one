import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ADMIN, definition, M, member, owner } from './fixtures.ts';
import { PartnerPeople } from './PartnerPeople.tsx';

const LIST = `GET ${M}/partners`;
const MEMBERS = `GET ${ADMIN}/members`;
const SAVE = `PUT ${ADMIN}/partners/p1/people`;
const people = [
  { name: 'Asha Rao', email: 'asha@acme.com', phone: '+91 98765 43210', role: 'Account manager' },
  { name: 'Nia', email: 'nia@labs.in', phone: '', role: '' },
  { name: 'Om', email: '', phone: '', role: '' },
];
const labs = record({ name: 'Labs', people: JSON.stringify(people) }, { id: 'p1', version: 3 });
const empty = record({ name: 'Mill' }, { id: 'p2' });
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const asha = { email: 'asha@acme.com', name: 'Asha Rao', role: 'member', status: 'active', jobTitle: null, photo: null, department: null, location: null };
const show = (session = owner) => renderPage(<PartnerPeople />, { definition, session });
const dialog = () => within(screen.getByRole('dialog'));

describe('The people of partners', () => {
  it('shows who signs in here, and invites the others', async () => {
    const api = mockApi({ [LIST]: pageOf([labs, empty]), [MEMBERS]: { items: [asha] }, [`POST ${ADMIN}/member-changes`]: {} });
    show();
    const table = within(await screen.findByRole('table', { name: 'People of Labs' }));
    expect(table.getByRole('link', { name: 'Open Asha Rao' })).toHaveAttribute('href', '/o/acme/members/asha%40acme.com');
    expect(table.getByText('No email yet')).toBeInTheDocument();
    expect(screen.getByText('Nobody is named yet.')).toBeInTheDocument();
    await userEvent.click(table.getByRole('button', { name: 'Invite Nia' }));
    expect(dialog().getByLabelText('Email')).toHaveValue('nia@labs.in');
    await userEvent.click(dialog().getByRole('combobox', { name: 'Portals' }));
    await userEvent.click(await screen.findByRole('option', { name: 'CRM' }));
    await userEvent.type(dialog().getByLabelText('Reason'), 'Works on our account');
    await userEvent.click(dialog().getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${ADMIN}/member-changes`)[0]?.body).toMatchObject({ action: 'invite', email: 'nia@labs.in', name: 'Nia', role: 'member', portals: ['crm'] });
  });

  it('changes the people of a partner, with errors under the fields', async () => {
    const api = mockApi({ [LIST]: pageOf([empty, labs]), [MEMBERS]: { items: [] }, [SAVE]: { status: 422, body: { error: 'Some fields need attention', fields: { 'people.3.phone': 'Enter a phone number' } } } });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Change people: Labs' }));
    await userEvent.click(dialog().getByRole('button', { name: 'Add a person' }));
    await userEvent.type(dialog().getAllByLabelText('Email')[3]!, 'ravi');
    await userEvent.click(dialog().getByRole('button', { name: 'Save people' }));
    expect(await dialog().findByText('Enter a name')).toBeInTheDocument();
    expect(dialog().getByText('Enter an email address like name@example.com')).toBeInTheDocument();
    expect(api.to(SAVE)).toHaveLength(0);
    await userEvent.type(dialog().getAllByLabelText('Name')[3]!, 'Ravi');
    await userEvent.type(dialog().getAllByLabelText('Email')[3]!, '@Labs.in');
    await userEvent.click(dialog().getByRole('button', { name: 'Save people' }));
    expect(await dialog().findByText('Enter a phone number')).toBeInTheDocument();
    api.set(SAVE, labs);
    await userEvent.click(dialog().getByRole('button', { name: 'Save people' }));
    expect(await screen.findByText('People saved.')).toBeInTheDocument();
    expect(api.to(SAVE)[1]?.body).toEqual({ people: [...people, { name: 'Ravi', email: 'ravi@labs.in', phone: '', role: '' }], version: 3 });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('only shows them to a plain member', async () => {
    mockApi({ [LIST]: pageOf([labs]), [MEMBERS]: { items: [] } });
    show(member);
    const table = within(await screen.findByRole('table', { name: 'People of Labs' }));
    expect(table.getAllByText('No')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /^(Invite|Change people)/ })).not.toBeInTheDocument();
  });

  it('shows no partners, and loads again after a failure', async () => {
    const api = mockApi({ [LIST]: pageOf([]), [MEMBERS]: { status: 500, body: { error: 'Members are down' } } });
    show();
    expect(await screen.findByText('Members are down')).toBeInTheDocument();
    api.set(MEMBERS, { items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No partners yet. Add a company first.')).toBeInTheDocument();
  });
});
