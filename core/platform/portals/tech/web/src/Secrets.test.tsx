import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SecretList } from './api.ts';
import { definition, owner, TECH } from './fixtures.ts';
import { Secrets } from './Secrets.tsx';

const root = sessionAs('tech', 'member', 'root@dashapp.cloud', true);
const list = (reveals: SecretList['reveals'] = []): SecretList => ({
  configured: true,
  writtenAt: '2026-12-13T04:00:00Z',
  secrets: [
    { id: 'a1', name: 'HR_SEAL_KEY', source: 'platform/hr.env', service: 'HR portal', fingerprint: '0123456789ab', length: 44, note: 'Seals bank account numbers in HR.' },
    { id: 'b2', name: 'RABBITMQ_DEFAULT_PASS', source: 'rabbitmq.env', service: 'RabbitMQ', fingerprint: 'ba9876543210', length: 40, note: null },
  ],
  reveals,
});

describe('Server keys', () => {
  it('is not for organization owners, and asks nothing of the server', () => {
    const api = mockApi({});
    renderPage(<Secrets title="Server keys" />, { session: owner, definition });
    expect(screen.getByText("Only dashapp platform admins can see the server's keys.")).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('lists keys without values and reveals one on request', async () => {
    let revealed = false;
    const api = mockApi({
      [`GET ${TECH}/secrets`]: () => list(revealed ? [{ name: 'HR_SEAL_KEY', source: 'platform/hr.env', by: 'root@dashapp.cloud', at: '2026-12-13T05:00:00Z' }] : []),
      [`POST ${TECH}/secrets/a1/reveal`]: () => {
        revealed = true;
        return { id: 'a1', name: 'HR_SEAL_KEY', source: 'platform/hr.env', value: 'c2VhbGVkLWtleQ==' };
      },
    });
    renderPage(<Secrets title="Server keys" />, { session: root, definition });
    const table = await screen.findByRole('table', { name: 'Server keys' });
    expect(within(table).getByText('HR_SEAL_KEY')).toBeInTheDocument();
    expect(within(table).getByText('0123456789ab')).toBeInTheDocument();
    expect(screen.getByText('No key has been revealed yet.')).toBeInTheDocument();
    expect(screen.queryByText('c2VhbGVkLWtleQ==')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Reveal HR_SEAL_KEY of HR portal' }));
    expect(await screen.findByLabelText('Key value')).toHaveTextContent('c2VhbGVkLWtleQ==');
    expect(api.to(`POST ${TECH}/secrets/a1/reveal`)).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('table', { name: 'Reveals' })).toHaveTextContent('root@dashapp.cloud');
    await waitFor(() => expect(screen.queryByText('c2VhbGVkLWtleQ==')).not.toBeInTheDocument());
  });

  it('says when the server shares no keys yet', async () => {
    mockApi({ [`GET ${TECH}/secrets`]: { configured: false, secrets: [], reveals: [] } });
    renderPage(<Secrets title="Server keys" />, { session: root, definition });
    expect(await screen.findByText(/does not share its keys with the Tech portal yet/)).toBeInTheDocument();
  });
});
