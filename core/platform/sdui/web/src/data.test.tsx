import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Fetcher } from './render.tsx';
import type { ServerSignal } from './schema.ts';
import { SCREENS, showNode, type Answer } from './test/show.tsx';

type Item = Record<string, unknown>;
const LIST = '/api/items';
const page = (items: Item[], total = items.length): Answer => ({ data: { items, total, page: 1, pageSize: 25 } });
const named = (...names: string[]) => names.map((title) => ({ id: title, title }));
const query = (url: string) => new URL(url, 'http://x').searchParams;
const listCalls = (fetcher: { mock: { calls: Parameters<Fetcher>[] } }) => fetcher.mock.calls.map(([, url]) => url).filter((u) => u.startsWith(LIST)).map(query);

/** The long poll of a screen: `push` answers it with one server signal. */
function feed() {
  let waiting: ((a: Answer) => void) | null = null;
  let cursor = 0;
  return {
    route: (_m: string, _b: unknown, url: string): Answer | Promise<Answer> =>
      (url.includes('after=') ? new Promise<Answer>((done) => { waiting = done; }) : { data: { cursor: '0', items: [] } }),
    push: async (signal: ServerSignal) => {
      await waitFor(() => expect(waiting).not.toBeNull());
      const answer = waiting!;
      waiting = null;
      cursor += 1;
      await act(async () => answer({ data: { cursor: String(cursor), items: [signal] } }));
    },
  };
}

