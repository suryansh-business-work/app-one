import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, API, member } from './fixtures.ts';
import { LimitSettings } from './LimitSettings.tsx';

const LIST = `${API}/m/limit-settings`;
const saved = record({ name: 'default', enabled: true, period: 'week', defaultPersonUsd: 10, defaultChannelUsd: 50, exemptFeatures: ['support.reply'], emailAdmins: true, emailPeople: false, alertEmails: [], utcOffsetMinutes: 0 }, { id: 's1', version: 3 });

describe('Limit settings', () => {
  it('is for owners and admins', () => {
    mockApi({});
    renderPage(<LimitSettings title="Settings" />, { session: member });
    expect(screen.getByText('Only owners and admins see limit settings')).toBeInTheDocument();
  });

  it('starts from the shipped defaults and creates the settings', async () => {
    const api = mockApi({ [`GET ${LIST}`]: { items: [], total: 0, page: 1, pageSize: 100 }, [`POST ${LIST}`]: saved });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    expect(await screen.findByLabelText('USD per person')).toHaveValue('5');
    expect(screen.getByLabelText('Minutes from UTC')).toHaveValue('330');
    await userEvent.type(screen.getByLabelText('Also alert'), 'ops@acme.com, finance@acme.com');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(`POST ${LIST}`)[0]?.body).toEqual({ values: {
      name: 'default', enabled: true, period: 'month', defaultPersonUsd: 5, defaultPersonTokens: null, defaultChannelUsd: 5,
      exemptFeatures: [], emailAdmins: true, emailPeople: true, alertEmails: ['ops@acme.com', 'finance@acme.com'], utcOffsetMinutes: 330,
    } });
  });

  it('checks the fields before saving', async () => {
    const api = mockApi({ [`GET ${LIST}`]: { items: [saved], total: 1, page: 1, pageSize: 100 } });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    const usd = await screen.findByLabelText('USD per person');
    await userEvent.clear(usd);
    await userEvent.clear(screen.getByLabelText('Minutes from UTC'));
    await userEvent.type(screen.getByLabelText('Minutes from UTC'), '2000');
    await userEvent.type(screen.getByLabelText('Also alert'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(screen.getByText('Enter an amount.')).toBeInTheDocument();
    expect(screen.getByText('Enter minutes from UTC between -720 and 840, e.g. 330 for India.')).toBeInTheDocument();
    expect(screen.getByText('Enter email addresses separated by commas.')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('updates the saved settings with their version', async () => {
    const api = mockApi({ [`GET ${LIST}`]: { items: [saved], total: 1, page: 1, pageSize: 100 }, [`PUT ${LIST}/s1`]: saved });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    expect(await screen.findByLabelText('Features never stopped')).toHaveValue('support.reply');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${LIST}/s1`)[0]?.body as { version: number; values: Record<string, unknown> };
    expect(body.version).toBe(3);
    expect(body.values).toMatchObject({ period: 'week', defaultPersonUsd: 10, emailPeople: false, utcOffsetMinutes: 0 });
  });
});
