import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { definition, LEGAL, member, owner } from './fixtures.ts';
import { GrievanceOfficer } from './GrievanceOfficer.tsx';

const PATH = `${LEGAL}/grievance-officer`;
const officer = record({ name: 'Meera Iyer', email: 'officer@acme.com', phone: '+91 98765 43210', address: '1 MG Road' }, { id: 'o1', version: 2 });
const show = (session = owner) => renderPage(<GrievanceOfficer title="Grievance officer" />, { definition, session });

describe('Grievance officer', () => {
  it('shows the loading state, then the published officer', async () => {
    mockApi({ [`GET ${PATH}`]: { officer } });
    show();
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Meera Iyer')).toBeInTheDocument();
  });

  it('warns when nobody is published and checks what will be', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { officer: null }, [`PUT ${PATH}`]: { officer } });
    show();
    expect(await screen.findByText('No grievance officer is published yet.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Phone'), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.getByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid phone number')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Name'), 'Meera Iyer');
    await userEvent.type(screen.getByLabelText('Email'), 'officer@acme.com');
    await userEvent.type(screen.getByLabelText('Phone'), '34567890');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Grievance officer saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)[0]?.body).toEqual({ name: 'Meera Iyer', email: 'officer@acme.com', phone: '1234567890', address: '' });
  });

  it('saves over the current officer with its version', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { officer }, [`PUT ${PATH}`]: { officer } });
    show();
    await screen.findByDisplayValue('Meera Iyer');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${PATH}`)).toHaveLength(1));
    expect(api.to(`PUT ${PATH}`)[0]?.body).toMatchObject({ version: 2 });
  });

  it('is read-only for members', async () => {
    mockApi({ [`GET ${PATH}`]: { officer } });
    show(member);
    expect(await screen.findByDisplayValue('Meera Iyer')).toBeDisabled();
    expect(screen.getByText('Only owners and admins can change the grievance officer.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Something broke' } } });
    show();
    expect(await screen.findByText('Something broke')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the server’s refusal, with its field errors when it names any', async () => {
    const api = mockApi({
      [`GET ${PATH}`]: { officer },
      [`PUT ${PATH}`]: { status: 422, body: { error: 'Check the highlighted fields', fields: { email: 'This email is already taken' } } },
    });
    show();
    await screen.findByDisplayValue('Meera Iyer');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Check the highlighted fields')).toBeInTheDocument();
    expect(screen.getByText('This email is already taken')).toBeInTheDocument();
    api.set(`PUT ${PATH}`, { status: 409, body: { error: 'Someone else saved first' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone else saved first')).toBeInTheDocument();
    expect(screen.queryByText('This email is already taken')).not.toBeInTheDocument();
  });
});
