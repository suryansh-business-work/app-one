import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReceiveDialog } from './ReceiveDialog.tsx';
import type { Connection } from './types.ts';

const POST = 'POST /api/o/acme/connections/w1/inbound';
const line = (provider: string): Connection => ({
  id: 'w1',
  provider,
  slot: 'whatsapp',
  name: 'Main line',
  config: {},
  secretKeys: [],
  portals: [],
  isDefault: true,
  active: true,
  inUse: true,
  status: 'connected',
  statusMessage: null,
  account: null,
  tokenExpiresAt: null,
  lastTest: null,
  createdAt: null,
  version: 1,
  readable: true,
});

describe('Receive messages', () => {
  it('shows the address and the verify token, copies them and makes a new address', async () => {
    const api = mockApi({ [POST]: { url: 'https://integrations.dashapp.cloud/api/inbound/w1/tok', verifyToken: 'tok', signed: false, lastAt: null } });
    renderPage(<ReceiveDialog org="acme" connection={line('wapi')} onClose={() => undefined} />);
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    expect(await screen.findByLabelText('Address')).toHaveValue('https://integrations.dashapp.cloud/api/inbound/w1/tok');
    expect(screen.getByText(/subscribe to “messages”/)).toBeInTheDocument();
    expect(screen.getByText(/Add the app secret/)).toBeInTheDocument();
    expect(screen.getByText('No message has arrived yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy verify token' }));
    expect(write).toHaveBeenCalledWith('tok');
    expect(await screen.findByText('Copied.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New address' }));
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    await user.click(screen.getByRole('button', { name: 'New address' }));
    await user.click(screen.getByRole('button', { name: 'Make a new one' }));
    expect(await screen.findByRole('button', { name: 'New address' })).toBeInTheDocument();
    await vi.waitFor(() => expect(api.calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ renew: false }, { renew: true }]));
  });

  it('says when the last message came, and has no token for other providers', async () => {
    mockApi({ [POST]: { url: 'https://x.example/a', verifyToken: null, signed: null, lastAt: '2026-12-18T10:00:00Z' } });
    renderPage(<ReceiveDialog org="acme" connection={line('new-provider')} onClose={() => undefined} />);
    expect(await screen.findByText(/^Last message:/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Verify token')).not.toBeInTheDocument();
    expect(screen.queryByText(/app secret/)).not.toBeInTheDocument();
  });

  it('says why there is no address', async () => {
    mockApi({ [POST]: { status: 403, body: { error: 'Only owners can.' } } });
    renderPage(<ReceiveDialog org="acme" connection={line('wati')} onClose={() => undefined} />);
    expect(await screen.findByText('Only owners can.')).toBeInTheDocument();
  });
});
