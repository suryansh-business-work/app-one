import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { EmailDashboard, templateName } from './EmailDashboard.tsx';
import { API, definition, forbidden, member } from './fixtures.ts';

const PATH = `${API}/email/dashboard`;
const dashboard = {
  range_days: 7, attempts: 12, recipients: 13, sent: 8, skipped: 2, failed: 2, partially_refused: 1,
  not_delivered_reasons: [{ key: 'Opted out', count: 2 }, { key: 'Mailbox does not exist', count: 2 }],
  not_delivered_templates: [{ key: 'promo', count: 3 }, { key: '', count: 1 }],
  repeat_failures: [{ address: 'gone@example.com', failures: 2, last_reason: '550 No such user', last_failed_at: '2026-12-11T09:00:00Z' }],
  alerts: [{ channel: 'email', name: 'Email', kind: 'stuck', count: 4, since: '2026-12-11T09:00:00Z', reason: 'No provider', advice: 'Connect an email provider in Integrations.' }],
};
const empty = { ...dashboard, attempts: 0, recipients: 0, sent: 0, skipped: 0, failed: 0, partially_refused: 0, not_delivered_reasons: [], not_delivered_templates: [], repeat_failures: [], alerts: [] };

describe('Email dashboard', () => {
  it('shows the tiles, the reasons, the templates and the addresses failing again', async () => {
    const api = mockApi({ [`GET ${PATH}`]: dashboard });
    renderPage(<EmailDashboard title="Email dashboard" />, { definition, session: member });
    expect(await screen.findByText('Attempts (log rows)')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('1 partly refused')).toBeInTheDocument();
    expect(screen.getByText('Email: 4 messages are waiting to go out')).toBeInTheDocument();
    expect(screen.getByText(/No provider. Connect an email provider in Integrations./)).toBeInTheDocument();
    const reasons = screen.getByRole('list', { name: 'Why nothing went out' });
    expect(within(reasons).getByText('Opted out')).toBeInTheDocument();
    const templates = screen.getByRole('list', { name: 'Templates that did not deliver' });
    expect(within(templates).getByText('Raw HTML send')).toBeInTheDocument();
    expect(within(templates).getByText('promo')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Repeat failures' })).toHaveTextContent('gone@example.com');
    expect(screen.getByText('550 No such user')).toBeInTheDocument();
    expect(api.to(`GET ${PATH}`)[0]?.query.get('days')).toBe('7');
    await userEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(api.to(`GET ${PATH}`).at(-1)?.query.get('days')).toBe('30');
  });

  it('says when nothing was attempted', async () => {
    mockApi({ [`GET ${PATH}`]: empty });
    renderPage(<EmailDashboard title="Email dashboard" />, { definition, session: member });
    expect(await screen.findByText('No email was attempted in the last 7 days.')).toBeInTheDocument();
    expect(screen.getByText('Everything attempted went out.')).toBeInTheDocument();
    expect(screen.getByText('No address failed more than once.')).toBeInTheDocument();
  });

  it('words a one-day window, and fills in a missing reason or time', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { ...empty, range_days: 1, repeat_failures: [{ address: 'gone@example.com', failures: 3, last_reason: '', last_failed_at: null }] } });
    renderPage(<EmailDashboard title="Email dashboard" />, { definition, session: member });
    expect(await screen.findByText('No email was attempted in the last day.')).toBeInTheDocument();
    const row = within(screen.getByRole('table', { name: 'Repeat failures' })).getByText('gone@example.com').closest('tr')!;
    expect(within(row).getAllByText('—')).toHaveLength(2);
    expect(api.calls).toHaveLength(1);
  });

  it('shows the refusal of someone without access', async () => {
    mockApi({ [`GET ${PATH}`]: forbidden });
    renderPage(<EmailDashboard title="Email dashboard" />, { definition, session: member });
    expect(await screen.findByText('You do not have access to this organization in this portal.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('names a send without a template', () => {
    expect(templateName('')).toBe('Raw HTML send');
    expect(templateName('welcome')).toBe('welcome');
  });
});
