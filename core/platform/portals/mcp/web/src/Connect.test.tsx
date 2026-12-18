import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen, waitFor } from '@testing-library/react';
import { Connect } from './Connect.tsx';
import { addressOf, Guide } from './Guide.tsx';
import { connectorName, GUIDES } from './guides.ts';
import { API, click, clipboard, connect, pick, show, type } from './test/fixtures.ts';

const URL_OF = `GET ${API}/connect`;

test('starts with a portal that works, copies its address and shows the steps of each app', async () => {
  const copied = clipboard();
  mockApi({ [URL_OF]: connect() });
  show(<Connect title="Connect an AI app" />);
  expect(await screen.findByLabelText('Address of CRM')).toHaveTextContent('https://crm.example.com/mcp');
  click('Copy Address of CRM');
  expect(await screen.findByText('Copied.')).toBeInTheDocument();
  expect(copied).toHaveBeenCalledWith('https://crm.example.com/mcp');
  expect(screen.getByText(/choose “Add custom connector”/)).toBeInTheDocument();
  click('Claude Code', 'tab');
  expect(screen.getByLabelText('Command')).toHaveTextContent('claude mcp add --transport http dashapp-crm https://crm.example.com/mcp');
  expect(screen.queryByText(/On a Team or Enterprise plan/)).toBeNull();
  expect(screen.getByRole('link', { name: 'See connected apps' })).toHaveAttribute('href', '/o/acme/connections');
});

test('says why a portal cannot be used, and that apps may only read', async () => {
  mockApi({ [URL_OF]: connect({ readOnly: true }) });
  show(<Connect title="Connect an AI app" />);
  expect(await screen.findByText('Acme Corp lets AI apps only read. They cannot change anything here.')).toBeInTheDocument();
  await pick('Portal', 'HR');
  expect(screen.getByText('You cannot open HR.')).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Address of/)).toBeNull();
});

test('shows a portal that does not work when none does, no portals, and a failed load', async () => {
  const api = mockApi({ [URL_OF]: connect({ portals: [connect().portals[0]!] }) });
  const first = show(<Connect title="Connect" />);
  expect(await screen.findByText('You cannot open HR.')).toBeInTheDocument();
  first.unmount();
  api.set(URL_OF, connect({ portals: [] }));
  const second = show(<Connect title="Connect" />);
  expect(await screen.findByText('You have no portals to connect yet.')).toBeInTheDocument();
  second.unmount();
  api.set(URL_OF, { status: 500, body: { error: 'Down' } });
  show(<Connect title="Connect" />);
  expect(await screen.findByText('Down')).toBeInTheDocument();
  api.set(URL_OF, connect());
  click('Try again');
  expect(await screen.findByLabelText('Address of CRM')).toBeInTheDocument();
});

test('every settings file names the connection and its address', () => {
  const place = { id: 'crm', name: 'CRM', url: 'https://crm.example.com/mcp' };
  expect(connectorName(place)).toBe('dashapp-crm');
  const files = GUIDES.flatMap((g) => g.copy?.(place) ?? []).map((c) => c.text);
  expect(files).toHaveLength(6);
  for (const text of files.filter((f) => !f.startsWith('Authorization'))) {
    expect(text).toContain(place.url);
    expect(text).toContain('dashapp-crm');
  }
  expect(JSON.parse(files[2]!)).toEqual({ servers: { 'dashapp-crm': { type: 'http', url: place.url } } });
});

test('the public guide works out a portal’s address from its own', async () => {
  clipboard(false);
  expect(addressOf('https://mcp.example.com', 'hr')).toBe('https://hr.example.com/mcp');
  expect(addressOf('http://localhost:9124', 'hr')).toBe('http://localhost:9124/mcp');
  render(<Guide origin="https://mcp.example.com" />);
  expect(screen.getByLabelText('Address')).toHaveTextContent('https://crm.example.com/mcp');
  type('Portal', 'Sup port/');
  expect(screen.getByLabelText('Address')).toHaveTextContent('https://support.example.com/mcp');
  type('Portal', '');
  expect(screen.getByLabelText('Address')).toHaveTextContent('https://crm.example.com/mcp');
  click('Copy Address');
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Could not copy.'));
});
