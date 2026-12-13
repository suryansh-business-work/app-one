import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SendTestDialog } from './SendTestDialog.tsx';
import type { Connection, Provider } from './types.ts';

const SEND = 'POST /api/o/acme/connections/c1/send';

const provider = (id: string, category: Provider['category']): Provider => ({
  id,
  name: id === 'slack' ? 'Slack' : 'MSG91 OTP',
  category,
  color: '#000000',
  icon: null,
  auth: 'key',
  summary: '',
  docs: 'https://example.com',
  fields: [],
});

const connection: Connection = {
  id: 'c1',
  provider: 'slack',
  name: 'Team Slack',
  config: {},
  secretKeys: ['bot_token'],
  portals: [],
  isDefault: true,
  status: 'connected',
  statusMessage: null,
  account: null,
  tokenExpiresAt: null,
  lastTest: null,
  createdAt: null,
  version: 1,
  readable: true,
};

function open(p: Provider) {
  const onSent = vi.fn();
  renderPage(<SendTestDialog org="acme" connection={connection} provider={p} onClose={() => undefined} onSent={onSent} />);
  return onSent;
}

describe('Send a test', () => {
  it('posts a Slack message to a channel and links to it', async () => {
    const api = mockApi({ [SEND]: { ok: true, message: 'Posted.', link: 'https://acme.slack.com/archives/C1/p1' } });
    const onSent = open(provider('slack', 'chat'));
    expect(screen.queryByLabelText(/Template/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Channel/), '#alerts');
    await userEvent.type(screen.getByLabelText(/Message/), 'Deploy finished');
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText(/Posted\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://acme.slack.com/archives/C1/p1');
    expect(api.to(SEND)[0]?.body).toEqual({ to: '#alerts', body: 'Deploy finished' });
    expect(onSent).toHaveBeenCalledOnce();
  });

  it('asks an OTP widget only for the phone number', async () => {
    const api = mockApi({ [SEND]: { ok: true, message: 'Sent.' } });
    open(provider('msg91-otp', 'sms'));
    expect(screen.queryByLabelText(/Message/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Template/)).not.toBeInTheDocument();
    expect(screen.getByText('The provider makes the code and sends it; nothing is typed here.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/To \(phone\)/), '+91 98765 43210');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Sent\./)).toBeInTheDocument();
    expect(api.to(SEND)[0]?.body).toEqual({ to: '+91 98765 43210' });
  });

  it("shows the provider's refusal and does not count it as sent", async () => {
    mockApi({ [SEND]: { ok: false, message: 'Slack: the bot is not in that channel; invite it with /invite first.' } });
    const onSent = open(provider('slack', 'chat'));
    await userEvent.type(screen.getByLabelText(/Channel/), '#private');
    await userEvent.type(screen.getByLabelText(/Message/), 'Hello');
    await userEvent.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText(/the bot is not in that channel/)).toBeInTheDocument();
    expect(onSent).not.toHaveBeenCalled();
  });
});
