import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Contracts, ContractView, LOCKED } from './Contracts.tsx';
import { definition, LEGAL, lease, M, member, page } from './fixtures.ts';

const list = () => renderPage(<Contracts title="Contracts" />, { definition, session: member });
const view = (c = lease, onChanged = vi.fn()) => {
  renderPage(<ContractView contract={c} onClose={() => {}} onChanged={onChanged} />, { definition, session: member });
  return onChanged;
};

describe('Contracts', () => {
  it('lists contracts with their status', async () => {
    mockApi({ [`GET ${M}/contracts`]: page([lease]) });
    list();
    expect(await screen.findByText('Office lease')).toBeInTheDocument();
    expect(screen.getByText('Landlord LLP')).toBeInTheDocument();
  });

  it('checks a new contract and creates it for the signed-in owner', async () => {
    const api = mockApi({ [`GET ${M}/contracts`]: page([]), [`POST ${LEGAL}/contracts`]: lease });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New contract' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Who the contract is with')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Effective from'), '2026-05-01');
    await userEvent.type(within(dialog).getByLabelText('Effective to'), '2026-04-01');
    await userEvent.type(within(dialog).getByLabelText('Document link'), 'drive/x');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create contract' }));
    expect(await within(dialog).findByText('Title is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Effective to cannot be before effective from')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a link starting with https://')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Office lease');
    await userEvent.type(within(dialog).getByLabelText('Counterparty'), 'Landlord LLP');
    await userEvent.clear(within(dialog).getByLabelText('Effective to'));
    await userEvent.clear(within(dialog).getByLabelText('Document link'));
    await userEvent.type(within(dialog).getByLabelText('Value (₹)'), '120000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create contract' }));
    await waitFor(() => expect(api.to(`POST ${LEGAL}/contracts`)).toHaveLength(1));
    expect(api.to(`POST ${LEGAL}/contracts`)[0]?.body).toMatchObject({
      title: 'Office lease', counterparty: 'Landlord LLP', type: 'other', status: 'draft', value: 120000, startDate: '2026-05-01', endDate: '', owner: 'nisha@acme.com',
    });
  });

  it('edits an unsigned contract with its version', async () => {
    const api = mockApi({ [`PUT ${LEGAL}/contracts/c1`]: { ...lease, version: 3 } });
    const onChanged = view();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getAllByRole('dialog').at(-1)!;
    await userEvent.type(within(form).getByLabelText('Counterparty'), ' Pvt');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.to(`PUT ${LEGAL}/contracts/c1`)[0]?.body).toMatchObject({ counterparty: 'Landlord LLP Pvt', version: 2 });
  });

  it('locks a signed contract but still lets it be archived after a warning', async () => {
    const signed = record({ ...lease.values, status: 'active', signingStatus: 'signed' }, { id: 'c1', version: 3 });
    const api = mockApi({ [`POST ${LEGAL}/contracts/c1/archive`]: record({ ...signed.values, status: 'archived' }, { id: 'c1', version: 4 }) });
    const onChanged = view(signed);
    expect(screen.getByText(LOCKED)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sign' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    const confirm = screen.getAllByRole('dialog').at(-1)!;
    expect(within(confirm).getByText(/stays on record with its signatures/)).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.to(`POST ${LEGAL}/contracts/c1/archive`)[0]?.body).toEqual({ version: 3 });
    expect(await screen.findByRole('button', { name: 'Archive' })).toBeDisabled();
  });
});
