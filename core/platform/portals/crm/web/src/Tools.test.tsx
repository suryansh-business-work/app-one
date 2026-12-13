import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { normalise, parseCsv } from './csv.ts';
import { EmailVerifier, emailsFromCsv } from './EmailVerifier.tsx';
import { CRM, definition, M, member, pick } from './fixtures.ts';
import { autoMatch, IMPORT_FIELDS, Import, mapRows } from './Import.tsx';
import { MoveLeads } from './MoveLeads.tsx';

const csv = (text: string, name = 'leads.csv') => new File([text], name, { type: 'text/csv' });

describe('CSV helpers', () => {
  it('reads quoted cells, escaped quotes, CRLF and blank lines', () => {
    expect(parseCsv('﻿name,notes\r\n"Blue, Cafe","Said ""hi"""\r\n\r\nGreen,\n')).toEqual([['name', 'notes'], ['Blue, Cafe', 'Said "hi"'], ['Green', '']]);
    expect(normalise('Lead Type')).toBe('leadtype');
  });

  it('finds the email column and refuses files without one', () => {
    expect(emailsFromCsv('Name,E-mail\nA,A@x.com\nB,a@x.com\nC,')).toEqual({ emails: ['a@x.com'], error: null });
    expect(emailsFromCsv('name\nA').error).toBe('No email column found. Name a column "email".');
  });

  it('matches columns to fields by key or label', () => {
    const headers = ['Full name', 'Lead type', 'E mail', 'name', 'Seats'];
    const m = autoMatch(headers, [...IMPORT_FIELDS, { key: 'custom.seats', label: 'Seats' }]);
    expect(m).toMatchObject({ name: 'name', leadType: 'Lead type', 'custom.seats': 'Seats' });
    expect(m.email).toBe('E mail');
    expect(m.company).toBeUndefined();
    expect(mapRows([['Blue', 'x', 'y', 'Blue Cafe', ' 40 ']], headers, { name: 'name', 'custom.seats': 'Seats', email: '' })).toEqual([{ name: 'Blue Cafe', 'custom.seats': '40' }]);
  });
});

