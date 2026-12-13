import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { IngestKey } from './api.ts';
import { API, M, emptyPage, member, show } from './fixtures.ts';
import { sample, Tracking } from './Tracking.tsx';

const web = record({ name: 'Web app', kind: 'web-app', status: 'active' }, { id: 'src1' });
const key: IngestKey = { id: 'k1', sourceId: 'src1', prefix: 'pak_1234abcd', createdBy: 'asha@acme.com', createdAt: '2026-12-01T10:00:00Z', lastUsedAt: null, revokedAt: null };

describe('Tracking', () => {
  it('keeps keys from members', async () => {
    const api = mockApi({ [`GET ${M}/sources`]: emptyPage });
    show(<Tracking title="Tracking setup" />, member);
    expect(await screen.findByText('Only owners and admins can see and create ingestion keys.')).toBeInTheDocument();
    expect(api.to(`GET ${API}/keys`)).toHaveLength(0);
  });

  it('asks for a source, then shows the new key once', async () => {
    const api = mockApi({
      [`GET ${M}/sources`]: { ...emptyPage, items: [web], total: 1 },
      [`GET ${API}/keys`]: { keys: [] },
      [`POST ${API}/keys`]: { ...key, key: 'pak_secret' },
    });
    show(<Tracking title="Tracking setup" />);
    expect(await screen.findByText('No keys yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New key' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create key' }));
    expect(within(dialog).getByText('Choose a source')).toBeInTheDocument();
    expect(api.to(`POST ${API}/keys`)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Source' }));
    await userEvent.click(screen.getByRole('option', { name: 'Web app' }));
    api.set(`GET ${API}/keys`, { keys: [key] });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create key' }));
    expect(await screen.findByLabelText('New key')).toHaveTextContent('pak_secret');
    expect(api.to(`POST ${API}/keys`)[0]?.body).toEqual({ sourceId: 'src1' });
    expect(await screen.findByText('pak_1234abcd…')).toBeInTheDocument();
  });

  it('revokes a key after asking', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const api = mockApi({
      [`GET ${M}/sources`]: { ...emptyPage, items: [web], total: 1 },
      [`GET ${API}/keys`]: { keys: [key] },
      [`POST ${API}/keys/k1/revoke`]: { revoked: true },
    });
    show(<Tracking title="Tracking setup" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    expect(api.to(`POST ${API}/keys/k1/revoke`)).toHaveLength(1);
    expect(screen.getByText('Web app', { selector: 'td' })).toBeInTheDocument();
  });

  it('writes an example request with the key', () => {
    expect(sample('https://analytics.example.test', 'pak_x')).toContain("x-analytics-key: pak_x");
  });
});
