import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Note } from './api.ts';
import { Library } from './Library.tsx';
import { API, AT, definition, toasts } from './fixtures.ts';

const note = (id: string, more: Partial<Note> = {}): Note => ({
  id, title: `Note ${id}`, body: `Body of ${id}`, folder: 'Policies', tags: ['refund'], visibility: 'everyone', version: 2,
  by: 'asha@acme.com', updatedBy: 'ravi@acme.com', updatedAt: AT, deletedAt: null, mayChange: true, ...more,
});
const list = (items: Note[], mayPublish = true) => ({ items, folders: ['Policies'], tags: ['refund'], mayPublish });
const show = (path = '/o/acme/library', role: 'admin' | 'member' = 'admin') => renderPage(<Library title="Library" />, { definition, session: sessionAs('intel', role), path });
const file = (name: string, text: string) => new File([text], name, { type: 'text/plain' });

describe('Library', () => {
  it('lists, filters and opens notes', async () => {
    const calls = mockApi({ [`GET ${API}/notes`]: list([note('n1'), note('n2', { folder: '', visibility: 'me' })]), [`GET ${API}/notes/n1`]: note('n1', { body: 'Refunds take\nfive days.' }) });
    show();
    const table = await screen.findByRole('table', { name: '2 notes' });
    expect(table).toHaveTextContent('Only me');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search notes' }), 'refund');
    await userEvent.click(screen.getByRole('combobox', { name: 'Folder' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Policies' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Tag' }));
    await userEvent.click(await screen.findByRole('option', { name: 'refund' }));
    await waitFor(() => expect(Object.fromEntries(calls.to(`GET ${API}/notes`).at(-1)!.query)).toEqual({ q: 'refund', folder: 'Policies', tag: 'refund' }));
    await userEvent.click(screen.getByRole('button', { name: 'Note n1' }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText(/Refunds take/)).toBeInTheDocument();
    expect(drawer).toHaveTextContent('by ravi@acme.com');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }, 20_000);

  it('writes a note, from a text file too, and shows what is wrong', async () => {
    const calls = mockApi({ [`GET ${API}/notes`]: list([]), [`POST ${API}/notes`]: { status: 422, body: { error: 'Check the marked fields.', fields: { title: 'Taken.', body: 'Too short.', folder: 'Too long.', tags: 'Too many.', visibility: 'Choose one.' } } }, [`GET ${API}/notes/n9`]: note('n9') });
    show();
    expect(await screen.findByText(/No notes yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New note' }));
    const dialog = await screen.findByRole('dialog', { name: 'New note' });
    const ui = within(dialog);
    await userEvent.click(ui.getByRole('button', { name: 'Save' }));
    expect(await ui.findByText('Use 1 to 160 characters.')).toBeInTheDocument();
    fireEvent.change(ui.getByRole('textbox', { name: 'Title' }), { target: { value: 'Refunds' } });
    await userEvent.click(ui.getByRole('button', { name: 'Save' }));
    for (const text of ['Taken.', 'Too short.', 'Too long.', 'Too many.', 'Choose one.']) expect(await ui.findByText(text)).toBeInTheDocument();
    fireEvent.change(ui.getByRole('textbox', { name: 'Title' }), { target: { value: '' } });
    const input = ui.getByLabelText('File to read');
    fireEvent.change(input, { target: { files: [] } });
    await userEvent.upload(input, file('photo.txt', 'a\u0000b'));
    expect(await ui.findByText(/photo.txt is not a file Intel can read/)).toBeInTheDocument();
    await userEvent.upload(input, file('refunds.txt', 'Refunds take five days.'));
    await waitFor(() => expect(ui.getByRole('textbox', { name: 'Text' })).toHaveValue('Refunds take five days.'));
    expect(ui.getByRole('textbox', { name: 'Title' })).toHaveValue('refunds');
    await userEvent.upload(input, file('long.txt', 'x'.repeat(40_001)));
    expect(await ui.findByText(/only its start was read/)).toBeInTheDocument();
    expect(ui.getByRole('textbox', { name: 'Title' })).toHaveValue('refunds');
    fireEvent.change(ui.getByRole('textbox', { name: 'Text' }), { target: { value: 'Five days.' } });
    fireEvent.change(ui.getByRole('textbox', { name: 'Title' }), { target: { value: 'Refunds' } });
    fireEvent.change(ui.getByRole('textbox', { name: 'Folder' }), { target: { value: 'Policies' } });
    fireEvent.change(ui.getByRole('textbox', { name: 'Tags' }), { target: { value: 'refund, money ,' } });
    await userEvent.click(ui.getByRole('combobox', { name: 'Who finds it' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Owners and admins' }));
    calls.set(`POST ${API}/notes`, note('n9'));
    await userEvent.click(ui.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New note' })).not.toBeInTheDocument());
    expect(calls.to(`POST ${API}/notes`).at(-1)?.body).toEqual({ title: 'Refunds', body: 'Five days.', folder: 'Policies', tags: ['refund', 'money'], visibility: 'admins', version: 0 });
    expect(await screen.findByText('Body of n9')).toBeInTheDocument();
  }, 20_000);

  it('lets an owner or admin decide first, when the writer wants it or must', async () => {
    const calls = mockApi({
      [`GET ${API}/notes`]: list([note('n1', { mayChange: false })], false), [`GET ${API}/notes/n1`]: note('n1', { mayChange: false }),
      [`POST ${API}/suggestions`]: { status: 409, body: { error: 'Withdraw one first.' } }, [`POST ${API}/notes`]: note('n9', { visibility: 'me' }), [`GET ${API}/notes/n9`]: note('n9'),
    });
    const said = toasts();
    show('/o/acme/library?note=n1', 'member');
    // Somebody else's note: only a suggestion, and never for oneself.
    await userEvent.click(await screen.findByRole('button', { name: 'Suggest a change' }));
    let ui = within(await screen.findByRole('dialog', { name: 'Change note' }));
    expect(ui.getByRole('switch', { name: /approves it first/ })).toBeDisabled();
    await userEvent.click(ui.getByRole('combobox', { name: 'Who finds it' }));
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    await userEvent.click(screen.getByRole('option'));
    fireEvent.change(ui.getByRole('textbox', { name: 'Why' }), { target: { value: 'Outdated' } });
    await userEvent.click(ui.getByRole('button', { name: 'Suggest' }));
    expect(await ui.findByText('Withdraw one first.')).toBeInTheDocument();
    calls.set(`POST ${API}/suggestions`, {});
    await userEvent.click(ui.getByRole('button', { name: 'Suggest' }));
    await waitFor(() => expect(said).toContain('Suggested. An owner or admin decides about it.'));
    expect(calls.to(`POST ${API}/suggestions`).at(-1)?.body).toMatchObject({ id: 'n1', why: 'Outdated', note: { title: 'Note n1', version: 2 } });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // A note for oneself needs nobody.
    await userEvent.click(screen.getByRole('button', { name: 'New note' }));
    ui = within(await screen.findByRole('dialog', { name: 'New note' }));
    expect(ui.getByRole('switch', { name: /approves it first/ })).toBeChecked();
    await userEvent.click(ui.getByRole('combobox', { name: 'Who finds it' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Only me' }));
    fireEvent.change(ui.getByRole('textbox', { name: 'Title' }), { target: { value: 'Mine' } });
    expect(ui.queryByRole('switch')).not.toBeInTheDocument();
    await userEvent.click(ui.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.to(`POST ${API}/notes`)).toHaveLength(1));
  }, 20_000);

  it('changes a note', async () => {
    const calls = mockApi({ [`GET ${API}/notes`]: list([note('n1')]), [`GET ${API}/notes/n1`]: note('n1'), [`PUT ${API}/notes/n1`]: note('n1') });
    show('/o/acme/library?note=n1', 'member');
    await userEvent.click(await screen.findByRole('button', { name: 'Change' }));
    let dialog = await screen.findByRole('dialog', { name: 'Change note' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Change' }));
    dialog = await screen.findByRole('dialog', { name: 'Change note' });
    // Members do not write for admins.
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Who finds it' }));
    expect(await screen.findAllByRole('option')).toHaveLength(2);
    await userEvent.click(screen.getByRole('option', { name: 'Only me' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.to(`PUT ${API}/notes/n1`)[0]?.body).toMatchObject({ visibility: 'me', version: 2, tags: ['refund'] }));
  }, 20_000);

  it('moves a note to the trash and back', async () => {
    const calls = mockApi({ [`GET ${API}/notes`]: list([note('n1')]), [`GET ${API}/notes/n1`]: note('n1'), [`DELETE ${API}/notes/n1`]: {}, [`POST ${API}/notes/n1/restore`]: { status: 500, body: { error: 'Not now.' } } });
    const said = toasts();
    show('/o/acme/library?note=n1');
    const trash = async () => userEvent.click(await screen.findByRole('button', { name: 'Move to trash' }));
    await trash();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await trash();
    await userEvent.click(within(await screen.findByRole('dialog', { name: /Move this note/ })).getByRole('button', { name: 'Move to trash' }));
    await waitFor(() => expect(said).toContain('Note moved to the trash.'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    calls.set(`GET ${API}/notes`, list([note('n1', { deletedAt: AT })]));
    calls.set(`GET ${API}/notes/n1`, note('n1', { deletedAt: AT }));
    await userEvent.click(screen.getByRole('switch', { name: 'Trash' }));
    await waitFor(() => expect(calls.to(`GET ${API}/notes`).at(-1)?.query.get('trash')).toBe('true'));
    await userEvent.click(await screen.findByRole('button', { name: 'Note n1' }));
    expect(await screen.findByText('Moved to trash')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(said).toContain('Not now.'));
    calls.set(`POST ${API}/notes/n1/restore`, note('n1'));
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(said).toContain('Note restored.'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }, 20_000);

  it('says when there is nothing and when something does not load', async () => {
    const calls = mockApi({ [`GET ${API}/notes`]: { status: 500, body: { error: 'Notes are down.' } }, [`GET ${API}/notes/n1`]: { status: 404, body: { error: 'This note does not exist.' } } });
    show('/o/acme/library?note=n1');
    expect(await screen.findByText('Notes are down.')).toBeInTheDocument();
    expect(await screen.findByText('This note does not exist.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    calls.set(`GET ${API}/notes`, list([]));
    await userEvent.click(screen.getByRole('switch', { name: 'Trash' }));
    expect(await screen.findByText('The trash is empty.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search notes' }), 'x');
    expect(await screen.findByText('No note fits.')).toBeInTheDocument();
  });
});
