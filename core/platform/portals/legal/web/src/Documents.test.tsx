import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DocumentDetail, Documents, LOCKED } from './Documents.tsx';
import { definition, LEGAL, M, member, nda, page, signedNda } from './fixtures.ts';
import { categoryOfType } from './schemas.ts';

const list = () => renderPage(<Documents title="Documents" />, { definition, session: member });
const detail = (doc = nda) => renderPage(<DocumentDetail document={doc} onClose={() => {}} onChanged={() => {}} />, { definition, session: member });
const version = record({ title: 'Vendor NDA', document: 'd1', versionNo: 1, content: 'Old secrets.', editedBy: 'boss@acme.com' }, { id: 'v1' });

describe('Documents', () => {
  it('files a known type under its group', () => {
    expect(categoryOfType('Privacy Policy')).toBe('website');
    expect(categoryOfType('Offer Letter')).toBe('employment');
    expect(categoryOfType('Something else')).toBeUndefined();
  });

  it('lists documents and says so when there are none', async () => {
    mockApi({ [`GET ${M}/documents`]: page([]) });
    list();
    expect(await screen.findByText('No documents yet. Create the first one.')).toBeInTheDocument();
  });

  it('shows the error of a list that failed to load', async () => {
    mockApi({ [`GET ${M}/documents`]: { status: 500, body: { error: 'The database is down' } } });
    list();
    expect(await screen.findByText('The database is down')).toBeInTheDocument();
  });

  it('checks a new document and creates it with its type and category', async () => {
    const api = mockApi({
      [`GET ${M}/documents`]: page([]),
      [`POST ${LEGAL}/documents`]: nda,
      [`GET ${LEGAL}/documents/d1/versions`]: { items: [] },
    });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New document' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create document' }));
    expect(await within(dialog).findByText('Document name is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Document type is required')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Document name'), 'Vendor NDA');
    await userEvent.type(within(dialog).getByLabelText('Document type'), 'Offer Letter');
    await userEvent.type(within(dialog).getByLabelText('Content'), 'Both sides keep secrets.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create document' }));
    expect(await screen.findByText('No edits yet — this is the original version.')).toBeInTheDocument();
    expect(api.to(`POST ${LEGAL}/documents`)[0]?.body).toEqual({
      title: 'Vendor NDA', documentType: 'Offer Letter', category: 'employment', description: '', content: 'Both sides keep secrets.',
    });
  });

  it('shows the update history and saves an edit with its version', async () => {
    const api = mockApi({
      [`GET ${LEGAL}/documents/d1/versions`]: { items: [version] },
      [`PUT ${LEGAL}/documents/d1`]: { ...nda, version: 5 },
    });
    detail();
    expect(await screen.findByText('Old secrets.')).toBeInTheDocument();
    expect(screen.getByText(/replaced .* by boss@acme.com/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getAllByRole('dialog').at(-1)!;
    const name = within(form).getByLabelText('Document name');
    await userEvent.clear(name);
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText('Title is required')).toBeInTheDocument();
    await userEvent.type(name, 'Vendor NDA v2');
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Edit' });
    expect(api.to(`PUT ${LEGAL}/documents/d1`)[0]?.body).toMatchObject({ title: 'Vendor NDA v2', version: 4 });
  });

  it('locks a signed document: no edit, no second signature', async () => {
    mockApi({ [`GET ${LEGAL}/documents/d1/versions`]: { items: [] } });
    detail(signedNda);
    expect(await screen.findByText(LOCKED)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sign' })).toBeDisabled();
    expect(screen.getByText(/Nisha Rao \(Counsel, NR\)/)).toBeInTheDocument();
  });

  it('clones, switches off and deletes after a warning', async () => {
    const api = mockApi({
      [`GET ${LEGAL}/documents/d1/versions`]: { items: [] },
      [`POST ${LEGAL}/documents/d1/clone`]: record({ ...nda.values, title: 'Copy of Vendor NDA' }, { id: 'd2' }),
      [`POST ${LEGAL}/documents/d1/active`]: record({ ...nda.values, active: false }, { id: 'd1', version: 5 }),
      [`DELETE ${LEGAL}/documents/d1`]: { status: 204 },
    });
    detail();
    await userEvent.click(await screen.findByLabelText('Active'));
    expect(api.to(`POST ${LEGAL}/documents/d1/active`)[0]?.body).toEqual({ active: false, version: 4 });
    expect(await screen.findByText('Inactive')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = screen.getAllByRole('dialog').at(-1)!;
    expect(within(confirm).getByText('This permanently deletes “Vendor NDA” and its history.')).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(`DELETE ${LEGAL}/documents/d1`)).toHaveLength(1));
    expect(api.to(`DELETE ${LEGAL}/documents/d1`)[0]?.query.get('version')).toBe('5');
  });

  it('opens the copy after a clone', async () => {
    mockApi({
      [`GET ${LEGAL}/documents/d1/versions`]: { items: [] },
      [`GET ${LEGAL}/documents/d2/versions`]: { items: [] },
      [`POST ${LEGAL}/documents/d1/clone`]: record({ ...nda.values, title: 'Copy of Vendor NDA' }, { id: 'd2' }),
    });
    detail();
    await userEvent.click(await screen.findByRole('button', { name: 'Clone' }));
    expect(await screen.findByRole('heading', { name: 'Copy of Vendor NDA' })).toBeInTheDocument();
  });
});
