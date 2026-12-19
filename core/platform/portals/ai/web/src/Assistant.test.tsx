import { mockApi } from '@dashapp/platform-ui/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeEventSource, stubEventSource } from '../../../../ui/src/test/eventSource.ts';
import { Assistant } from './Assistant.tsx';
import { action, article, AT, detail, message, start, to } from './assistantFixtures.ts';
import { FAILED, member, show } from './fixtures.ts';

const LEAVE = { id: 'c1', title: 'Leave', createdAt: AT, updatedAt: AT };
const none = { items: [] };
const WAITING = { id: 'h1', need: 'I need a day off on Friday.', status: 'open', answer: null, answeredBy: null, answeredAt: null, withChat: false, at: AT };
const FACT = { id: 'f1', text: 'Works in Pune.', noted: true, at: AT };
type Routes = Parameters<typeof mockApi>[0];
/** The page of a member with one chat; `more` adds or changes answers. */
const open = (more: Routes = {}, query = '') => {
  const api = mockApi({
    [to('GET', 'start')]: start(), [to('GET', 'alerts')]: none, [to('GET', 'chats')]: { items: [LEAVE], kept: true }, [to('GET', 'chats/c1')]: detail(), ...more,
  });
  show(<Assistant title="Ask" />, { session: member, query });
  return api;
};
const click = async (name: string | RegExp, within_ = screen as Pick<typeof screen, 'findByRole'>) => userEvent.click(await within_.findByRole('button', { name }));

