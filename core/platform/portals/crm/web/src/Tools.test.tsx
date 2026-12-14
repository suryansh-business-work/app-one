import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { normalise, parseCsv } from './csv.ts';
import { emailsFromCsv } from './EmailVerifier.tsx';
import { CRM, definition, member } from './fixtures.ts';
import { autoMatch, IMPORT_FIELDS, Import, mapRows } from './Import.tsx';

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
