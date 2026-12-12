import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { definition, grievance, LEGAL, M, member, owner, page } from './fixtures.ts';
import { GrievanceDetail, GrievanceForm, Grievances } from './Grievances.tsx';
import { phoneOk } from './schemas.ts';

describe('Grievances', () => {
  it('accepts phone numbers of 7 to 15 digits', () => {
    expect(phoneOk('+91 98765-43210')).toBe(true);
    expect(phoneOk('12345')).toBe(false);
    expect(phoneOk('98765abc')).toBe(false);
  });

  it('lists tickets by status', async () => {
    mockApi({ [`GET ${M}/grievances`]: page([grievance]) });
    renderPage(<Grievances title="Grievances" />, { definition, session: member });
    expect(await screen.findByText('Refund')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All tickets' })).toBeInTheDocument();
  });

  it('checks a grievance like the public form and logs it', async () => {
    const onSaved = vi.fn();
    const api = mockApi({ [`POST ${LEGAL}/grievances`]: grievance });
    renderPage(<GrievanceForm onClose={() => {}} onSaved={onSaved} />, { definition, session: member });
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log grievance' }));
    expect(await within(dialog).findByText('Name is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Email is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Subject is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Please describe your grievance')).toBeInTheDocument();
    // By email, the phone may be left out; otherwise it is required.
    expect(within(dialog).queryByText('Phone is required')).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Ravi');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'ravi@x.com');
    await userEvent.type(within(dialog).getByLabelText('Phone'), '123');
    await userEvent.type(within(dialog).getByLabelText('Subject'), 'Refund');
    await userEvent.type(within(dialog).getByLabelText('Description'), 'No refund yet');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log grievance' }));
    expect(await within(dialog).findByText('Enter a valid phone number')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Phone'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log grievance' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(grievance));
    expect(api.to(`POST ${LEGAL}/grievances`)[0]?.body).toMatchObject({ name: 'Ravi', email: 'ravi@x.com', phone: '', subject: 'Refund', raisedVia: 'email' });
  });

  it('lets an owner close a grievance with its resolution', async () => {
    const closed = record({ ...grievance.values, status: 'resolved', resolution: 'Refunded', handledBy: 'boss@acme.com', resolvedAt: '2026-12-01T10:00:00Z' }, { id: 'g1', version: 2 });
    const api = mockApi({ [`POST ${LEGAL}/grievances/g1/status`]: closed });
    const onChanged = vi.fn();
    renderPage(<GrievanceDetail grievance={grievance} onClose={() => {}} onChanged={onChanged} />, { definition, session: owner });
    await userEvent.click(screen.getByRole('button', { name: 'Update status' }));
    const form = screen.getAllByRole('dialog').at(-1)!;
    await userEvent.click(within(form).getByLabelText('Status'));
    await userEvent.click(await screen.findByRole('option', { name: 'Resolved' }));
    await userEvent.type(within(form).getByLabelText('Resolution'), 'Refunded');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(closed));
    expect(api.to(`POST ${LEGAL}/grievances/g1/status`)[0]?.body).toEqual({ status: 'resolved', resolution: 'Refunded', version: 1 });
    expect(await screen.findByText('boss@acme.com')).toBeInTheDocument();
  });

  it('does not let a member change the status', () => {
    mockApi({});
    renderPage(<GrievanceDetail grievance={grievance} onClose={() => {}} onChanged={() => {}} />, { definition, session: member });
    expect(screen.queryByRole('button', { name: 'Update status' })).not.toBeInTheDocument();
    expect(screen.getByText("Only owners and admins can change a grievance's status.")).toBeInTheDocument();
  });
});