describe('Ask the assistant', () => {
  it('greets, says who reads what, and starts a chat', async () => {
    const api = open({ [to('POST', 'questions')]: { status: 201, body: message({ status: 'thinking', answer: '' }) } });
    expect(await screen.findByText('Ask me anything about work.')).toBeInTheDocument();
    expect(screen.getByText(/Only you can read your chats\..*They read the words only of messages the guard stopped/)).toBeInTheDocument();
    const box = screen.getByLabelText('Your question');
    await userEvent.type(box, '{Enter}');
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    await userEvent.type(box, 'Line one{Shift>}{Enter}{/Shift}line two{Enter}');
    await waitFor(() => expect(api.to(to('POST', 'questions'))[0]?.body).toEqual({ question: 'Line one\nline two', chat: '', files: [] }));
    expect(await screen.findByText('Write to your manager.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Leave' })).toBeInTheDocument();
    await click('New chat');
    expect(screen.getByText('Ask me anything about work.')).toBeInTheDocument();
  });

  it('keeps the question when it could not be sent', async () => {
    open({ [to('POST', 'questions')]: { status: 429, body: { error: 'Too many questions.' } } }, '?chat=c1');
    await screen.findByText('Write to your manager.');
    await userEvent.type(screen.getByLabelText('Your question'), 'Again?');
    await click('Ask');
    expect(await screen.findByText('Too many questions.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toHaveValue('Again?');
  });

  it('shows the answer when the live stream says that it is there, and stops one', async () => {
    stubEventSource();
    const api = open({ [to('GET', 'chats/c1')]: detail({ messages: [message({ status: 'thinking', answer: '' })] }), [to('POST', 'questions/m1/stop')]: message() }, '?chat=c1');
    expect(await screen.findByText('Working on it…')).toBeInTheDocument();
    await click('Stop');
    expect(api.to(to('POST', 'questions/m1/stop'))).toHaveLength(1);
    api.set(to('GET', 'chats/c1'), detail({ messages: [message({ status: 'unsure', doubt: 'The number is not backed up.', remembered: ['Works in Pune.'] })] }));
    act(() => FakeEventSource.all[0]!.send('ai.assistant', { chat: 'c1' }));
    expect(await screen.findByText('Not sure')).toBeInTheDocument();
    expect(screen.getByText('The number is not backed up.')).toBeInTheDocument();
    expect(screen.getByText('Remembered: Works in Pune.')).toBeInTheDocument();
    act(() => FakeEventSource.all[0]!.send('resync', {}));
  });

  it('says why the guard stopped a message, which nobody rates', async () => {
    open({ [to('GET', 'chats/c1')]: detail({ messages: [message({ status: 'blocked', answer: 'This was not sent to the AI.' })] }) }, '?chat=c1');
    expect(await screen.findByText('Stopped by the guard')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Helpful' })).not.toBeInTheDocument();
  });

  it('says so when stopping came too late', async () => {
    open({ [to('GET', 'chats/c1')]: detail({ messages: [message({ status: 'thinking', answer: '' })] }), [to('POST', 'questions/m1/stop')]: { status: 409, body: { error: 'The answer is already there.' } } }, '?chat=c1');
    await click('Stop');
    expect(await screen.findByText('The answer is already there.')).toBeInTheDocument();
  });

  it('opens the article an answer came from, and names what was looked up', async () => {
    const said = message({
      sources: [{ id: 'k1', title: 'Leave rules' }],
      tools: [{ name: 'my-usage', label: 'Your AI usage', ok: true, note: '' }, { name: 'x', label: 'Usage of everybody', ok: false, note: 'Only owners and admins.' }],
    });
    open({ [to('GET', 'chats/c1')]: detail({ messages: [said] }), [to('GET', 'read/k1')]: article() }, '?chat=c1');
    expect(await screen.findByText('Looked up: Your AI usage')).toBeInTheDocument();
    expect(screen.getByText('Usage of everybody did not work: Only owners and admins.')).toBeInTheDocument();
    await click('Leave rules');
    expect(await screen.findByText('Everybody has 24 days.')).toBeInTheDocument();
    await click('Close');
    await waitFor(() => expect(screen.queryByText('Everybody has 24 days.')).not.toBeInTheDocument());
  });

  it('asks before a rating lets admins read the answer', async () => {
    const api = open({ [to('POST', 'questions/m1/rate')]: message() }, '?chat=c1');
    await click('Helpful');
    const ask = await screen.findByRole('dialog', { name: 'Say that this helped?' });
    expect(within(ask).getByText(/Owners and admins can then read this question/)).toBeInTheDocument();
    await click('Cancel', within(ask));
    expect(api.to(to('POST', 'questions/m1/rate'))).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await click('Helpful');
    await click('Send');
    await waitFor(() => expect(api.to(to('POST', 'questions/m1/rate'))[0]?.body).toEqual({ rating: 1, comment: '' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await click('Not helpful');
    const why = await screen.findByRole('dialog', { name: 'What was wrong?' });
    const comment = within(why).getByLabelText(/What should it have said/);
    await userEvent.click(comment);
    await userEvent.paste('x'.repeat(501));
    await click('Send', within(why));
    expect(await within(why).findByText('Use at most 500 characters')).toBeInTheDocument();
    await userEvent.clear(comment);
    await userEvent.type(comment, 'We have 26 days');
    api.set(to('GET', 'chats/c1'), detail({ messages: [message({ rating: -1 })] }));
    await click('Send', within(why));
    expect(await screen.findByText('You said that this did not help.')).toBeInTheDocument();
    expect(api.to(to('POST', 'questions/m1/rate'))[1]?.body).toEqual({ rating: -1, comment: 'We have 26 days' });
    api.set(to('GET', 'chats/c1'), detail({ messages: [message({ rating: 1 })] }));
    await click('Take back');
    expect(await screen.findByText('You said that this helped.')).toBeInTheDocument();
  });

  it.each([
    ['a rating is taken back', 'Take back', { messages: [message({ rating: 1 })] }],
    ['a handed over question is closed', 'I no longer need this', { handovers: [WAITING] }],
  ])('says so when it did not work that %s', async (_, button, over) => {
    open({ [to('GET', 'chats/c1')]: detail(over), [to('POST', 'questions/m1/rate')]: FAILED, [to('POST', 'handovers/h1/close')]: FAILED }, '?chat=c1');
    await click(button);
    expect(await screen.findByText(FAILED.body.error)).toBeInTheDocument();
  });

  it('says so when forgetting did not work', async () => {
    open({ [to('GET', 'memory')]: { items: [FACT], most: 40 }, [to('DELETE', 'memory')]: FAILED });
    await click('What it remembers');
    await click('Forget everything');
    expect(await screen.findByText(FAILED.body.error)).toBeInTheDocument();
    await click('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('cancels "not helpful" without sending', async () => {
    const api = open({}, '?chat=c1');
    await click('Not helpful');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('changes something only after a yes, and takes it back', async () => {
    const api = open({ [to('GET', 'chats/c1')]: detail({ actions: [action()] }), [to('POST', 'actions/a1/decide')]: action(), [to('POST', 'actions/a1/undo')]: action() }, '?chat=c1');
    expect(await screen.findByText('Waits for your yes')).toBeInTheDocument();
    expect(screen.getByText('$5.00')).toBeInTheDocument();
    api.set(to('GET', 'chats/c1'), detail({ actions: [action({ status: 'done', result: 'The request was sent.', canUndo: true })] }));
    await click('Yes, do it');
    expect(await screen.findByText('The request was sent.')).toBeInTheDocument();
    expect(api.to(to('POST', 'actions/a1/decide'))[0]?.body).toEqual({ approve: true });
    api.set(to('GET', 'chats/c1'), detail({ actions: [action()] }));
    await click('Undo');
    api.set(to('GET', 'chats/c1'), detail({ actions: [action({ status: 'refused' })] }));
    await click('No');
    expect(await screen.findByText('You said no')).toBeInTheDocument();
    expect(api.to(to('POST', 'actions/a1/undo'))).toHaveLength(1);
    expect(api.to(to('POST', 'actions/a1/decide'))[1]?.body).toEqual({ approve: false });
  });

  it('hands a question to the admins and shows their answer', async () => {
    const api = open({ [to('POST', 'handovers')]: { status: 201, body: {} }, [to('POST', 'handovers/h1/close')]: {} }, '?chat=c1');
    await click('Ask an admin instead');
    const dialog = await screen.findByRole('dialog', { name: 'Ask an admin' });
    await userEvent.type(within(dialog).getByLabelText('What do you need?'), 'Help');
    await click('Send', within(dialog));
    expect(await within(dialog).findByText('Use 10 to 2000 characters.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What do you need?'), ' with Friday please');
    await userEvent.click(within(dialog).getByLabelText(/Send this chat along/));
    api.set(to('GET', 'chats/c1'), detail({ handovers: [WAITING] }));
    await click('Send', within(dialog));
    expect(await screen.findByText('Waiting for an admin')).toBeInTheDocument();
    expect(api.to(to('POST', 'handovers'))[0]?.body).toEqual({ chat: 'c1', need: 'Help with Friday please', withChat: false });
    expect(screen.getByText(/without this chat/)).toBeInTheDocument();

    api.set(to('GET', 'chats/c1'), detail({ handovers: [{ ...WAITING, status: 'answered', withChat: true, answer: 'Friday is fine.', answeredBy: 'dev@acme.com', answeredAt: AT }] }));
    await click('I no longer need this');
    expect(await screen.findByText('Friday is fine.')).toBeInTheDocument();
    expect(screen.getByText(/, with this chat/)).toBeInTheDocument();
  });

  it('closes the dialog to an admin', async () => {
    open({}, '?chat=c1');
    await click('Ask an admin instead');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('finds, opens, renames and deletes chats', async () => {
    const api = open({ [to('POST', 'chats/c1/rename')]: LEAVE, [to('DELETE', 'chats/c1')]: { deleted: 1 }, [to('DELETE', 'chats')]: { deleted: 1 } });
    await userEvent.click(await screen.findByText('Leave'));
    await click('Rename');
    const dialog = await screen.findByRole('dialog', { name: 'Rename the chat' });
    const name = within(dialog).getByLabelText('Name');
    await userEvent.clear(name);
    await click('Save', within(dialog));
    expect(await within(dialog).findByText('Use 1 to 80 characters.')).toBeInTheDocument();
    await userEvent.type(name, 'Days off');
    await click('Save', within(dialog));
    await waitFor(() => expect(api.to(to('POST', 'chats/c1/rename'))[0]?.body).toEqual({ title: 'Days off' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await click('Rename');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await click('Delete');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(to('DELETE', 'chats/c1'))).toHaveLength(0);
    await click('Delete');
    await click('Delete', within(await screen.findByRole('dialog', { name: 'Delete this chat?' })));
    expect(await screen.findByText('Ask me anything about work.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    api.set(to('DELETE', 'chats'), FAILED);
    await click('Delete all chats');
    await click('Delete', within(await screen.findByRole('dialog', { name: 'Delete all your chats?' })));
    expect(await screen.findByText(FAILED.body.error)).toBeInTheDocument();
    api.set(to('GET', 'chats'), { items: [], kept: true });
    await userEvent.type(screen.getByLabelText('Search your chats'), 'pay');
    expect(await screen.findByText('No chat matches.')).toBeInTheDocument();
    expect(api.to(to('GET', 'chats')).at(-1)?.query.get('q')).toBe('pay');
  });

  it('says when chats are not kept, when nothing is there yet, and when a chat is gone', async () => {
    open({ [to('GET', 'start')]: start({ readTexts: true, features: { ...start().features, history: false, memory: false, alerts: false } }), [to('GET', 'chats')]: { items: [], kept: false }, [to('GET', 'chats/c9')]: { status: 404, body: { error: 'That chat no longer exists.' } } }, '?chat=c9');
    expect(await screen.findByText('That chat no longer exists.')).toBeInTheDocument();
    expect(screen.getByText(/Old chats are not listed/)).toBeInTheDocument();
    expect(screen.getByText(/they may also read what you ask.*Chats are deleted after a day/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'What it remembers' })).not.toBeInTheDocument();
  });

  it('shows why nobody is answered, and the problems of loading', async () => {
    open({ [to('GET', 'start')]: start({ shut: 'Mira is stopped: we check it.' }), [to('GET', 'chats')]: FAILED, [to('GET', 'alerts')]: FAILED });
    expect(await screen.findByText('Mira is stopped: we check it.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toBeDisabled();
    expect(await screen.findAllByText(FAILED.body.error)).toHaveLength(2);
  });

  it('shows a problem when it cannot start', async () => {
    open({ [to('GET', 'start')]: FAILED });
    expect(await screen.findByText(FAILED.body.error)).toBeInTheDocument();
  });

  it('shows what waits and puts it away', async () => {
    const api = open({
      [to('GET', 'alerts')]: { items: [{ id: 'near', level: 'warning', text: 'Your AI allowance is nearly used up.', section: 'limits' }] }, [to('GET', 'chats')]: { items: [], kept: true }, [to('POST', 'alerts/near/dismiss')]: FAILED,
    });
    expect(await screen.findByText('No chats yet.')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href', '/o/acme/limits');
    await click(/^Put away/);
    expect(await screen.findByText(FAILED.body.error)).toBeInTheDocument();
    api.set(to('POST', 'alerts/near/dismiss'), none);
    api.set(to('GET', 'alerts'), none);
    await click(/^Put away/);
    await waitFor(() => expect(screen.queryByText('Your AI allowance is nearly used up.')).not.toBeInTheDocument());
  });

  it('shows and changes what it remembers', async () => {
    const api = open({ [to('GET', 'memory')]: { items: [], most: 40 }, [to('POST', 'memory')]: { status: 201, body: FACT }, [to('DELETE', 'memory/f1')]: {}, [to('DELETE', 'memory')]: {} });
    await click('What it remembers');
    const drawer = await screen.findByRole('dialog', { name: 'What it remembers about you' });
    expect(await within(drawer).findByText(/Nothing yet/)).toBeInTheDocument();
    await click('Add', within(drawer));
    expect(await within(drawer).findByText('Use 3 to 200 characters.')).toBeInTheDocument();
    await userEvent.type(within(drawer).getByLabelText('A fact about you'), 'Works in Pune.');
    api.set(to('GET', 'memory'), { items: [FACT, { ...FACT, id: 'f2', text: 'Likes tea.', noted: false }], most: 40 });
    await click('Add', within(drawer));
    expect(await within(drawer).findByText(/Noted in a chat/)).toBeInTheDocument();
    expect(within(drawer).getByText(/Added by you/)).toBeInTheDocument();
    await click('Forget: Works in Pune.', within(drawer));
    await waitFor(() => expect(api.to(to('DELETE', 'memory/f1'))).toHaveLength(1));
    await click('Forget everything', within(drawer));
    await waitFor(() => expect(api.to(to('DELETE', 'memory'))).toHaveLength(1));
  });

  it('shows what it can do', async () => {
    const api = open({ [to('GET', 'start')]: start({ noChanges: 'An admin allows you answers only.' }) });
    await click('What it can do');
    expect(await screen.findByText('Asks an admin. It asks you before it changes anything.')).toBeInTheDocument();
    expect(screen.getByText('An admin allows you answers only.')).toBeInTheDocument();
    expect(api.to(to('GET', 'start'))).toHaveLength(1);
    await click('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says so when it has no tools', async () => {
    open({ [to('GET', 'start')]: start({ tools: [] }) });
    await click('What it can do');
    expect(await screen.findByText(/It can only answer/)).toBeInTheDocument();
  });

  it('keeps asking for an answer without a live stream', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = open({ [to('GET', 'chats/c1')]: detail({ messages: [message({ status: 'thinking', answer: '' })] }) }, '?chat=c1');
    await screen.findByText('Working on it…');
    api.set(to('GET', 'chats/c1'), detail());
    await act(() => vi.advanceTimersByTimeAsync(3100));
    expect(await screen.findByText('Write to your manager.')).toBeInTheDocument();
    vi.useRealTimers();
  });
});
