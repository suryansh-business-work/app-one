import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CRM, definition, member } from '../../fixtures.ts';
import { type ImportField, ImportPage, mappedRows } from './ImportPage.tsx';

const fields: ImportField[] = [
  { key: 'name', label: 'Name', required: true, aliases: [] },
  { key: 'phone', label: 'Phone', required: false, aliases: ['mobile'] },
];
const base = { [`GET ${CRM}/leads/import-fields`]: { fields, maxRows: 2000 } };
const INSPECT = 'POST /api/o/acme/sheets/inspect';

const upload = async (name = 'leads.csv') => {
  const input = await screen.findByLabelText('Lead file');
  fireEvent.change(input, { target: { files: [new File(['x'], name)] } });
};

describe('Import from a file, more', () => {
  it('fills a missing cell with nothing', () => {
    expect(mappedRows({ sheet: 'S', headers: ['Name', 'Phone'], rows: [['Blue']], total: 1, truncated: false }, { 0: 'name', 1: 'phone' })).toEqual([{ name: 'Blue', phone: '' }]);
  });

  it('shows why the fields could not load', async () => {
    mockApi({ [`GET ${CRM}/leads/import-fields`]: { status: 500, body: { error: 'Import is down' } } });
    renderPage(<ImportPage title="Import" />, { session: member, definition });
    expect(await screen.findByText('Import is down')).toBeInTheDocument();
  });

  it('ignores an empty pick, and explains files it cannot read', async () => {
    const api = mockApi({ ...base, [INSPECT]: new Response('not json', { status: 500 }) });
    renderPage(<ImportPage title="Import" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('Lead file'), { target: { files: [] } });
    expect(api.to(INSPECT)).toHaveLength(0);
    await upload();
    expect(await screen.findByText('The file could not be read.')).toBeInTheDocument();
    api.set(INSPECT, { status: 400, body: { error: 'Too big' } });
    await upload();
    expect(await screen.findByText('Too big')).toBeInTheDocument();
    api.set(INSPECT, { sheet: 'Sheet1', headers: ['Name'], rows: [], total: 0, truncated: false });
    await upload();
    expect(await screen.findByText('The file has no rows to import.')).toBeInTheDocument();
  });

  it('names blank columns, goes back, shows a failed import, then imports and starts again', async () => {
    const api = mockApi({
      ...base,
      [INSPECT]: { sheet: 'Sheet1', headers: ['Name', ''], rows: [['Blue Cafe']], total: 5000, truncated: true },
      [`POST ${CRM}/leads/import`]: { status: 500, body: { error: 'Import failed on our side' } },
    });
    renderPage(<ImportPage title="Import" />, { session: member, definition });
    await upload();
    expect(await screen.findByText('1 rows in “Sheet1”. Only the first rows were read.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Column matches' });
    expect(within(table).getByText('Column 2')).toBeInTheDocument();
    expect(within(table).getByRole('combobox', { name: 'Field for column 2' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/Step 1 of 3/)).toBeInTheDocument();
    await upload();
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('Import failed on our side')).toBeInTheDocument();

    api.set(`POST ${CRM}/leads/import`, { inserted: 0, failed: 1, errors: [{ row: 2, message: 'Name is required' }], ids: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('Imported 0 leads. 1 rows failed.')).toBeInTheDocument();
    expect(screen.getByText('Imported 0 leads. 1 rows failed.').closest('.MuiAlert-root')).toHaveClass('MuiAlert-colorError');
    fireEvent.click(screen.getByRole('button', { name: 'Import another' }));
    expect(await screen.findByLabelText('Lead file')).toBeInTheDocument();
  });
});

describe('Fill with AI, more', () => {
  it('labels grid columns without an import field by key, shows a failed read and create, and starts again', async () => {
    const api = mockApi({
      ...base,
      [`POST ${CRM}/leads/parse`]: { status: 500, body: { error: 'The AI is busy' } },
      [`POST ${CRM}/leads/import`]: { status: 500, body: { error: 'Could not create' } },
    });
    renderPage(<ImportPage title="Import" />, { session: member, definition, path: '/?selectedtab=ai' });
    fireEvent.change(await screen.findByLabelText('Paste text'), { target: { value: 'Blue Cafe in Pune' } });
    fireEvent.click(screen.getByRole('button', { name: 'Read with AI' }));
    expect(await screen.findByText('The AI is busy')).toBeInTheDocument();

    api.set(`POST ${CRM}/leads/parse`, { records: [{ name: 'Blue Cafe', city: 'Pune' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Read with AI' }));
    const grid = await screen.findByRole('table', { name: 'AI rows' });
    expect(within(grid).getByRole('columnheader', { name: 'city' })).toBeInTheDocument();
    expect(within(grid).getByLabelText('city 1')).toHaveValue('Pune');
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 leads' }));
    expect(await screen.findByText('Could not create')).toBeInTheDocument();

    api.set(`POST ${CRM}/leads/import`, { inserted: 1, failed: 0, errors: [], ids: ['l1'] });
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 leads' }));
    expect(await screen.findByText('Imported 1 leads. 0 rows failed.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import another' }));
    expect(screen.getByLabelText('Paste text')).toHaveValue('');
    expect(screen.queryByRole('table', { name: 'AI rows' })).not.toBeInTheDocument();
  });
});
