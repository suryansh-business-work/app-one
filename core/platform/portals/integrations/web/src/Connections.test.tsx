import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Connections } from './Connections.tsx';
import { custom } from './custom.tsx';
import { Guide } from './Guide.tsx';
import type { Connection, Provider, Registry } from './types.ts';

const REGISTRY = 'GET /api/integrations/providers';
const LIST = 'GET /api/o/acme/connections';
const MAPS = 'GET /api/o/acme/maps';

const provider = (p: Partial<Provider> & Pick<Provider, 'id' | 'name' | 'category'>): Provider => ({
  color: '#123456',
  icon: null,
  auth: 'key',
  summary: `${p.name} summary.`,
  docs: `https://docs.example.com/${p.id}`,
  fields: [],
  ...p,
});

const resend = provider({ id: 'resend', name: 'Resend', category: 'email', icon: 'resend' });
const gmail = provider({ id: 'gmail', name: 'Gmail', category: 'email', icon: 'gmail', auth: 'oauth' });
const mapbox = provider({ id: 'mapbox', name: 'Mapbox', category: 'maps', icon: 'not-bundled' });
const msg91 = provider({ id: 'msg91', name: 'MSG91', category: 'sms', monogram: 'MSG' });
const webhook = provider({ id: 'webhook', name: 'Plain / webhook', category: 'chat', auth: 'none' });

const registry: Registry = {
  redirectPath: '/oauth',
  redirectUri: 'https://integrations.dashapp.cloud/oauth',
  categories: [
    { id: 'email', name: 'Email', summary: 'Email providers' },
    { id: 'maps', name: 'Maps', summary: 'Map providers' },
    { id: 'sms', name: 'SMS', summary: 'SMS providers' },
    { id: 'chat', name: 'Chat', summary: 'Chat providers' },
  ],
  providers: [resend, gmail, mapbox, msg91, webhook],
};

const conn = (c: Partial<Connection> & Pick<Connection, 'id' | 'provider' | 'name'>): Connection => ({
  config: {},
  secretKeys: [],
  portals: [],
  isDefault: false,
  status: 'connected',
  statusMessage: null,
  account: null,
  tokenExpiresAt: null,
  lastTest: null,
  createdAt: null,
  version: 1,
  readable: true,
  ...c,
});

const ops = conn({ id: 'c1', provider: 'resend', name: 'Ops mail', isDefault: true, account: { email: 'ops@acme.com' }, portals: ['crm'] });
const signIn = conn({ id: 'c2', provider: 'gmail', name: 'Sales Gmail', status: 'needs-authorization', statusMessage: 'Sign in again', portals: ['crm', 'hr'] });
const maps = conn({ id: 'c3', provider: 'mapbox', name: 'Company map', lastTest: { ok: true, message: 'Token works', at: 1 } });
const gone = conn({ id: 'c4', provider: 'retired', name: 'Old provider' });
const support = conn({ id: 'c5', provider: 'gmail', name: 'Support Gmail', account: { page_name: '', username: 'support' } });
const odd = conn({ id: 'c6', provider: 'msg91', name: 'OTP line', status: 'paused' as Connection['status'], lastTest: { ok: false, message: 'Bad key', at: 1 } });

const all = [ops, signIn, maps, gone, support, odd];

function routes(extra: Record<string, unknown> = {}) {
  return mockApi({ [REGISTRY]: registry, [LIST]: { connections: all, canManage: true }, [MAPS]: { map: null }, ...extra });
}

