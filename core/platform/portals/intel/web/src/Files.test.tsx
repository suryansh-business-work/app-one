import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { FileInput, Message } from './api.ts';
import { Ask } from './Ask.tsx';
import { API, chat, definition, home, knownRecord, message, source, toasts } from './fixtures.ts';

const file = (name: string, text: string) => new File([text], name);
const given = source(1, { portal: 'intel', portalName: 'this chat', module: 'files', kind: 'File', record: 'f1', title: 'offer.pdf' });
const answer = message('m1', { portals: ['crm'], files: [{ name: 'offer.pdf', record: 'f1' }], sources: [given, source(2, { cited: false }), source(3, { portalName: 'HR', cited: false })] });
const opened = (messages: Message[]) => ({ ...chat('c1'), messages });

describe('files with a question', () => {
  it('reads files into a question and shows what cannot be read', async () => {
    const calls = mockApi({
      [`GET ${API}/home`]: home(), [`GET ${API}/chats`]: [], [`POST ${API}/ask`]: answer, [`GET ${API}/chats/c1`]: opened([answer]),
      [`GET ${API}/records/intel/files/f1`]: knownRecord({ portal: 'intel', module: 'files', url: '', title: 'offer.pdf', fields: [{ label: 'File', text: '90 days' }] }),
    });
    const said = toasts();
    renderPage(<Ask title="Ask" />, { definition, session: sessionAs('intel') });
    const input = await screen.findByLabelText('Files for the question');
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(input, [file('photo.png', 'a\u0000b'), file('offer.txt', '90 days'), file('other.txt', 'x')]);
    const chips = await screen.findByRole('group', { name: 'Files for this question' });
    expect(within(chips).getAllByRole('button').map((c) => c.textContent)).toEqual(['offer.txt', 'other.txt']);
    expect(said[0]).toContain('photo.png is not a file Intel can read');
    await user.upload(input, file('long.txt', 'y'.repeat(50_000)));
    await waitFor(() => expect(said.at(-1)).toContain('Only the start of long.txt was read.'));
    await user.upload(input, file('late.txt', 'z'));
    await waitFor(() => expect(said.at(-1)).toContain('late.txt was not added.'));
    // Without the long one there is room again, for five files in all.
    const long = within(chips).getByRole('button', { name: 'long.txt' });
    long.focus();
    await user.keyboard('{Delete}');
    expect(within(chips).queryByText('long.txt')).not.toBeInTheDocument();
    await user.upload(input, ['1', '2', '3', '4'].map((n) => file(`${n}.txt`, n)));
    await waitFor(() => expect(said.at(-1)).toContain('4.txt was not added. A question takes 5 files'));
    await user.type(screen.getByRole('textbox', { name: 'Ask Intel' }), 'Notice period?{Enter}');
    expect(await screen.findByText('Claim of m1.')).toBeInTheDocument();
    const sent = calls.to(`POST ${API}/ask`)[0]?.body as { files: FileInput[] };
    expect(sent.files.map((f) => f.name)).toEqual(['offer.txt', 'other.txt', '1.txt', '2.txt', '3.txt']);
    expect(sent.files[0]).toEqual({ name: 'offer.txt', text: '90 days' });
    expect(screen.queryByRole('group', { name: 'Files for this question' })).not.toBeInTheDocument();
    expect(screen.getByText('Looked in 1 chosen source, read 2 records from CRM and HR and 1 file, quoted 1.')).toBeInTheDocument();
    // The file opens like a record; it is not in the library.
    await user.click(within(screen.getByRole('group', { name: 'Files of this question' })).getByRole('button', { name: 'offer.pdf' }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('90 days')).toBeInTheDocument();
    expect(within(drawer).queryByRole('link')).not.toBeInTheDocument();
  }, 20_000);

  it('says what was read when only a file was', async () => {
    mockApi({ [`GET ${API}/home`]: home(), [`GET ${API}/chats`]: [], [`GET ${API}/chats/c1`]: opened([message('m1', { sources: [given] })]) });
    renderPage(<Ask title="Ask" />, { definition, session: sessionAs('intel'), path: '/o/acme?chat=c1' });
    expect(await screen.findByText('Looked in all your sources, read 1 file, quoted 1.')).toBeInTheDocument();
  });

  it('puts an answer into the library', async () => {
    const note = { id: 'n1', title: 'x', body: 'x', folder: '', tags: [], visibility: 'everyone', version: 1 };
    const calls = mockApi({ [`GET ${API}/home`]: home(), [`GET ${API}/chats`]: [], [`GET ${API}/chats/c1`]: opened([message('m1')]), [`POST ${API}/notes`]: note, [`POST ${API}/suggestions`]: {} });
    renderPage(<Ask title="Ask" />, { definition, session: sessionAs('intel'), path: '/o/acme?chat=c1' });
    const add = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Add to library' }));
      return within(await screen.findByRole('dialog', { name: 'New note' }));
    };
    const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click((await add()).getByRole('button', { name: 'Cancel' }));
    await closed();
    await userEvent.click((await add()).getByRole('button', { name: 'Save' }));
    await closed();
    expect(calls.to(`POST ${API}/notes`)[0]?.body).toMatchObject({ title: 'Question m1', body: 'Claim of m1.', visibility: 'everyone' });
    const ui = await add();
    await userEvent.click(ui.getByRole('switch', { name: 'Another owner or admin approves it first' }));
    await userEvent.click(ui.getByRole('button', { name: 'Suggest' }));
    await closed();
    expect(calls.to(`POST ${API}/suggestions`)[0]?.body).toMatchObject({ note: { title: 'Question m1' }, why: '' });
  }, 20_000);
});
