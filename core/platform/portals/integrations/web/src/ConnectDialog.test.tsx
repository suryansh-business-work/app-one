import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConnectDialog, fieldProblem } from './ConnectDialog.tsx';
import type { Connection, Provider, ProviderField, Slot } from './types.ts';

const CREATE = 'POST /api/o/acme/connections';
const UPDATE = 'PUT /api/o/acme/connections/c1';

const token: ProviderField = { key: 'public_token', label: 'Public token (pk.)', secret: false, required: true, pattern: '^pk\\.' };

const mapbox: Provider = {
  id: 'mapbox',
  name: 'Mapbox',
  category: 'maps',
  color: '#000000',
  icon: null,
  auth: 'key',
  summary: 'Mapbox maps and geocoding.',
  docs: 'https://docs.mapbox.com',
  fields: [token],
};

/** A provider with one field of every kind. */
const whatsapp: Provider = {
  id: 'meta-whatsapp',
  name: 'WhatsApp Cloud',
  category: 'whatsapp',
  color: '#25d366',
  icon: 'whatsapp',
  auth: 'key',
  summary: 'Meta WhatsApp Cloud API.',
  docs: 'https://developers.facebook.com/docs/whatsapp',
  setup: ['Create a Meta app.', 'Add WhatsApp to it.'],
  fields: [
    { key: 'access_token', label: 'Access token', secret: true, required: true, help: 'A system user token.' },
    { key: 'phone_id', label: 'Phone number ID', secret: false, required: true, type: 'number', placeholder: '1234' },
    { key: 'region', label: 'Region', secret: false, required: true, type: 'select', options: ['eu', 'us'], default: 'eu' },
    { key: 'webhook', label: 'Webhook URL', secret: false, required: false, type: 'url' },
    { key: 'kind', label: 'Kind', secret: false, required: false, type: 'select' },
  ],
};

const gmail: Provider = {
  id: 'gmail',
  name: 'Gmail',
  category: 'email',
  color: '#ea4335',
  icon: 'gmail',
  auth: 'oauth',
  summary: 'Send as a Google account.',
  docs: 'https://developers.google.com/gmail',
  fields: [{ key: 'client_id', label: 'Client ID', secret: false, required: true }],
};

const whatsappSlot: Slot = { id: 'whatsapp', name: 'WhatsApp', summary: 'Messages' };

const saved: Connection = {
  id: 'c1',
  provider: 'meta-whatsapp',
  slot: 'whatsapp',
  name: 'Sales WhatsApp',
  config: { phone_id: '555', region: 'us' },
  secretKeys: ['access_token'],
  portals: ['crm'],
  isDefault: true,
  active: true,
  inUse: true,
  status: 'connected',
  statusMessage: null,
  account: null,
  tokenExpiresAt: null,
  lastTest: null,
  createdAt: null,
  version: 4,
  readable: true,
};

function open(provider: Provider, extra: Partial<Parameters<typeof ConnectDialog>[0]> = {}) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  renderPage(<ConnectDialog org="acme" provider={provider} slot={undefined} redirectUri="https://app.dashapp.cloud/oauth" onClose={onClose} onSaved={onSaved} {...extra} />);
  return { onSaved, onClose };
}

describe('Provider field patterns', () => {
  it('match like a JavaScript RegExp, not a whole-value HTML pattern', () => {
    expect(fieldProblem(token, 'pk.eyJ1IjoiYWNtZSJ9.abc')).toBeUndefined();
    expect(fieldProblem(token, 'sk.eyJ1IjoiYWNtZSJ9.abc')).toBe('Public token (pk.) does not look right.');
    expect(fieldProblem(token, '')).toBeUndefined();
    expect(fieldProblem({ ...token, pattern: undefined }, 'anything')).toBeUndefined();
  });

  it('leave a pattern the browser cannot read to the server', () => {
    expect(fieldProblem({ ...token, pattern: '(' }, 'anything')).toBeUndefined();
  });

  it('accepts a valid Mapbox token and refuses a secret one before sending', async () => {
    const api = mockApi({ [CREATE]: { id: 'c1' } });
    const { onSaved } = open(mapbox);
    const input = screen.getByLabelText(/Public token/);
    expect(input).not.toHaveAttribute('pattern');
    fireEvent.change(input, { target: { value: 'sk.secret' } });
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('Public token (pk.) does not look right.')).toBeInTheDocument();
    expect(api.to(CREATE)).toHaveLength(0);
    fireEvent.change(input, { target: { value: 'pk.eyJ1IjoiYWNtZSJ9.abc' } });
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(api.to(CREATE)[0]?.body).toMatchObject({ provider: 'mapbox', values: { public_token: 'pk.eyJ1IjoiYWNtZSJ9.abc' } });
  });
});

