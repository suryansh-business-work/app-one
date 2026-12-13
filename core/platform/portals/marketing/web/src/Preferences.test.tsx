import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PreferenceSummary } from './api.ts';
import { API, definition, member, owner } from './fixtures.ts';
import { Preferences } from './Preferences.tsx';

const empty: PreferenceSummary = { days: 30, optOuts: 0, cameBack: 0, peopleOptedOut: 0, fullyOptedOut: 0, byCategory: [], bySource: [], log: [] };
const some: PreferenceSummary = {
  ...empty, optOuts: 2, cameBack: 1, peopleOptedOut: 2,
  byCategory: [{ category: 'marketing', label: 'Marketing', optOuts: 2, optIns: 1 }],
  bySource: [{ source: 'link', optOuts: 2, optIns: 1 }],
  log: [{ at: '2026-12-10T10:00:00Z', email: 'asha@example.com', name: 'Asha', category: 'marketing', action: 'opt-out', via: 'link', by: 'asha@example.com', reason: null }],
};

describe('Preferences', () => {
  it('says when nobody changed anything', async () => {
    mockApi({ [`GET ${API}/preferences/summary`]: empty });
    renderPage(<Preferences title="Mail preferences" />, { definition, session: member });
    expect(await screen.findByText('Nobody has changed their mail preferences yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change a preference' })).not.toBeInTheDocument();
  });

  it('shows the error', async () => {
    mockApi({ [`GET ${API}/preferences/summary`]: { status: 500, body: { error: 'Could not load preferences' } } });
    renderPage(<Preferences title="Mail preferences" />, { definition, session: member });
    expect(await screen.findByText('Could not load preferences')).toBeInTheDocument();
  });

  it('shows the figures and the log, and reloads for another range', async () => {
    const api = mockApi({ [`GET ${API}/preferences/summary`]: some });
    renderPage(<Preferences title="Mail preferences" />, { definition, session: member });
    expect(await screen.findByText('Asha (asha@example.com)')).toBeInTheDocument();
    expect(screen.getAllByText('Unsubscribe link').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByLabelText('Range'));
    await userEvent.click(screen.getByRole('option', { name: 'Last 90 days' }));
    await screen.findByText('Asha (asha@example.com)');
    expect(api.to(`GET ${API}/preferences/summary`).at(-1)?.query.get('days')).toBe('90');
  });

  it('checks and saves a change made by the team', async () => {
    const api = mockApi({ [`GET ${API}/preferences/summary`]: empty, [`POST ${API}/preferences/set`]: { changed: 1 } });
    renderPage(<Preferences title="Mail preferences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Change a preference' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'not-an-email');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a valid email address.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Email'));
    await userEvent.type(within(dialog).getByLabelText('Email'), 'asha@example.com');
    await userEvent.type(within(dialog).getByLabelText('Why'), 'Asked on the phone');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('1 contact changed')).toBeInTheDocument();
    expect(api.to(`POST ${API}/preferences/set`)[0]?.body).toEqual({ email: 'asha@example.com', category: 'marketing', enabled: false, reason: 'Asked on the phone' });
  });
});
