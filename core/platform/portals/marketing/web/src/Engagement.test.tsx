import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CustomerInbox } from './CustomerInbox.tsx';
import { actionId } from './engagementApi.ts';
import { API, definition, member, owner } from './fixtures.ts';
import { PushDevices } from './PushDevices.tsx';

vi.setConfig({ testTimeout: 20_000 });
const E = `${API}/engagement`;
const summary = { devices: 3, people: 2, platforms: [{ platform: 'web', count: 2 }, { platform: 'ios', count: 1 }], sent: 8, read: 4, acted: 1 };
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 25 });
const broken = (error: string) => ({ status: 500, body: { error } });

describe('CustomerInbox', () => {
  const list = `GET ${API}/m/customer-notifications`;

  it('shows what was read and sends a notification', async () => {
    const api = mockApi({ [`GET ${E}/summary`]: summary, [list]: page([]), [`POST ${E}/notify`]: { status: 422, body: { error: 'Check the form', fields: { title: 'Title must be 3 to 120 characters' } } } });
    renderPage(<CustomerInbox title="Customer inbox" />, { definition, session: member });
    expect(await screen.findByText('50% of them')).toBeInTheDocument();
    expect(screen.queryByText('Connect your app or site')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send a notification' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Customers (email addresses)'), 'asha@x.com ben@x.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Title must be 3 to 120 characters')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Your table is ready');
    await userEvent.type(within(dialog).getByLabelText('Buttons (optional)'), "Yes, I'll come\nNo");
    api.set(`POST ${E}/notify`, { sent: ['asha@x.com'], leftOut: ['ben@x.com'] });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent to 1 person. Left out, because they turned notifications off: ben@x.com.')).toBeInTheDocument();
    expect(api.to(`POST ${E}/notify`).at(-1)?.body).toEqual({ to: ['asha@x.com', 'ben@x.com'], title: 'Your table is ready', body: '', link: '', actions: [{ id: 'yes-i-ll-come', label: "Yes, I'll come" }, { id: 'no', label: 'No' }] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    api.set(`POST ${E}/notify`, { sent: ['a@x.com', 'b@x.com'], leftOut: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Send a notification' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.to(`POST ${E}/notify`)).toHaveLength(3));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Send a notification' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('gives a manager the app key and makes a new one after asking', async () => {
    const api = mockApi({ [`GET ${E}/summary`]: { ...summary, sent: 0, read: 0 }, [list]: page([]), [`GET ${E}/app-key`]: broken('The key is not available'), [`POST ${E}/app-key`]: { key: 'new-key' } });
    renderPage(<CustomerInbox title="Customer inbox" />, { definition, session: owner });
    expect(await screen.findByText('Nothing sent yet')).toBeInTheDocument();
    expect(api.to(`GET ${E}/app-key`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Show the key' }));
    expect(await screen.findByText('The key is not available')).toBeInTheDocument();
    api.set(`GET ${E}/app-key`, { key: 'old-key' });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('old-key')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Make a new key' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(api.to(`POST ${E}/app-key`)).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    api.set(`GET ${E}/app-key`, { key: 'new-key' });
    await userEvent.click(screen.getByRole('button', { name: 'Make a new key' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Make a new key' }));
    expect(await screen.findByText('new-key')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    api.set(`POST ${E}/app-key`, broken('Could not make a key'));
    await userEvent.click(screen.getByRole('button', { name: 'Make a new key' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Make a new key' }));
    expect(await screen.findByText('Could not make a key')).toBeInTheDocument();
  });

  it('shows an error of the figures, and makes short button ids', async () => {
    mockApi({ [`GET ${E}/summary`]: broken('Figures are not available'), [list]: page([]) });
    renderPage(<CustomerInbox title="Customer inbox" />, { definition, session: member });
    expect(await screen.findByText('Figures are not available')).toBeInTheDocument();
    expect(actionId('  Open! ')).toBe('open');
  });
});

describe('PushDevices', () => {
  const device = record({ title: 'Chrome', person: 'asha@x.com', platform: 'web', token: 'secret-token', key: 'abc' }, { id: 'd1' });
  const unnamed = record({ title: 'Pixel', platform: 'android' }, { id: 'd2' });
  const views = { [`GET ${API}/views/marketing-push-devices`]: { items: [] } };

  it('lists the devices without their tokens, and forgets one after asking', async () => {
    const api = mockApi({ ...views, [`GET ${E}/summary`]: summary, [`GET ${API}/m/push-devices`]: page([device, unnamed]), [`POST ${E}/devices/d1/remove`]: {}, [`POST ${E}/devices/d2/remove`]: broken('It is gone already') });
    renderPage(<PushDevices title="Push devices" />, { definition, session: member });
    expect(await screen.findByText('Of 2 known customers')).toBeInTheDocument();
    expect(await screen.findByText('Chrome')).toBeInTheDocument();
    expect(screen.queryByText('secret-token')).toBeNull();
    const forget = async (n: number, answer: string) => {
      await userEvent.click((await screen.findAllByRole('button', { name: 'Forget' }))[n]!);
      await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    };
    await forget(0, 'Cancel');
    expect(api.to(`POST ${E}/devices/d1/remove`)).toHaveLength(0);
    await forget(0, 'Forget');
    expect(await screen.findByText('Device forgotten.')).toBeInTheDocument();
    await forget(1, 'Forget');
    expect(await screen.findByText('It is gone already')).toBeInTheDocument();
  });

  it('says when there are none, and when the figures fail', async () => {
    const api = mockApi({ ...views, [`GET ${E}/summary`]: { ...summary, devices: 0, people: 0, platforms: [] }, [`GET ${API}/m/push-devices`]: page([]) });
    const first = renderPage(<PushDevices title="Push devices" />, { definition, session: member });
    expect(await screen.findByText(/No device yet\./)).toBeInTheDocument();
    first.unmount();
    api.set(`GET ${E}/summary`, broken('Figures are not available'));
    renderPage(<PushDevices title="Push devices" />, { definition, session: member });
    expect(await screen.findByText('Figures are not available')).toBeInTheDocument();
  });
});
