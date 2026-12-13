import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, definition, M, member } from './fixtures.ts';
import { MailPreferences } from './MailPreferences.tsx';

const SUMMARY = `${API}/preferences/summary`;
const PERSON = `${API}/preferences/person`;
const summary = {
  range_days: 30, people_opted_out: 3, people_opted_out_all: 1, opt_outs: 5, opt_ins: 2,
  by_category: [{ category: 'marketing', opted_out_now: 3, opt_outs: 4, opt_ins: 1 }, { category: 'service', opted_out_now: 0, opt_outs: 1, opt_ins: 1 }],
  by_source: [{ key: 'email', count: 4 }, { key: 'portal', count: 3 }],
};
const change = record({ email: 'ravi@acme.com', category: 'marketing', channel: 'email', subscribed: false, origin: 'email', reason: 'too-many' }, { id: 'p1' });
const routes = {
  [`GET ${SUMMARY}`]: summary,
  [`GET ${M}/preference-changes`]: { items: [change], total: 1, page: 1, pageSize: 25 },
};
const open = () => renderPage(<MailPreferences title="Mail preferences" />, { definition, session: member });

describe('Mail preferences', () => {
  it('shows the summary, by category and by source, and switches channel and window', async () => {
    const api = mockApi(routes);
    open();
    expect(await screen.findByText('People opted out now')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'By category' })).toHaveTextContent('Marketing');
    expect(within(screen.getByRole('list', { name: 'Where changes came from' })).getByText('Email link')).toBeInTheDocument();
    expect(api.to(`GET ${SUMMARY}`)[0]?.query.get('channel')).toBe('email');
    await userEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    expect(api.to(`GET ${SUMMARY}`).at(-1)?.query.get('channel')).toBe('whatsapp');
    expect(api.to(`GET ${M}/preference-changes`).at(-1)?.query.get('f.channel')).toBe('whatsapp');
    await userEvent.click(screen.getByRole('button', { name: '365 days' }));
    expect(api.to(`GET ${SUMMARY}`).at(-1)?.query.get('days')).toBe('365');
  });

  it('looks up one person', async () => {
    const api = mockApi({
      ...routes,
      [`GET ${PERSON}`]: {
        email: 'ravi@acme.com', channel: 'email', history: [change],
        categories: [{ category: 'marketing', optional: true, subscribed: false, changedAt: '2026-12-10T10:00:00Z' }, { category: 'billing', optional: false, subscribed: true, changedAt: null }],
      },
    });
    open();
    await userEvent.type(await screen.findByLabelText('Email'), 'not-an-address');
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(screen.getByText('Enter one valid email address')).toBeInTheDocument();
    expect(api.to(`GET ${PERSON}`)).toHaveLength(0);
    await userEvent.clear(screen.getByLabelText('Email'));
    await userEvent.type(screen.getByLabelText('Email'), 'Ravi@Acme.com');
    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
    const table = await screen.findByRole('table', { name: 'Preferences of ravi@acme.com' });
    expect(within(table).getByText('Switched off')).toBeInTheDocument();
    expect(within(table).getByText('Billing (always sent)')).toBeInTheDocument();
    expect(screen.getByText('1 change on record.')).toBeInTheDocument();
    expect(api.to(`GET ${PERSON}`)[0]?.query.get('email')).toBe('ravi@acme.com');
  });

  it('records a change, refusing to switch off mail that is always sent', async () => {
    const api = mockApi({ ...routes, [`POST ${API}/preferences`]: { status: 201, body: change } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Record a change' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Email/), 'ravi@acme.com');
    await userEvent.click(within(dialog).getByLabelText(/Category/));
    await userEvent.click(await screen.findByRole('option', { name: 'Billing (always sent)' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('This kind of email is sent whatever the preference says, so it cannot be switched off')).toBeInTheDocument();
    expect(api.to(`POST ${API}/preferences`)).toHaveLength(0);
    await userEvent.click(within(dialog).getByLabelText(/Category/));
    await userEvent.click(await screen.findByRole('option', { name: 'Marketing' }));
    await userEvent.click(within(dialog).getByLabelText(/Reason/));
    await userEvent.click(await screen.findByRole('option', { name: 'Too many emails' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${API}/preferences`)[0]?.body).toEqual({
      email: 'ravi@acme.com', name: '', category: 'marketing', channel: 'email', subscribed: false, origin: 'portal', reason: 'too-many', ref: '', note: '',
    });
    await waitFor(() => expect(api.to(`GET ${SUMMARY}`).length).toBeGreaterThan(1));
  });

  it('shows a failed summary', async () => {
    mockApi({ ...routes, [`GET ${SUMMARY}`]: { status: 500, body: { error: 'The database is not answering.' } } });
    open();
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
  });
});