describe('Connect dialog', () => {
  it('shows the setup steps and every kind of field, and sends a new connection limited to the ticked portals', async () => {
    const api = mockApi({ [CREATE]: { ...saved, id: 'c9' } });
    const { onSaved } = open(whatsapp, { slot: whatsappSlot });
    expect(screen.getByRole('heading', { name: 'Connect WhatsApp Cloud' })).toBeInTheDocument();
    expect(screen.getByText('Before you start')).toBeInTheDocument();
    expect(screen.getByText('Add WhatsApp to it.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Developer docs/ })).toHaveAttribute('href', 'https://developers.facebook.com/docs/whatsapp');
    expect(screen.queryByLabelText(/Redirect URI/)).not.toBeInTheDocument();
    expect(screen.getByText('A system user token.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Access token/)).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText(/Phone number ID/)).toHaveAttribute('type', 'number');
    expect(screen.getByLabelText(/Phone number ID/)).toHaveAttribute('placeholder', '1234');
    expect(screen.getByLabelText(/Webhook URL/)).toHaveAttribute('type', 'url');
    expect(screen.getByText(/Default for WhatsApp/)).toBeInTheDocument();
    expect(screen.getByText('Every portal. Tick some to limit it.')).toBeInTheDocument();
    // The select starts on the provider's default.
    expect(screen.getByRole('combobox', { name: /Region/ })).toHaveTextContent('eu');
    await userEvent.click(screen.getByRole('combobox', { name: /Region/ }));
    await userEvent.click(screen.getByRole('option', { name: 'us' }));

    fireEvent.change(screen.getByLabelText(/Connection name/), { target: { value: '  Sales line  ' } });
    fireEvent.change(screen.getByLabelText(/Access token/), { target: { value: 'EAAB' } });
    fireEvent.change(screen.getByLabelText(/Phone number ID/), { target: { value: '42' } });
    await userEvent.click(screen.getByRole('checkbox', { name: 'CRM' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'HR' }));
    expect(screen.getByText('Only the 2 ticked.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'HR' }));
    expect(screen.getByText('Only the 1 ticked.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Integrations' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch'));

    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'c9' })));
    expect(api.to(CREATE)[0]?.body).toEqual({
      provider: 'meta-whatsapp',
      name: 'Sales line',
      values: { access_token: 'EAAB', phone_id: '42', region: 'us', webhook: '', kind: '' },
      portals: ['crm'],
      isDefault: true,
    });
  });

  it('edits a connection: shows saved values, keeps a blank secret and sends the version', async () => {
    const api = mockApi({ [UPDATE]: saved });
    const { onSaved, onClose } = open(whatsapp, { connection: saved });
    expect(screen.getByRole('heading', { name: 'Edit Sales WhatsApp' })).toBeInTheDocument();
    expect(screen.getByText('Default for this slot')).toBeInTheDocument();
    const secret = screen.getByLabelText(/Access token/);
    expect(secret).toHaveValue('');
    expect(secret).toHaveAttribute('placeholder', '••••••••');
    expect(secret).not.toBeRequired();
    expect(screen.getByText('Saved. Leave blank to keep it.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Phone number ID/)).toHaveValue(555);
    expect(screen.getByRole('combobox', { name: /Region/ })).toHaveTextContent('us');
    expect(screen.getByRole('checkbox', { name: 'CRM' })).toBeChecked();
    expect(screen.getByRole('switch')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    const body = api.to(UPDATE)[0]?.body as { values: Record<string, string>; version: number };
    expect(body.values).not.toHaveProperty('access_token');
    expect(body.values).toMatchObject({ phone_id: '555', region: 'us' });
    expect(body.version).toBe(4);
  });

  it('tells the person when someone else saved the connection first', async () => {
    mockApi({ [UPDATE]: { status: 409, body: { error: 'Version conflict' } } });
    const { onSaved } = open(whatsapp, { connection: saved });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone else changed this connection. Close and open it again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("puts the server's field errors on the fields", async () => {
    mockApi({ [CREATE]: { status: 400, body: { error: 'Check the highlighted fields.', fields: { name: 'Name is taken.', portals: 'Pick a portal that exists.' } } } });
    open(mapbox);
    fireEvent.change(screen.getByLabelText(/Public token/), { target: { value: 'pk.ok' } });
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(screen.getByText('Name is taken.')).toBeInTheDocument();
    expect(screen.getByText('Pick a portal that exists.')).toBeInTheDocument();
  });

  it('shows a network failure', async () => {
    mockApi({
      [CREATE]: () => {
        throw new Error('Network down');
      },
    });
    open(mapbox);
    fireEvent.change(screen.getByLabelText(/Public token/), { target: { value: 'pk.ok' } });
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('Network down')).toBeInTheDocument();
  });

  it('shows "Saving…" and cannot be closed while it saves', async () => {
    let finish: (value: Response) => void = () => undefined;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (finish = resolve)));
    const { onClose } = open(mapbox);
    fireEvent.change(screen.getByLabelText(/Public token/), { target: { value: 'pk.ok' } });
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    finish(new Response(JSON.stringify(saved), { status: 200 }));
  });

  it('shows a sign-in provider its redirect URI to copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    mockApi({});
    open(gmail);
    expect(screen.getByLabelText(/Redirect URI/)).toHaveValue('https://app.dashapp.cloud/oauth');
    expect(screen.queryByText('Before you start')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save and authorize' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy the redirect URI' }));
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('https://app.dashapp.cloud/oauth'));
    fireEvent.mouseOver(screen.getByRole('button', { name: 'Copy the redirect URI' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Copied');
    expect(within(screen.getByRole('dialog')).getByText('Send as a Google account.')).toBeInTheDocument();
  });
});