const row = (name: string) => screen.getByText(name).closest<HTMLElement>('.MuiStack-root')!.parentElement!.parentElement!;

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('Connections', () => {
  it('shows a loading spinner, then the connections and providers', async () => {
    routes();
    renderPage(<Connections title="Connections" />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Connections' })).toBeInTheDocument();

    // Rows: account, portals, status and the problem of a connection that is not connected.
    expect(screen.getByText('Resend · ops@acme.com · 1 portal')).toBeInTheDocument();
    expect(screen.getByText('Gmail · 2 portals · Sign in again')).toBeInTheDocument();
    expect(screen.getByText('Mapbox · every portal')).toBeInTheDocument();
    expect(screen.getByText('Mapbox · every portal')).toHaveAttribute('title', 'Token works');
    expect(screen.getByText('Gmail · support · every portal')).toBeInTheDocument();
    expect(screen.getByText('MSG91 · every portal · Bad key')).toBeInTheDocument();
    expect(screen.queryByText('Old provider')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Default')).toBeInTheDocument();
    expect(screen.getAllByText('Connected')).toHaveLength(3);
    expect(screen.getByText('Needs authorization')).toBeInTheDocument();
    // An unknown status reads as an error.
    expect(screen.getByText('Error')).toBeInTheDocument();

    // Buttons by kind: sign-in providers not yet signed in authorize, maps cannot send a test.
    expect(within(row('Sales Gmail')).getByRole('button', { name: 'Authorize' })).toBeInTheDocument();
    expect(within(row('Sales Gmail')).queryByRole('button', { name: 'Send test' })).not.toBeInTheDocument();
    expect(within(row('Company map')).getByRole('button', { name: 'Test' })).toBeInTheDocument();
    expect(within(row('Company map')).queryByRole('button', { name: 'Send test' })).not.toBeInTheDocument();
    expect(within(row('Ops mail')).getByRole('button', { name: 'Send test' })).toBeInTheDocument();

    // Channel tabs count connected connections.
    expect(screen.getByRole('tab', { name: 'Email providers' })).toHaveTextContent('Email · 2');
    expect(screen.getByRole('tab', { name: 'Map providers' })).toHaveTextContent('Maps · 1');
    expect(screen.getByRole('tab', { name: 'SMS providers' })).toHaveTextContent(/^SMS$/);
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');

    // Provider cards: connected count, auth kind, docs.
    expect(screen.getAllByLabelText('1 connected')).toHaveLength(3);
    expect(screen.getAllByText(/^Sign in ·/)).toHaveLength(1);
    expect(screen.getAllByText(/^API key ·/)).toHaveLength(3);
    expect(screen.getAllByText(/^No key ·/)).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Docs' })[0]).toHaveAttribute('href', 'https://docs.example.com/resend');
    // Monograms: the provider's own, or the initials of its name.
    expect(screen.getAllByText('MSG')).toHaveLength(2);
    expect(screen.getByText('PW')).toBeInTheDocument();
    // A brand icon this page does not bundle falls back to the initials.
    expect(screen.getAllByText('M')).toHaveLength(2);
  });

  it('filters by channel', async () => {
    routes();
    renderPage(<Connections title="Connections" />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Map providers' }));
    expect(screen.getByRole('tab', { name: 'Map providers' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Company map')).toBeInTheDocument();
    expect(screen.queryByText('Ops mail')).not.toBeInTheDocument();
    expect(screen.queryByText('Resend')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Chat providers' }));
    expect(screen.getByText('Nothing connected here yet. Pick a provider below.')).toBeInTheDocument();
    expect(screen.getByText('Plain / webhook')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'All' }));
    expect(screen.getByText('Ops mail')).toBeInTheDocument();
  });

  it('shows a member the connections without any way to change them', async () => {
    mockApi({ [REGISTRY]: registry, [LIST]: { connections: [], canManage: false }, [MAPS]: { map: null } });
    renderPage(<Connections title="Connections" />);
    expect(await screen.findByText('Nothing connected here yet. Ask an organization owner or admin to connect a provider.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect' })).not.toBeInTheDocument();
  });

  it('shows why the providers could not load', async () => {
    mockApi({ [REGISTRY]: { status: 500, body: { error: 'Registry down' } }, [LIST]: { connections: [], canManage: true } });
    renderPage(<Connections title="Connections" />);
    expect(await screen.findByText('Registry down')).toBeInTheDocument();
  });

  it('shows why the connections could not load', async () => {
    mockApi({ [REGISTRY]: registry, [LIST]: { status: 403, body: { error: 'Not in this organization' } } });
    renderPage(<Connections title="Connections" />);
    expect(await screen.findByText('Not in this organization')).toBeInTheDocument();
  });

  it('tests a connection and shows the result, then closes the notice', async () => {
    const api = routes({ 'POST /api/o/acme/connections/c1/test': { ok: true, message: 'Resend accepted the key.', connection: ops } });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Ops mail');
    await userEvent.click(within(row('Ops mail')).getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('Resend accepted the key.')).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/connections/c1/test')).toHaveLength(1);
    // The list and the map preview reload.
    await vi.waitFor(() => expect(api.to(LIST).length).toBeGreaterThan(1));
    expect(api.to(MAPS).some((c) => c.query.get('v') === '1')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByText('Resend accepted the key.')).not.toBeInTheDocument());
  });

  it('shows a failed test as an error, and Escape closes it', async () => {
    routes({ 'POST /api/o/acme/connections/c1/test': { status: 502, body: { error: 'Resend refused the key.' } } });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Ops mail');
    await userEvent.click(within(row('Ops mail')).getByRole('button', { name: 'Test' }));
    const alert = await screen.findByText('Resend refused the key.');
    expect(alert.closest('.MuiAlert-root')).toHaveClass('MuiAlert-colorError');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByText('Resend refused the key.')).not.toBeInTheDocument());
  });

  it('sends a sign-in provider to its consent screen', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, search: '', pathname: '/', assign });
    routes({ 'POST /api/o/acme/connections/c2/authorize': { url: 'https://accounts.google.com/consent' } });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Sales Gmail');
    await userEvent.click(within(row('Sales Gmail')).getByRole('button', { name: 'Authorize' }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/consent'));
  });

  it('offers edit, send test, authorize again and remove in the menu', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, search: '', pathname: '/', assign });
    const api = routes({
      'POST /api/o/acme/connections/c5/authorize': { url: 'https://accounts.google.com/again' },
      'PUT /api/o/acme/connections/c5': support,
      'POST /api/o/acme/connections/c5/test': { ok: true, message: 'Gmail works.', connection: support },
      'POST /api/o/acme/connections/c5/send': { ok: true, message: 'Sent.' },
      'DELETE /api/o/acme/connections/c5': { status: 204 },
    });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Support Gmail');
    const more = () => screen.getByRole('button', { name: 'More for Support Gmail' });

    // Escape closes the menu.
    await userEvent.click(more());
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

    // Authorize again.
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Authorize again' }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/again'));

    // Edit, cancel; edit, save: a connected sign-in connection is tested after saving.
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Edit Support Gmail' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Redirect URI/)).toHaveValue('https://integrations.dashapp.cloud/oauth');
    expect(screen.getByText(/Default for Email/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit Support Gmail' })).not.toBeInTheDocument());
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Gmail works.')).toBeInTheDocument();
    expect(api.to('PUT /api/o/acme/connections/c5')).toHaveLength(1);

    // Send test from the menu, then from the row; sending reloads the list.
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Send test' }));
    expect(screen.getByRole('heading', { name: 'Send a test · Support Gmail' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: /Send a test/ })).not.toBeInTheDocument());
    await userEvent.click(within(row('Support Gmail')).getByRole('button', { name: 'Send test' }));
    const lists = api.to(LIST).length;
    fireEvent.change(screen.getByLabelText(/To \(email\)/), { target: { value: 'a@acme.com' } });
    fireEvent.change(screen.getByLabelText(/Subject/), { target: { value: 'Hi' } });
    fireEvent.change(screen.getByLabelText(/Message/), { target: { value: 'Body' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/^Sent\./)).toBeInTheDocument();
    await vi.waitFor(() => expect(api.to(LIST).length).toBeGreaterThan(lists));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Remove: cancel, Escape, then confirm.
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(screen.getByRole('heading', { name: 'Remove Support Gmail?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Remove Support Gmail?' })).not.toBeInTheDocument());
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('heading', { name: 'Remove Support Gmail?' })).not.toBeInTheDocument());
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Support Gmail removed.')).toBeInTheDocument();
    expect(api.to('DELETE /api/o/acme/connections/c5')).toHaveLength(1);
  });

  it('authorizes a new sign-in connection right after it is saved', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, search: '', pathname: '/', assign });
    const created = conn({ id: 'c7', provider: 'gmail', name: 'Gmail', status: 'needs-authorization' });
    routes({ 'POST /api/o/acme/connections': created, 'POST /api/o/acme/connections/c7/authorize': { url: 'https://accounts.google.com/new' } });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Ops mail');
    const card = screen.getByText('Gmail summary.').closest<HTMLElement>('.MuiCard-root')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Connect' }));
    expect(screen.getByRole('heading', { name: 'Connect Gmail' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save and authorize' }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/new'));
  });

  it('tests a new key connection right after it is saved', async () => {
    const created = conn({ id: 'c8', provider: 'msg91', name: 'MSG91', status: 'needs-authorization' });
    const api = routes({ 'POST /api/o/acme/connections': created, 'POST /api/o/acme/connections/c8/test': { ok: false, message: 'MSG91 refused the key.', connection: created } });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Ops mail');
    const card = screen.getByText('MSG91 summary.').closest<HTMLElement>('.MuiCard-root')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Connect' }));
    expect(screen.getByText(/Default for SMS/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('MSG91 refused the key.')).toBeInTheDocument();
    expect(api.to('POST /api/o/acme/connections/c8/test')).toHaveLength(1);
  });

  it('shows the result of a sign-in that came back to this page, and cleans the address', async () => {
    window.history.replaceState(null, '', '/o/acme?connected=c2');
    routes();
    renderPage(<Connections title="Connections" />);
    expect(await screen.findByText('Authorized. The connection is ready.')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('shows the error of a sign-in that came back to this page', async () => {
    window.history.replaceState(null, '', '/o/acme?error=The+person+declined');
    routes();
    renderPage(<Connections title="Connections" />);
    expect(await screen.findByText('The person declined')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('says authorization failed when the callback gives no reason', async () => {
    window.history.replaceState(null, '', '/o/acme?error=');
    routes();
    renderPage(<Connections title="Connections" />);
    expect(await screen.findByText('Authorization failed.')).toBeInTheDocument();
  });
});

describe('Map preview', () => {
  async function preview(map: unknown, tab?: string) {
    routes({ [MAPS]: { map } });
    renderPage(<Connections title="Connections" />);
    await screen.findByText('Ops mail');
    if (tab) await userEvent.click(screen.getByRole('tab', { name: tab }));
    return screen.findByText('Map preview');
  }

  it('shows the Google static map, with the map ID when set', async () => {
    await preview({ kind: 'google', key: 'AIza1', mapId: 'm1' });
    expect(screen.getByText(/Google Maps · default map for every portal/)).toBeInTheDocument();
    const src = new URL(screen.getByRole('img', { name: /Map preview\. If it is blank/ }).getAttribute('src')!);
    expect(src.origin + src.pathname).toBe('https://maps.googleapis.com/maps/api/staticmap');
    expect(src.searchParams.get('key')).toBe('AIza1');
    expect(src.searchParams.get('map_id')).toBe('m1');
  });

  it('leaves the map ID out when there is none', async () => {
    await preview({ kind: 'google', key: 'AIza1', mapId: '' }, 'Map providers');
    const src = new URL(screen.getByRole('img', { name: /Map preview\. If it is blank/ }).getAttribute('src')!);
    expect(src.searchParams.has('map_id')).toBe(false);
  });

  it('shows a Mapbox static map in its style, or the streets style', async () => {
    await preview({ kind: 'mapbox', token: 'pk.a b', style: 'mapbox://styles/acme/dark' });
    expect(screen.getByText(/Mapbox · default map/)).toBeInTheDocument();
    const src = screen.getByRole('img', { name: /Map preview\. If it is blank/ }).getAttribute('src')!;
    expect(src).toMatch(/^https:\/\/api\.mapbox\.com\/styles\/v1\/acme\/dark\/static\//);
    expect(src).toMatch(/access_token=pk\.a%20b$/);
  });

  it('uses the Mapbox streets style when none is set', async () => {
    await preview({ kind: 'mapbox', token: 'pk.x', style: '' });
    expect(screen.getByRole('img', { name: /Map preview\. If it is blank/ }).getAttribute('src')).toMatch(/styles\/v1\/mapbox\/streets-v12\/static/);
  });

  it('draws a Leaflet map with its tiles and plain-text attribution', async () => {
    await preview({ kind: 'leaflet', tileUrl: 'https://tiles.acme.com/{z}/{x}/{y}.png', attribution: '<b>Acme</b> tiles' });
    expect(screen.getByText(/Leaflet · default map/)).toBeInTheDocument();
    const box = screen.getByRole('img', { name: 'Map preview' });
    expect(box).toHaveClass('leaflet-container');
    expect(box.querySelector('.leaflet-control-attribution')).toHaveTextContent('<b>Acme</b> tiles');
    await vi.waitFor(() => expect(box.querySelector('img.leaflet-tile')?.getAttribute('src')).toMatch(/^https:\/\/tiles\.acme\.com\//));
  });

  it('uses OpenStreetMap tiles when Leaflet has no tile URL, and removes the map when hidden', async () => {
    await preview({ kind: 'leaflet', tileUrl: '', attribution: 'OSM' });
    const box = screen.getByRole('img', { name: 'Map preview' });
    await vi.waitFor(() => expect(box.querySelector('img.leaflet-tile')?.getAttribute('src')).toMatch(/^https:\/\/tile\.openstreetmap\.org\//));
    await userEvent.click(screen.getByRole('tab', { name: 'SMS providers' }));
    expect(screen.queryByText('Map preview')).not.toBeInTheDocument();
  });
});

describe('Guide', () => {
  it('explains how the other portals send through the connections', () => {
    renderPage(<Guide title="How it works" />);
    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument();
    for (const step of ['Connect', 'Test', 'Choose', 'Send']) expect(screen.getByText(step)).toBeInTheDocument();
    expect(screen.getByText('Social posts')).toBeInTheDocument();
    expect(screen.getByText(/Every send is logged under Deliveries/)).toBeInTheDocument();
  });

  it('is one of the custom pages, with Connections', () => {
    expect(custom).toEqual({ connections: Connections, guide: Guide });
  });
});