describe('Email verifier', () => {
  const ok = record({ email: 'sales@acme.com', status: 'risky', roleAccount: true, hasMailServer: true, suggestion: null }, { id: 'e1' });

  it('checks the address before asking the server', async () => {
    const api = mockApi({ [`GET ${M}/email-checks`]: { items: [], total: 0 } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    expect(await screen.findByText('No emails checked yet. Check one above or upload a CSV.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText('Enter an email address')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/verify`)).toHaveLength(0);
  });

  it('shows what the check found', async () => {
    const api = mockApi({ [`GET ${M}/email-checks`]: { items: [ok], total: 1 }, [`POST ${CRM}/tools/verify`]: { results: [ok] } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email'), ' Sales@Acme.com ');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    const result = await screen.findByLabelText('Result');
    expect(within(result).getByText('Risky')).toBeInTheDocument();
    expect(within(result).getByText('Role address (like info@)')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/verify`)[0]?.body).toEqual({ emails: ['Sales@Acme.com'], origin: 'single' });
  });

  it('checks a CSV in batches', async () => {
    const api = mockApi({ [`GET ${M}/email-checks`]: { items: [], total: 0 }, [`POST ${CRM}/tools/verify`]: { results: [] } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    const emails = Array.from({ length: 250 }, (_, i) => `p${i}@acme.com`);
    fireEvent.change(await screen.findByLabelText('CSV file'), { target: { files: [csv(`email\n${emails.join('\n')}`)] } });
    expect(await screen.findByText('Checked 250 of 250.')).toBeInTheDocument();
    const calls = api.to(`POST ${CRM}/tools/verify`).map((c) => c.body as { emails: string[]; origin: string });
    expect(calls.map((c) => c.emails.length)).toEqual([200, 50]);
    expect(calls[0]?.origin).toBe('bulk');
  });
});

describe('Move leads', () => {
  const leads = [record({ name: 'Blue Cafe', leadType: 'business' }, { id: 'l1' }), record({ name: 'Red Hall', leadType: 'business' }, { id: 'l2' })];

  it('needs a lead and a different type', async () => {
    const api = mockApi({ [`GET ${M}/leads`]: { items: leads, total: 2 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    await screen.findByText('Blue Cafe');
    expect(api.calls[0]?.query.get('f.leadType')).toBe('business');
    await userEvent.click(screen.getByRole('button', { name: 'Move 0 leads' }));
    expect(screen.getByText('Pick at least one lead to move.')).toBeInTheDocument();
    expect(screen.getByText('Pick the lead type to move them to.')).toBeInTheDocument();
    await pick('To', 'Business');
    await userEvent.click(screen.getByText('Blue Cafe'));
    await userEvent.click(screen.getByRole('button', { name: 'Move 1 leads' }));
    expect(screen.getByText('Pick a different lead type to move the leads to.')).toBeInTheDocument();
  });

  it('moves the picked leads and shows how it went', async () => {
    const api = mockApi({
      [`GET ${M}/leads`]: { items: leads, total: 2 },
      [`POST ${CRM}/tools/move`]: { to: 'partner', moved: 1, skipped: 0, failed: 1, rows: [
        { id: 'l1', name: 'Blue Cafe', outcome: 'moved', reason: '', carried: ['Seats'] },
        { id: 'l2', name: 'Red Hall', outcome: 'failed', reason: 'Not found among the leads.', carried: [] },
      ] },
    });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    await screen.findByText('Blue Cafe');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pick all' }));
    await pick('To', 'Partner');
    await userEvent.type(screen.getByLabelText('Reason (optional)'), 'They resell');
    await userEvent.click(screen.getByRole('button', { name: 'Move 2 leads' }));
    const dialog = screen.getByRole('dialog', { name: 'Move 2 leads?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    expect(await screen.findByText('1 moved, 0 skipped, 1 failed.')).toBeInTheDocument();
    expect(screen.getByText('Blue Cafe · kept in notes: Seats')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/move`)[0]?.body).toEqual({ ids: ['l1', 'l2'], to: 'partner', reason: 'They resell' });
  });
});

describe('Import leads', () => {
  const fields = { fields: [{ key: 'seats', label: 'Seats', kind: 'number', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true }], revision: 1, leadTypes: [], canManage: false };

  it('maps the columns and imports the rows', async () => {
    const api = mockApi({
      [`GET ${CRM}/settings/fields`]: fields,
      [`POST ${CRM}/tools/import`]: { inserted: 1, failed: 1, total: 2, errors: [{ row: 3, message: 'Phone number 9876543210 already belongs to the lead "Blue Cafe". Row skipped.' }] },
    });
    renderPage(<Import title="Import leads" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('CSV file'), { target: { files: [csv('Name,Phone,Seats,Ignored\nGreen,99887 76655,12,x\nBlue,9876543210,,y')] } });
    expect(await screen.findByText('Match columns · leads.csv · 2 rows')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Name (required)' })).toHaveTextContent('Name');
    await userEvent.click(screen.getByRole('button', { name: 'Import 2 rows' }));
    expect(await screen.findByText('Imported 1 of 2 rows')).toBeInTheDocument();
    expect(screen.getByText(/Row skipped\./)).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/import`)[0]?.body).toEqual({ rows: [
      { name: 'Green', phone: '99887 76655', 'custom.seats': '12' },
      { name: 'Blue', phone: '9876543210', 'custom.seats': '' },
    ] });
  });

  it('refuses an empty file and a file without a name column', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/fields`]: fields });
    renderPage(<Import title="Import leads" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('CSV file'), { target: { files: [csv('name\n')] } });
    expect(await screen.findByText('The file has no rows to import.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [csv('Company\nBlue')] } });
    await userEvent.click(await screen.findByRole('button', { name: 'Import 1 rows' }));
    expect(screen.getByText('Match the Name field to a column.')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/import`)).toHaveLength(0);
  });
});
