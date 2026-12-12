import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Settings as All } from './api.ts';
import { member, options, TECH } from './fixtures.ts';
import { parseExpiry, Settings } from './Settings.tsx';

const settings: All = {
  'rate-limits': { enabled: true, monitorOnly: false, exemptRoles: [], allowIps: '', blockIps: '', defaultMessage: 'Too many requests. Please slow down and try again shortly.' },
  authentication: { jwtExpiresIn: '12h', jwtNoExpiry: false },
  deletions: { retentionDays: 30 },
  backups: { enabled: false, frequency: 'daily', timeOfDay: '03:00', weekday: 0, keepLast: 7, utcOffset: '+00:00' },
};

describe('Settings', () => {
  it('reads token lifetimes', () => {
    expect(parseExpiry('12h')).toEqual({ value: 12, unit: 'h' });
    expect(parseExpiry('30M')).toEqual({ value: 30, unit: 'm' });
    expect(parseExpiry(null)).toEqual({ value: 7, unit: 'd' });
    expect(parseExpiry('soon')).toEqual({ value: 7, unit: 'd' });
  });

  it('checks the retention days before saving', async () => {
    const api = mockApi({ [`GET ${TECH}/settings`]: { settings, canManage: true }, [`PUT ${TECH}/settings/deletions`]: { settings } });
    renderPage(<Settings title="Settings" />, options());
    await userEvent.click(await screen.findByRole('tab', { name: 'Account deletions' }));
    const days = screen.getByLabelText('Days before an account is deleted');
    await userEvent.clear(days);
    await userEvent.type(days, '400');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Use a whole number of days from 1 to 365.')).toBeInTheDocument();
    expect(api.to(`PUT ${TECH}/settings/deletions`)).toHaveLength(0);
    await userEvent.clear(days);
    await userEvent.type(days, '14');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${TECH}/settings/deletions`)[0]?.body).toEqual({ retentionDays: 14 });
  });

  it('saves token lifetimes and rate-limit addresses', async () => {
    const api = mockApi({
      [`GET ${TECH}/settings`]: { settings, canManage: true },
      [`PUT ${TECH}/settings/authentication`]: { settings },
      [`PUT ${TECH}/settings/rate-limits`]: { settings },
    });
    renderPage(<Settings title="Settings" />, options());
    await userEvent.type(await screen.findByLabelText('Always allowed'), 'example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('"example.com" is not an IP address or range.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Always allowed'));
    await userEvent.type(screen.getByLabelText('Always allowed'), '10.0.0.0/8');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${TECH}/settings/rate-limits`)[0]?.body).toMatchObject({ allowIps: '10.0.0.0/8', enabled: true });

    await userEvent.click(screen.getByRole('tab', { name: 'Authentication' }));
    expect(screen.getByLabelText('Duration')).toHaveValue(12);
    await userEvent.click(screen.getByRole('switch', { name: /Tokens never expire/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Settings saved.');
    expect(api.to(`PUT ${TECH}/settings/authentication`)[0]?.body).toEqual({ jwtNoExpiry: true, jwtExpiresIn: null });
  });

  it('keeps the settings read-only for members', async () => {
    mockApi({ [`GET ${TECH}/settings`]: { settings, canManage: false } });
    renderPage(<Settings title="Settings" />, options(member));
    expect(await screen.findByText('Only the organization\'s owners and admins change these settings.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows a new table token once, and rotates and revokes it', async () => {
    const api = mockApi({
      [`GET ${TECH}/settings`]: { settings, canManage: false },
      [`GET ${TECH}/table-token`]: { hasToken: false, createdAt: null, lastUsedAt: null },
      [`POST ${TECH}/table-token`]: { hasToken: true, createdAt: '2026-12-12T10:00:00Z', lastUsedAt: null, token: 'tt_abc123' },
      [`DELETE ${TECH}/table-token`]: { hasToken: false, createdAt: null, lastUsedAt: null },
    });
    renderPage(<Settings title="Settings" />, options(member));
    await userEvent.click(await screen.findByRole('tab', { name: 'Table API' }));
    expect(await screen.findByTestId('table-api-token')).toHaveTextContent('No token yet.');
    api.set(`GET ${TECH}/table-token`, { hasToken: true, createdAt: '2026-12-12T10:00:00Z', lastUsedAt: null });
    await userEvent.click(screen.getByRole('button', { name: 'Generate token' }));
    expect(await screen.findByText('Copy your token now: it is shown only this once.')).toBeInTheDocument();
    expect(screen.getByTestId('table-api-token')).toHaveTextContent('tt_abc123');
    expect(screen.getByText(/\/api\/tech\/table\/acme\/issues\?token=tt_abc123/)).toBeInTheDocument();
    const card = screen.getByTestId('table-api-token').parentElement!;
    await screen.findByText(/Issued/);
    await userEvent.click(within(card).getByRole('button', { name: 'Revoke' }));
    expect(api.to(`DELETE ${TECH}/table-token`)).toHaveLength(1);
  });
});
