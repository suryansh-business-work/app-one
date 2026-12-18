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
      exemptFeatures: [], emailAdmins: true, emailPeople: true, alertEmails: ['ops@acme.com', 'finance@acme.com'], utcOffsetMinutes: 330, keepCallsDays: 180, keepTexts: false,
    } });
  });

  it('keeps calls and their texts for as long as the organization says', async () => {
    const api = mockApi({ [`GET ${LIST}`]: { items: [saved], total: 1, page: 1, pageSize: 100 }, [`PUT ${LIST}/s1`]: saved });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    const days = await screen.findByLabelText('Keep the call log for (days)');
    await userEvent.clear(days);
    await userEvent.type(days, '12');
    await userEvent.click(screen.getByRole('switch', { name: 'Keep prompts and answers' }));
    expect(screen.getByText(/may hold personal data/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(screen.getByText('Enter a whole number of days from 35 to 730.')).toBeInTheDocument();
    await userEvent.clear(days);
    await userEvent.type(days, '365');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect((api.to(`PUT ${LIST}/s1`)[0]?.body as { values: Record<string, unknown> }).values).toMatchObject({ keepCallsDays: 365, keepTexts: true });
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

  it('changes the period, the switches and the token default', async () => {
    const withTokens = record({ ...saved.values, defaultPersonTokens: 50000 }, { id: 's1', version: 3 });
    const api = mockApi({ [`GET ${LIST}`]: { items: [withTokens], total: 1, page: 1, pageSize: 100 }, [`PUT ${LIST}/s1`]: withTokens });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    expect(await screen.findByLabelText('Tokens per person')).toHaveValue('50000');
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(screen.getByRole('option', { name: 'Day' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Stop calls when an allowance is used up' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Email people when they are stopped' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect((api.to(`PUT ${LIST}/s1`)[0]?.body as { values: Record<string, unknown> }).values).toMatchObject({
      period: 'day', enabled: false, emailPeople: true, defaultPersonTokens: 50000,
    });
  });

  it('shows what the server refuses, by field', async () => {
    mockApi({
      [`GET ${LIST}`]: { items: [saved], total: 1, page: 1, pageSize: 100 },
      [`PUT ${LIST}/s1`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { defaultChannelUsd: 'Too high for this plan.' } } },
    });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Too high for this plan.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Check the highlighted fields.');
  });

  it('says when the save never reached the server', async () => {
    mockApi({
      [`GET ${LIST}`]: { items: [saved], total: 1, page: 1, pageSize: 100 },
      [`PUT ${LIST}/s1`]: () => { throw new TypeError('Failed to fetch'); },
    });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeEnabled();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${LIST}`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<LimitSettings title="Settings" />, { session: admin });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