describe('a list', () => {
  it('shows rows as text, and as buttons only when they open something', async () => {
    const { navigate } = showNode({ type: 'list', source: { url: LIST } }, {}, { [LIST]: () => page([
      { id: '1', title: 'Website', subtitle: 'In progress', meta: ['Asha', 'due in May'], progress: 0.5, trailing: '40', badge: { text: 'Open', tone: 'info' }, onClick: [{ type: 'navigate', route: 'project/1' }] },
      { id: '2', title: 'Old shop', trailing: '10', meta: [] },
      { id: '3', title: 'Plain', badge: { text: 'Closed', tone: 'neutral' }, onClick: [] },
    ]) });
    const rows = await screen.findAllByRole('listitem');
    expect(rows).toHaveLength(3);
    const open = within(rows[0]!).getByRole('button', { name: /Website.*In progress.*Asha · due in May.*40.*Open/ });
    expect(within(open).getByRole('progressbar', { name: '50%' })).toHaveAttribute('aria-valuenow', '50');
    expect(open).toHaveAttribute('type', 'button');
    expect(open.querySelector('p')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    act(() => open.focus());
    await userEvent.keyboard('{Enter}');
    expect(navigate).toHaveBeenCalledWith('project/1');
  });

  it('says that it is empty, in the words of the server or its own', async () => {
    showNode({ type: 'column', children: [
      { type: 'list', source: { url: LIST }, empty: 'No invoices yet.' },
      { type: 'list' },
    ] }, {}, { [LIST]: () => page([]), '': () => page([]) });
    expect(await screen.findByText('No invoices yet.')).toHaveAttribute('role', 'status');
    expect(await screen.findByText('Nothing here yet.')).toBeInTheDocument();
  });

  it('sends only parameters that have a value, and loads again when one of them changes', async () => {
    const { fetcher } = showNode({ type: 'column', children: [
      { type: 'button', label: 'Mine', onClick: [{ type: 'set', signal: 'who', value: 'me' }] },
      { type: 'list', source: { url: LIST, params: { project: 'p1', status: '$signal:st', owner: '$signal:who' } }, pageSize: 5 },
    ] }, { st: '', who: null }, { [LIST]: () => page(named('One')) });
    await screen.findByText('One');
    expect(Object.fromEntries(listCalls(fetcher)[0]!)).toEqual({ project: 'p1', page: '1', pageSize: '5' });
    await userEvent.click(screen.getByRole('button', { name: 'Mine' }));
    await waitFor(() => expect(listCalls(fetcher)).toHaveLength(2));
    expect(Object.fromEntries(listCalls(fetcher)[1]!)).toEqual({ project: 'p1', owner: 'me', page: '1', pageSize: '5' });
    expect(await screen.findByText('One')).toBeInTheDocument();
  });

  it('searches once, after the typing stops', async () => {
    const { fetcher } = showNode(
      { type: 'list', source: { url: LIST, params: { q: '$signal:q' } }, search: { bind: 'q', placeholder: 'Search projects' } },
      { q: '' },
      { [LIST]: (_m: string, _b: unknown, url: string) => page(named(`Found ${query(url).get('q') ?? 'all'}`)) },
    );
    await screen.findByText('Found all');
    await userEvent.type(screen.getByRole('textbox', { name: 'Search projects' }), 'shop');
    expect(await screen.findByText('Found shop')).toBeInTheDocument();
    expect(listCalls(fetcher).map((q) => q.get('q'))).toEqual([null, 'shop']);
  });

  it('names a search box without a placeholder', async () => {
    showNode({ type: 'list', source: { url: LIST }, search: { bind: 'q' } }, { q: 'kept' }, { [LIST]: () => page([]) });
    expect(await screen.findByRole('textbox', { name: 'Search' })).toHaveValue('kept');
  });

  it('keeps the answer to the newest question when an older one comes late', async () => {
    const late: Record<string, (a: Answer) => void> = {};
    const tab = (id: string) => ({ type: 'button', label: id, onClick: [{ type: 'set', signal: 'st', value: id }] });
    showNode({ type: 'column', children: [tab('slow'), tab('broken'), tab('fast'), { type: 'list', source: { url: LIST, params: { st: '$signal:st' } } }] }, { st: 'fast' }, {
      [LIST]: (_m: string, _b: unknown, url: string) => {
        const st = query(url).get('st')!;
        return st === 'fast' ? page(named('Fast one')) : new Promise<Answer>((done) => { late[st] = done; });
      },
    });
    await screen.findByText('Fast one');
    for (const name of ['slow', 'broken', 'fast']) await userEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    await act(async () => { late.slow!(page(named('Slow one'))); late.broken!({ ok: false, status: 500, data: null }); });
    expect(screen.getByText('Fast one')).toBeInTheDocument();
    expect(screen.queryByText('Slow one')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes on at the first new row after "Load more", and tries the same page again when it failed', async () => {
    let fail = true;
    showNode({ type: 'list', source: { url: LIST }, pageSize: 2 }, {}, {
      [LIST]: (_m: string, _b: unknown, url: string) => {
        const p = Number(query(url).get('page'));
        if (p === 2 && fail) return { ok: false, status: 500, data: null };
        return page(p === 1 ? named('A', 'B') : named('C'), 3);
      },
    });
    const more = await screen.findByRole('button', { name: 'Load more (1)' });
    act(() => more.focus());
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Load more/ })).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getAllByRole('listitem').map((r) => r.textContent)).toEqual(['A', 'B', 'C']));
    expect(screen.getAllByRole('listitem')[2]).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Load more/ })).not.toBeInTheDocument();
  });

  it('leaves the focus where the person took it while more rows were loading', async () => {
    let release: (a: Answer) => void = () => {};
    showNode({ type: 'list', source: { url: LIST }, search: { bind: 'q' } }, { q: '' }, {
      [LIST]: (_m: string, _b: unknown, url: string) => (query(url).get('page') === '1' ? page(named('A'), 2) : new Promise<Answer>((done) => { release = done; })),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Load more (1)' }));
    await userEvent.click(screen.getByRole('textbox', { name: 'Search' }));
    await act(async () => release(page(named('B'), 2)));
    expect(await screen.findByText('B')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus();
  });

  it('copes with a next page that came back empty', async () => {
    showNode({ type: 'list', source: { url: LIST } }, {}, {
      [LIST]: (_m: string, _b: unknown, url: string) => (query(url).get('page') === '1' ? page(named('A'), 2) : page([], 1)),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Load more (1)' }));
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('refreshes when the server says that something changed', async () => {
    const live = feed();
    let names = ['One'];
    showNode({ type: 'list', source: { url: LIST }, refreshOn: ['ticket.*', 'invoice.updated'] }, {}, { [LIST]: () => page(named(...names)), '/signals': live.route }, { signalsUrl: '/signals' });
    await screen.findByText('One');
    names = ['One', 'Two'];
    await live.push({ name: 'ticket.message', data: { id: 't' } });
    expect(await screen.findByText('Two')).toBeInTheDocument();
    names = [];
    await live.push({ name: 'invoice.updated' });
    expect(await screen.findByText('Nothing here yet.')).toBeInTheDocument();
  });
});

describe('a chat', () => {
  const CHAT = '/api/t/messages';
  const AT = '2026-12-01T10:00:00Z';
  const message = (id: string, more: object = {}) => ({ id, body: `Body ${id}`, authorName: 'Ravi', role: 'client', mine: false, at: AT, ...more });
  const chat = (more: object = {}) => ({ type: 'chat', source: { url: CHAT }, send: { url: CHAT, bind: 'msg', busy: 'msg.busy' }, ...more });

  it('tells who wrote what, the team apart, and can be scrolled with the keyboard', async () => {
    showNode(chat(), {}, { [CHAT]: { canSend: true, messages: [message('1', { role: 'team', authorName: 'Asha' }), message('2'), message('3', { mine: true, role: 'team' }), message('4', { at: 'just now' })] } });
    const log = await screen.findByRole('log', { name: 'Conversation' });
    expect(await within(log).findByText(/^Asha · DashApp team · /)).toBeInTheDocument();
    expect(within(log).getByText(new RegExp(`^Ravi · .*${new Date(AT).getFullYear()}`))).toBeInTheDocument();
    expect(within(log).getByText(/^You · /)).not.toHaveTextContent('team');
    expect(within(log).getByText('Ravi · just now')).toBeInTheDocument();
    expect(log).toHaveAttribute('tabindex', '0');
  });

  it('scrolls itself to the newest message', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 900 });
    try {
      showNode(chat(), {}, { [CHAT]: { canSend: true, messages: [message('1')] } });
      await screen.findByText('Body 1');
      expect(screen.getByRole('log').scrollTop).toBe(900);
    } finally {
      delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
    }
  });

  it('sends with Enter, starts a line with Shift+Enter, and never sends an empty message or a half-typed word', async () => {
    const sent: unknown[] = [];
    showNode(chat({ placeholder: 'Ask the team' }), { msg: '' }, {
      [`GET ${CHAT}`]: () => ({ data: { canSend: true, messages: sent.map((_, i) => message(`n${i}`, { mine: true })) } }),
      [`POST ${CHAT}`]: (_m: string, body: unknown) => { sent.push(body); return { data: null }; },
    });
    const input = await screen.findByRole('textbox', { name: 'Message' });
    expect(input).toHaveAttribute('placeholder', 'Ask the team');
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await userEvent.type(input, '  {Enter}');
    expect(sent).toEqual([]);
    await userEvent.clear(input);
    await userEvent.type(input, 'One{Shift>}{Enter}{/Shift}two');
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(sent).toEqual([]);
    await userEvent.type(input, '{Enter}');
    expect(await screen.findByText('Body n0')).toBeInTheDocument();
    expect(sent).toEqual([{ body: 'One\ntwo' }]);
    expect(input).toHaveValue('');
  });

  it('goes back to the message box after the button, which waits while it sends', async () => {
    let release: (a: Answer) => void = () => {};
    showNode(chat(), { msg: 'Hello' }, {
      [`GET ${CHAT}`]: { canSend: true, messages: [] },
      [`POST ${CHAT}`]: () => new Promise<Answer>((done) => { release = done; }),
    });
    const button = await screen.findByRole('button', { name: 'Send' });
    await userEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
    await act(async () => release({ ok: false, status: 500, data: null }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
    // Nothing written is lost when it could not be sent.
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Hello');
    expect(button).toBeEnabled();
  });

  it('only shows a closed conversation, or one without a place to send to', async () => {
    showNode({ type: 'column', children: [chat(), { type: 'chat', source: { url: '/api/read' } }] }, {}, { [CHAT]: { canSend: false, messages: [message('1')] }, '/api/read': { canSend: true, messages: [message('2')] } });
    expect(await screen.findByText('This conversation is closed.')).toBeInTheDocument();
    expect(await screen.findByText('Body 2')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('can try again when it did not load, and follows new messages', async () => {
    const live = feed();
    let answer: Answer = { ok: false, status: 403, data: null };
    showNode(chat({ refreshOn: ['ticket.message'] }), {}, { [CHAT]: () => answer, '/signals': live.route }, { signalsUrl: '/signals' });
    const log = await screen.findByRole('log');
    expect(await within(log).findByText('You cannot do this.')).toBeInTheDocument();
    answer = { data: { canSend: true, messages: [message('1')] } };
    await userEvent.click(within(log).getByRole('button', { name: 'Try again' }));
    expect(await within(log).findByText('Body 1')).toBeInTheDocument();
    expect(within(log).queryByRole('alert')).not.toBeInTheDocument();
    answer = { data: { canSend: true, messages: [message('1'), message('2')] } };
    await live.push({ name: 'ticket.message' });
    expect(await within(log).findByText('Body 2')).toBeInTheDocument();
  });

  it('shows the error of a chat the server sent without a source', async () => {
    const { fetcher } = showNode({ type: 'chat' });
    expect(await screen.findByRole('alert')).toHaveTextContent('No GET');
    await waitFor(() => expect(fetcher.mock.calls.map(([, url]) => url)).toEqual([`${SCREENS}/s`, '']));
  });
});
