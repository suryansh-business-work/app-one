import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Message, SentNotice } from './api.ts';
import { Messages } from './Messages.tsx';
import { at, boss, click, confirm, grant, ME, nobody, open, tracked, type } from './test/fixtures.ts';

const message = (extra: Partial<Message> = {}): Message => ({ id: 'm1', at: at('2026-03-06'), from: 'manager', name: 'Ben Roy', text: 'Was Friday a visit?', ...extra });
const notice: SentNotice = { id: 'n1', title: 'New rules', text: 'Read them', from: 'Asha Rao', by: ME, at: at('2026-03-06'), to: ['ben@acme.com', 'ida@acme.com'], seen: ['ben@acme.com'] };
const THREADS = { threads: [{ email: 'ben@acme.com', name: 'Ben Roy', last: message({ from: 'person' }), unread: 2 }, { email: 'ida@acme.com', name: 'Ida Moe', last: null, unread: 0 }] };
const talk = (name: string, messages: Message[]) => ({ person: { email: '', name }, messages });

test('a person writes with the people who manage their time', async () => {
  const { api, sent } = open(<Messages title="Messages" />, tracked(), { 'GET me/messages': talk('Asha Rao', [message(), message({ id: 'm2', from: 'me', text: 'Yes, at Globex' })]), 'POST me/messages': {}, 'GET me/notices': { notices: [{ ...notice, seen: true }, { ...notice, id: 'n2', title: 'Office closed', seen: false }] } });
  const told = await screen.findByRole('list', { name: 'Notices' });
  expect(told).toHaveTextContent(/New rules.*Office closed.* · new$/);
  expect(await screen.findByText('Was Friday a visit?')).toBeInTheDocument();
  expect(screen.getByText(/^You ·/)).toBeInTheDocument();
  click('Send');
  expect(await screen.findByText('Write a message first')).toBeInTheDocument();
  type('Message', 'All day');
  api.set('GET /api/o/acme/me/messages', talk('Asha Rao', [message({ id: 'm3', from: 'me', text: 'All day' })]));
  click('Send');
  await waitFor(() => expect(sent('POST me/messages')[0]?.body).toEqual({ text: 'All day' }));
  await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue(''));
  expect(await screen.findByText('All day')).toBeInTheDocument();
});

test('nobody was told anything yet', async () => {
  open(<Messages title="Messages" />, tracked(), { 'GET me/messages': talk('Asha Rao', []), 'GET me/notices': { notices: [] } });
  expect(await screen.findByText('There were no notices for you yet.')).toBeInTheDocument();
});

test('without access there is nobody to write to', async () => {
  const view = open(<Messages title="Messages" />, nobody());
  expect(await screen.findByText(/^Nothing is recorded about you/)).toBeInTheDocument();
  view.unmount();
  open(<Messages title="Messages" />, tracked({ access: grant({ active: false }) }));
  expect(await screen.findByText(/^Nothing is recorded about you/)).toBeInTheDocument();
});

test('a manager reads the conversations of the team, which takes the mark away', async () => {
  const { api, sent } = open(<Messages title="Messages" />, boss(), {
    'GET team/messages': THREADS, 'GET team/messages/ben%40acme.com': () => { api.set('GET /api/o/acme/team/messages', { threads: THREADS.threads.map((th) => ({ ...th, unread: 0 })) }); return talk('Ben Roy', [message({ from: 'person' })]); },
    'GET team/messages/ida%40acme.com': talk('Ida Moe', []), 'POST team/messages/ida%40acme.com': {},
  });
  const people = await screen.findByRole('list', { name: 'People' });
  expect(within(people).getByRole('img', { name: '2 new messages' })).toBeInTheDocument();
  expect(within(people).getByText('No messages yet')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('img', { name: '2 new messages' })).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /Ida Moe/ }));
  expect(await screen.findByText('No messages yet.')).toBeInTheDocument();
  type('Message', 'Hello');
  click('Send');
  await waitFor(() => expect(sent('POST team/messages/ida%40acme.com')[0]?.body).toEqual({ text: 'Hello' }));
  click('My manager', 'tab');
  expect(await screen.findByText(/^Nothing is recorded about you/)).toBeInTheDocument();
});

test('a team of nobody', async () => {
  const view = open(<Messages title="Messages" />, boss(), { 'GET team/messages': { threads: [] } });
  expect(await screen.findByText('Nobody but you tracks time yet.')).toBeInTheDocument();
  view.unmount();
  open(<Messages title="Messages" />, nobody({ leads: true }), { 'GET team/messages': { threads: [] } });
  expect(await screen.findByText('Nobody you manage tracks time yet.')).toBeInTheDocument();
});

test('notices are sent to some or everybody, and can be taken back', async () => {
  const { api, sent } = open(<Messages title="Messages" />, boss(), {
    'GET team/messages': THREADS, 'GET team/messages/ben%40acme.com': talk('Ben Roy', []), 'GET team/notices': { notices: [] }, 'POST team/notices': {}, 'DELETE team/notices/n1': { status: 500, body: { error: 'Not now' } },
  });
  fireEvent.click(await screen.findByRole('tab', { name: 'Notices' }));
  expect(await screen.findByText('No notices were sent yet.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'New notice' })).toBeEnabled());
  click('New notice');
  type(/^Title/, 'New rules');
  type(/^Text/, 'Read them');
  const people = screen.getByRole('combobox', { name: 'For' });
  fireEvent.mouseDown(people);
  fireEvent.click(await screen.findByRole('option', { name: 'Ida Moe' }));
  api.set('GET /api/o/acme/team/notices', { notices: [notice] });
  click('Send');
  await waitFor(() => expect(sent('POST team/notices')[0]?.body).toEqual({ title: 'New rules', text: 'Read them', to: ['ida@acme.com'] }));
  expect(await screen.findByText(/seen by 1 of 2/)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('New notice');
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  click('Take back New rules');
  await confirm('Cancel');
  click('Take back New rules');
  await confirm('Take back');
  expect(await screen.findByText('Not now')).toBeInTheDocument();
  api.set('DELETE /api/o/acme/team/notices/n1', {});
  api.set('GET /api/o/acme/team/notices', { notices: [] });
  click('Take back New rules');
  await confirm('Take back');
  expect(await screen.findByText('No notices were sent yet.')).toBeInTheDocument();
});
