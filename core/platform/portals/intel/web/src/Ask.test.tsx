import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Home, Message } from './api.ts';
import { Ask } from './Ask.tsx';
import { aiText } from './common.tsx';
import { API, AT, chat, definition, home, knownRecord, message, RECORD, source, toasts } from './fixtures.ts';

const opened = (messages: Message[]) => ({ ...chat('c1'), messages });
type Extra = Record<string, unknown>;
const api = (h: Partial<Home> = {}, extra: Extra = {}) => mockApi({
  [`GET ${API}/home`]: home(h), [`GET ${API}/chats`]: [], [`GET ${API}/chats/c1`]: opened([message('m1')]), [RECORD]: knownRecord(), ...extra,
});
const show = (path = '/o/acme') => renderPage(<Ask title="Ask" />, { definition, session: sessionAs('intel'), path });
const box = () => screen.findByRole('textbox', { name: 'Ask Intel' });

/** An EventSource whose events the test sends. */
class Stream extends EventTarget {
  static CLOSED = 2;
  static last: Stream;
  readyState = 1;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { super(); Stream.last = this; }
  close() {}
}

describe('Ask', () => {
  it('starts with what Intel knows and questions to choose, and answers with sources', async () => {
    const calls = api({ leftToday: 3 }, {
      [`POST ${API}/ask`]: message('m1', { status: 'thinking', claims: [], sources: [] }),
      [`GET ${API}/chats/c1`]: opened([message('m1', { claims: [{ text: 'Deal 1 is won.', refs: [1, 2] }], sources: [source(1), source(2, { cited: false, flagged: true })], followUps: ['Who owns it?'], dropped: 1, leftOut: 2 })]),
    });
    show();
    expect(await screen.findByText('CRM: 12 records')).toBeInTheDocument();
    expect(screen.queryByText(/HR:/)).not.toBeInTheDocument();
    expect(screen.getByText('3 questions left today.')).toBeInTheDocument();
    expect(screen.getByText('Your chats appear here. Only you see them.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Which deals are open?' }));
    expect(await screen.findByText('Deal 1 is won.')).toBeInTheDocument();
    expect(calls.to(`POST ${API}/ask`)[0]?.body).toEqual({ question: 'Which deals are open?', depth: 'quick', portals: [], files: [] });
    expect(screen.getByText('2 records were left out: the text reads like orders to an AI.')).toBeInTheDocument();
    expect(screen.getByText('1 statement without a source removed.')).toBeInTheDocument();
    expect(screen.getByText('Looked in all your sources, read 2 records from CRM, quoted 1.')).toBeInTheDocument();
    // The quoted record first; the other opens on demand.
    const sources = screen.getByRole('region', { name: 'Sources' });
    expect(within(sources).queryByText('[2] Deal 2')).not.toBeInTheDocument();
    await userEvent.click(within(sources).getByRole('button', { name: 'Show 1 more record Intel read' }));
    expect(within(sources).getByText('[2] Deal 2')).toBeInTheDocument();
    expect(within(sources).getByText('Suspicious text')).toBeInTheDocument();
    await userEvent.click(within(sources).getByRole('button', { name: 'Show only quoted records' }));
    // A citation opens the record as Intel knows it, with the way to the portal.
    await userEvent.click(screen.getByRole('button', { name: 'Source 1: Deal 1' }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Won')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Open in CRM' })).toHaveAttribute('href', 'https://crm.example.com/o/acme/deals');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // A follow-up goes into the same chat.
    await userEvent.click(screen.getByRole('button', { name: 'Who owns it?' }));
    await waitFor(() => expect(calls.to(`POST ${API}/ask`)).toHaveLength(2));
    expect(calls.to(`POST ${API}/ask`)[1]?.body).toMatchObject({ question: 'Who owns it?', chat: 'c1' });
  }, 20_000);

  it('sends with Enter, the depth and the sources chosen, and keeps the text when it fails', async () => {
    const calls = api({}, { [`POST ${API}/ask`]: { status: 409, body: { error: 'Wait for the answer.' } } });
    show('/o/acme?ask=open%20deals');
    const field = await box();
    expect(field).toHaveValue('open deals');
    await userEvent.click(screen.getByRole('combobox', { name: 'Depth' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Thorough' }));
    await userEvent.click(screen.getByRole('combobox', { name: /^Sources/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'CRM (12)' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    await userEvent.type(field, '{Shift>}{Enter}{/Shift}x{Enter}');
    expect(await screen.findByText('Wait for the answer.')).toBeInTheDocument();
    expect(calls.to(`POST ${API}/ask`)[0]?.body).toEqual({ question: 'open deals\nx', depth: 'thorough', portals: ['crm'], files: [] });
    expect(field).toHaveValue('open deals\nx');
    await userEvent.clear(field);
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    await userEvent.type(field, 'a{Enter}');
    expect(calls.to(`POST ${API}/ask`)).toHaveLength(1);
    await userEvent.type(field, 'bc');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(calls.to(`POST ${API}/ask`)).toHaveLength(2));
  }, 20_000);

  it('stops, asks again, looks deeper and changes a question', async () => {
    const calls = api({}, {
      [`GET ${API}/chats/c1`]: opened([message('m1'), message('m2', { status: 'thinking' })]),
      [`POST ${API}/messages/m2/stop`]: message('m2', { status: 'stopped', sources: [], claims: [] }),
      [`PUT ${API}/messages/m1`]: (c: { body: { question?: string } }) => message('m1', { question: c.body.question ?? 'Question m1', claims: [{ text: 'New words.', refs: [] }] }),
    });
    show('/o/acme?chat=c1');
    const second = await screen.findByRole('article', { name: 'Question m2' });
    expect(within(second).getByRole('status')).toHaveTextContent('Reading the records that fit');
    // One question at a time.
    expect(screen.queryByRole('button', { name: 'Ask again' })).not.toBeInTheDocument();
    await userEvent.click(within(second).getByRole('button', { name: 'Stop' }));
    expect(await within(second).findByText('Stopped before there was an answer.')).toBeInTheDocument();
    const first = screen.getByRole('article', { name: 'Question m1' });
    await userEvent.click(within(first).getByRole('button', { name: 'Ask again' }));
    expect(await within(first).findByText('New words.')).toBeInTheDocument();
    await userEvent.click(within(first).getByRole('button', { name: 'Look deeper' }));
    await waitFor(() => expect(calls.to(`PUT ${API}/messages/m1`).map((c) => c.body)).toEqual([{}, { depth: 'thorough' }]));
    await userEvent.click(within(first).getByRole('button', { name: 'Edit' }));
    await userEvent.click(within(first).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(first).getByRole('button', { name: 'Edit' }));
    const edit = within(first).getByRole('textbox', { name: 'Change your question' });
    await userEvent.clear(edit);
    expect(within(first).getByRole('button', { name: 'Ask' })).toBeDisabled();
    await userEvent.type(edit, 'Other question');
    calls.set(`PUT ${API}/messages/m1`, { status: 429, body: { error: 'Enough for today.' } });
    await userEvent.click(within(first).getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Enough for today.')).toBeInTheDocument();
    calls.set(`PUT ${API}/messages/m1`, message('m1', { question: 'Other question' }));
    await userEvent.click(within(first).getByRole('button', { name: 'Ask' }));
    // What came after a changed question is gone.
    expect(await screen.findByRole('article', { name: 'Other question' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Question m2' })).not.toBeInTheDocument();
  }, 20_000);

  it('copies, saves and rates an answer', async () => {
    const calls = api({}, {
      [`POST ${API}/messages/m1/save`]: (c: { body: { saved: boolean } }) => message('m1', { saved: c.body.saved }),
      [`POST ${API}/messages/m1/rate`]: (c: { body: { rating: Message['rating'] } }) => message('m1', { rating: c.body.rating }),
    });
    const user = userEvent.setup();
    const said = toasts();
    show('/o/acme?chat=c1');
    await user.click(await screen.findByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(said).toContain('Answer copied.'));
    expect(await navigator.clipboard.readText()).toBe('Claim of m1. [1]\n\n[1] Deal 1 (CRM, Deal)');
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'));
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(said).toContain('Your browser did not allow copying.'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'Saved' }));
    await waitFor(() => expect(said).toContain('Removed from saved answers.'));
    await user.click(screen.getByRole('button', { name: 'Helpful' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Helpful' })).toHaveAttribute('aria-pressed', 'true'));
    await user.click(screen.getByRole('button', { name: 'Helpful' }));
    await user.click(screen.getByRole('button', { name: 'Not helpful' }));
    await waitFor(() => expect(calls.to(`POST ${API}/messages/m1/rate`).map((c) => c.body)).toEqual([{ rating: 'helpful' }, { rating: '' }, { rating: 'not-helpful' }]));
    expect(screen.getByText(/gpt-x · 120 tokens · 3 seconds/)).toBeInTheDocument();
  }, 20_000);

  it('says why there is no answer', async () => {
    api({}, {
      [`GET ${API}/chats/c1`]: opened([
        message('m1', { hidden: 'access', claims: [], sources: [] }),
        message('m2', { hidden: 'deleted', claims: [], sources: [] }),
        message('m3', { status: 'failed', error: 'Connect an AI in Integrations.', claims: [], sources: [source(1, { cited: false })] }),
        message('m4', { status: 'no-match', depth: 'thorough', claims: [], sources: [] }),
      ]),
    });
    show('/o/acme?chat=c1');
    expect(await screen.findByText(/quotes a record you can no longer open/)).toBeInTheDocument();
    expect(screen.getByText(/A record this answer quotes was deleted/)).toBeInTheDocument();
    const failed = screen.getByRole('article', { name: 'Question m3' });
    expect(failed).toHaveTextContent('Connect an AI in Integrations.');
    expect(within(failed).getByText('Records that fit your question')).toBeInTheDocument();
    expect(within(failed).getByText('[1] Deal 1')).toBeInTheDocument();
    expect(within(failed).queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument();
    const none = screen.getByRole('article', { name: 'Question m4' });
    expect(none).toHaveTextContent('No record you can open answers this.');
    expect(within(none).queryByRole('button', { name: 'Look deeper' })).not.toBeInTheDocument();
  });

  it('hears on the live stream when an answer is ready', async () => {
    vi.stubGlobal('EventSource', Stream);
    const calls = api({}, { [`GET ${API}/chats/c1`]: opened([message('m1', { status: 'thinking' })]) });
    show('/o/acme?chat=c1');
    await screen.findByRole('status');
    calls.set(`GET ${API}/chats/c1`, opened([message('m1')]));
    const tell = (chatId: string) => act(() => { Stream.last.dispatchEvent(new MessageEvent('intel.answer', { data: JSON.stringify({ message: 'm1', chat: chatId }) })); });
    const before = calls.to(`GET ${API}/chats/c1`).length;
    tell('other');
    expect(calls.to(`GET ${API}/chats/c1`)).toHaveLength(before);
    tell('c1');
    expect(await screen.findByText('Claim of m1.')).toBeInTheDocument();
    // The state of the AI and what is left today are read again.
    await waitFor(() => expect(calls.to(`GET ${API}/home`)).toHaveLength(2));
  });

  it('says when a chat or the page does not load', async () => {
    const calls = api({}, { [`GET ${API}/home`]: { status: 500, body: { error: 'Home is down.' } }, [`GET ${API}/chats/c1`]: { status: 404, body: { error: 'This chat does not exist.' } } });
    show('/o/acme?chat=c1');
    expect(await screen.findByText('Home is down.')).toBeInTheDocument();
    calls.set(`GET ${API}/home`, home());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('This chat does not exist.')).toBeInTheDocument();
  });

  it.each([
    [{ mayAsk: false, manager: false }, /only owners and admins ask questions/],
    [{ leftToday: 0 }, /as many questions as one person may today/],
  ])('locks the box for %o', async (h, hint) => {
    api(h);
    show();
    expect(await screen.findByText(hint)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Ask Intel' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Which deals are open?' })).not.toBeInTheDocument();
  });

  it('says where the first records come from', async () => {
    api({ records: 0, sources: [] });
    const view = show();
    expect(await screen.findByRole('link', { name: 'Look at the sources' })).toHaveAttribute('href', '/o/acme/sources');
    view.unmount();
    api({ records: 0, sources: [], manager: false });
    show();
    expect(await screen.findByRole('link', { name: 'Write a first note in the library' })).toHaveAttribute('href', '/o/acme/library');
  });

  it('says what to connect while no AI answers', async () => {
    api({ ai: { state: 'connect', message: '', at: AT } });
    let view = show();
    expect(await screen.findByText(/connect an AI provider in Integrations/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Integrations' })).toHaveAttribute('href', 'https://integrations.example.com/o/acme/connections');
    view.unmount();
    api({ ai: { state: 'connect', message: '', at: AT }, manager: false });
    view = show();
    expect(await screen.findByText(/Ask an owner or admin/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open Integrations' })).not.toBeInTheDocument();
    view.unmount();
    api({ ai: { state: 'unknown', message: '', at: null } });
    show();
    expect(await screen.findByText(/Intel finds out with the first question/)).toBeInTheDocument();
    expect(aiText({ state: 'failed', message: 'Bad key', at: AT })).toContain('It said: Bad key');
    expect(aiText({ state: 'failed', message: '', at: AT })).toBe('The AI could not answer the last time. Search works.');
    expect(aiText({ state: 'limit', message: 'x', at: AT })).toContain('limit');
  });

  it('writes what is said', async () => {
    const heard: Array<{ onresult: (e: unknown) => void; onerror: () => void; onend: () => void }> = [];
    vi.stubGlobal('webkitSpeechRecognition', class { onresult = () => {}; onerror = () => {}; onend = () => {}; start() { heard.push(this); } });
    api();
    show();
    const mic = await screen.findByRole('button', { name: 'Speak your question' });
    await userEvent.click(mic);
    expect(screen.getByRole('button', { name: 'Listening…' })).toBeDisabled();
    act(() => { heard[0]!.onresult({ results: [[{ transcript: 'open' }], [{ transcript: 'deals' }]] }); });
    act(() => { heard[0]!.onresult({ results: [[{ transcript: 'today' }]] }); });
    expect(await box()).toHaveValue('open deals today');
    act(() => { heard[0]!.onerror(); heard[0]!.onend(); });
    expect(await screen.findByText(/Nothing was heard/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Speak your question' })).toBeEnabled();
  });
});

describe('Chats', () => {
  const menu = async (title: string, item: string) => {
    await userEvent.click(await screen.findByRole('button', { name: `Actions for ${title}` }));
    await userEvent.click(await screen.findByRole('menuitem', { name: item }));
  };

  it('opens, pins, renames, archives and deletes', async () => {
    const calls = api({}, {
      [`GET ${API}/chats`]: [chat('c1', { pinned: true }), chat('c2')],
      [`GET ${API}/chats/c2`]: opened([]),
      [`PUT ${API}/chats/c1`]: chat('c1'), [`PUT ${API}/chats/c2`]: chat('c2'), [`DELETE ${API}/chats/c1`]: {}, [`DELETE ${API}/chats/c2`]: {},
    });
    const said = toasts();
    show();
    await userEvent.click(await screen.findByText('Show chats'));
    const list = screen.getByRole('navigation', { name: 'Chats' });
    await userEvent.click(await within(list).findByText('Chat c1'));
    expect(await screen.findByText('Claim of m1.')).toBeInTheDocument();
    expect(screen.getByText('Show chats')).toBeInTheDocument();
    await menu('Chat c1', 'Unpin');
    await waitFor(() => expect(said).toContain('Chat unpinned.'));
    await menu('Chat c2', 'Pin');
    await waitFor(() => expect(said).toContain('Chat pinned.'));
    await menu('Chat c2', 'Archive');
    await waitFor(() => expect(said).toContain('Chat archived.'));
    expect(calls.calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ pinned: false }, { pinned: true }, { archived: true }]);
    await menu('Chat c2', 'Rename');
    const dialog = await screen.findByRole('dialog', { name: 'Rename chat' });
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a name.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Deals ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.to(`PUT ${API}/chats/c2`).at(-1)?.body).toEqual({ title: 'Deals' });
    await menu('Chat c2', 'Rename');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(within(list).getByRole('button', { name: 'New chat' }));
    expect(await screen.findByText('What do you want to know?')).toBeInTheDocument();
    await userEvent.click(within(list).getByText('Chat c1'));
    await menu('Chat c2', 'Delete');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls.to(`DELETE ${API}/chats/c2`)).toHaveLength(0);
    await menu('Chat c2', 'Delete');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.to(`DELETE ${API}/chats/c2`)).toHaveLength(1));
    // Another chat went: the open one stays. Then the open one goes too.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Claim of m1.')).toBeInTheDocument();
    await menu('Chat c1', 'Delete');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('What do you want to know?')).toBeInTheDocument();
  }, 20_000);

  it('searches, shows archived chats and says when they do not load', async () => {
    const calls = api();
    const said = toasts();
    show();
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search chats' }), 'deal');
    expect(await screen.findByText('No chat fits.')).toBeInTheDocument();
    await waitFor(() => expect(calls.to(`GET ${API}/chats`).at(-1)?.query.get('q')).toBe('deal'));
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search chats' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archived chats' }));
    expect(await screen.findByText('No archived chats.')).toBeInTheDocument();
    await waitFor(() => expect(calls.to(`GET ${API}/chats`).at(-1)?.query.get('archived')).toBe('true'));
    calls.set(`GET ${API}/chats`, [chat('c9', { archived: true })]);
    calls.set(`PUT ${API}/chats/c9`, { status: 500, body: { error: 'Not now.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Back to chats' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archived chats' }));
    await menu('Chat c9', 'Restore');
    await waitFor(() => expect(said).toContain('Not now.'));
    calls.set(`PUT ${API}/chats/c9`, chat('c9'));
    await menu('Chat c9', 'Restore');
    await waitFor(() => expect(said).toContain('Chat restored.'));
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Chat c9' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    calls.set(`GET ${API}/chats`, { status: 500, body: { error: 'Chats are down.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Back to chats' }));
    expect(await screen.findByText('Chats are down.')).toBeInTheDocument();
  }, 20_000);
});
