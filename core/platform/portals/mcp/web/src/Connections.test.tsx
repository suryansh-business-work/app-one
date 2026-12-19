import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Connections } from './Connections.tsx';
import { Tokens } from './Tokens.tsx';
import { API, click, clipboard, closed, connect, connection, connections, OFF, pick, show, type } from './test/fixtures.ts';

const LIST = `GET ${API}/connections`;
const INFO = `GET ${API}/connect`;
const last = (api: ReturnType<typeof mockApi>) => Object.fromEntries(api.to(LIST).at(-1)!.query);
const sayYes = async () => fireEvent.click(await screen.findByRole('button', { name: 'Stop it' }));

test('owners see everybody’s apps, narrow them down and look at one', async () => {
  const items = [
    connection({ lastUsedAt: '2026-12-10T10:00:00Z' }),
    connection({ id: 'c2', name: 'Old app', access: 'write', status: 'revoked', portals: ['crm', 'gone'], returnsTo: 'other.example', endedBy: 'asha@acme.com', endedWhy: 'Removed here.' }),
  ];
  const api = mockApi({ [LIST]: connections(items, { total: 60 }), [INFO]: connect() });
  show(<Connections title="Connected apps" />);
  expect(await screen.findByRole('cell', { name: 'CRM, gone' })).toBeInTheDocument();
  expect(last(api)).toEqual({ 'f.status': 'active', 'f.kind': 'app', page: '1', pageSize: '25' });
  expect(screen.queryByRole('button', { name: 'Stop Old app' })).toBeNull();
  click('Go to next page');
  await waitFor(() => expect(last(api)).toMatchObject({ page: '2' }));
  type('Search', ' cla ');
  click('Only mine', 'switch');
  await pick('Status', 'All');
  await waitFor(() => expect(last(api)).toEqual({ q: 'cla', 'f.kind': 'app', mine: '1', page: '1', pageSize: '25' }));
  click('Details of Old app');
  const dialog = within(await screen.findByRole('dialog'));
  for (const text of ['AI app', 'other.example', 'Removed here.', 'Ended by', 'Read and change']) expect(dialog.getByText(text)).toBeInTheDocument();
  expect(dialog.queryByRole('button', { name: 'Stop' })).toBeNull();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('stops an app after a yes, from the list and from its details', async () => {
  const api = mockApi({ [LIST]: connections([connection()]), [INFO]: connect(), [`POST ${API}/connections/c1/revoke`]: connection({ status: 'revoked' }) });
  show(<Connections title="Connected apps" />);
  await screen.findByText('Claude');
  click('Stop Claude');
  expect(await screen.findByText('Stop “Claude”?')).toBeInTheDocument();
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(api.calls.filter((c) => c.method === 'POST')).toEqual([]);
  click('Details of Claude');
  click('Stop');
  api.set(LIST, connections([]));
  await sayYes();
  expect(await screen.findByText('“Claude” no longer has access.')).toBeInTheDocument();
  expect(await screen.findByText('No AI app is connected yet.')).toBeInTheDocument();
});

test('a member sees only their own, and reads why a stop or a load failed', async () => {
  const api = mockApi({
    [LIST]: connections([connection({ access: 'write' })], { all: false }), [INFO]: { status: 500 },
    [`POST ${API}/connections/c1/revoke`]: { status: 404, body: { error: 'No such connection.' } },
  });
  const page = show(<Connections title="Connected apps" />, 'member');
  expect(await screen.findByRole('cell', { name: 'crm' })).toBeInTheDocument();
  expect(screen.queryByText('asha@acme.com')).toBeNull();
  expect(screen.queryByRole('switch', { name: 'Only mine' })).toBeNull();
  click('Stop Claude');
  await sayYes();
  expect(await screen.findByText('No such connection.')).toBeInTheDocument();
  page.unmount();
  api.set(LIST, { status: 500, body: { error: 'Down' } });
  show(<Connections title="Connected apps" />);
  expect(await screen.findByText('Down')).toBeInTheDocument();
  api.set(LIST, connections([]));
  click('Try again');
  expect(await screen.findByText('No AI app is connected yet.')).toBeInTheDocument();
  await pick('Status', 'Expired');
  expect(await screen.findByText('Nothing matches.')).toBeInTheDocument();
});

test('makes a token, shows it once and forgets it', async () => {
  const copied = clipboard();
  const TOKENS = `POST ${API}/tokens`;
  const api = mockApi({
    [LIST]: connections([]), [INFO]: connect(),
    [TOKENS]: { status: 422, body: { error: 'Please check the form.', fields: { days: 'Choose how long it works.', write: 'Not now.' } } },
  });
  show(<Tokens title="Personal tokens" />);
  expect(await screen.findByText('No tokens yet.')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'New token' })).toBeEnabled());
  click('New token');
  click('Make token');
  expect(await screen.findByText('Say what it is for.')).toBeInTheDocument();
  expect(screen.getByText('Choose at least one portal.')).toBeInTheDocument();
  expect(api.to(TOKENS)).toEqual([]);
  type(/^Name/, 'Weekly report');
  expect(screen.getByRole('checkbox', { name: 'HR' })).toBeDisabled();
  click('CRM', 'checkbox');
  click('CRM', 'checkbox');
  click('CRM', 'checkbox');
  click('It may also change data', 'switch');
  await pick('Works for', '7 days');
  click('Make token');
  expect(await screen.findByText('Not now.')).toBeInTheDocument();
  expect(screen.getByText('Choose how long it works.')).toBeInTheDocument();
  expect(api.to(TOKENS)[0]!.body).toEqual({ name: 'Weekly report', portals: ['crm'], write: true, days: 7 });
  api.set(TOKENS, { status: 201, body: { connection: connection({ kind: 'token' }), token: 'dmcp_secret' } });
  api.set(LIST, connections([connection({ kind: 'token', name: 'Weekly report', returnsTo: null })]));
  click('Make token');
  expect(await screen.findByText('Copy it now. It is shown only this once.')).toBeInTheDocument();
  click('Copy Token');
  await waitFor(() => expect(copied).toHaveBeenCalledWith('dmcp_secret'));
  expect(screen.getByLabelText('Header')).toHaveTextContent('Authorization: Bearer dmcp_secret');
  click('I have copied it');
  await waitFor(() => expect(screen.queryByText(/dmcp_secret/)).toBeNull());
  click('Details of Weekly report');
  expect(await screen.findByText('Personal token')).toBeInTheDocument();
  click('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('a token may only read where the organization says so, and none is made where apps are off', async () => {
  const api = mockApi({ [LIST]: connections([]), [INFO]: connect({ readOnly: true }) });
  const page = show(<Tokens title="Personal tokens" />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'New token' })).toBeEnabled());
  click('New token');
  expect(screen.getByRole('switch', { name: 'It may also change data' })).toBeDisabled();
  expect(screen.getByText('Acme Corp lets AI apps only read.')).toBeInTheDocument();
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  page.unmount();
  api.set(INFO, closed());
  show(<Tokens title="Personal tokens" />);
  expect(await screen.findByText(OFF)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New token' })).toBeDisabled();
});
