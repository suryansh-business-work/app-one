import { dates } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Counts, Traffic } from './deskApi.ts';
import { API, definition, member } from './fixtures.ts';
import { change, channelName, Dashboard, HealthAlerts, share, WhatsappDashboard } from './Traffic.tsx';

vi.mock('react-chartjs-2', () => import('./test/stubs.tsx'));

const PATH = `GET ${API}/traffic`;
const counts = (more: Partial<Counts> = {}): Counts => ({ total: 10, sent: 8, delivered: 6, read: 4, failed: 1, skipped: 1, waiting: 0, cost: 12, ...more });
const traffic: Traffic = {
  channel: '', from: '2026-12-01', to: '2026-12-02', days: 2, totals: counts(), previous: counts({ total: 5, sent: 8, failed: 2, skipped: 0 }),
  daily: [{ date: '2026-12-01', ...counts() }, { date: '2026-12-02', ...counts() }],
  channels: [{ key: 'email', ...counts() }, { key: 'whatsapp', ...counts({ cost: 0 }) }], categories: [{ key: 'marketing', ...counts() }], templates: [{ key: 'welcome', ...counts() }, { key: '', ...counts() }],
  failures: [{ code: 'no-mailbox', title: 'The mailbox does not exist', advice: 'Ask for the right address.', count: 3 }],
  targets: [{ channel: 'email', goal: 100, sent: 40 }],
  others: { slack: { total: 4, failed: 1 }, otp: { total: 0, failed: 0 }, calls: { total: 2, failed: 0 } },
  alerts: [{ channel: 'whatsapp', name: 'WhatsApp', kind: 'failing', count: 6, since: null, reason: '', advice: 'Check the provider.' }],
};
const nothing: Traffic = { ...traffic, channel: 'whatsapp', totals: counts({ total: 0, sent: 0, delivered: 0, read: 0, cost: 0 }), channels: [], categories: [], templates: [], failures: [], targets: [], others: null, alerts: [] };

describe('the sending dashboards', () => {
  it('shows counts against the period before, channels, failures, targets and warnings', async () => {
    const api = mockApi({ [PATH]: traffic });
    renderPage(<Dashboard title="Dashboard" />, { definition, session: member });
    expect(await screen.findByText('WhatsApp: 6 messages failed lately')).toBeInTheDocument();
    expect(screen.getByText('Up 100% on the 2 days before')).toBeInTheDocument();
    expect(screen.getByText('Down 50% on the 2 days before')).toBeInTheDocument();
    expect(screen.getByText('6 of the 8 sent')).toBeInTheDocument();
    const channels = screen.getByRole('table', { name: 'Channel' });
    expect(within(channels).getAllByRole('row')[1]).toHaveTextContent('Email1075%50%1');
    expect(within(channels).getAllByRole('row')[2]).toHaveTextContent('WhatsApp1075%50%1—');
    expect(screen.getByRole('table', { name: 'Template' })).toHaveTextContent('Without a template');
    expect(screen.getByText('Email: 40 of 100 this month (40%)')).toBeInTheDocument();
    expect(screen.getByText('The mailbox does not exist (3)')).toBeInTheDocument();
    expect(screen.getByText('Sign-in codes')).toBeInTheDocument();
    const q = api.to(PATH)[0]!.query;
    const today = dates.todayKey();
    expect([q.get('channel'), q.get('from'), q.get('to')]).toEqual(['', dates.addDays(today, -29), today]);
  });

  it('shows WhatsApp alone, for days someone chooses', async () => {
    const api = mockApi({ [PATH]: nothing });
    renderPage(<WhatsappDashboard title="WhatsApp dashboard" />, { definition, session: member });
    expect(await screen.findByText('No message failed.')).toBeInTheDocument();
    expect(screen.getByText('No monthly target yet. Set one under Sending rules.')).toBeInTheDocument();
    expect(screen.queryByText('By channel')).not.toBeInTheDocument();
    expect(screen.queryByText('Sign-in codes')).not.toBeInTheDocument();
    expect(screen.getAllByText('Nothing was sent in this period.')).toHaveLength(2);
    expect(api.to(PATH)[0]!.query.get('channel')).toBe('whatsapp');
    const today = dates.todayKey();
    await userEvent.click(screen.getByRole('button', { name: '7 days' }));
    await waitFor(() => expect(api.to(PATH).at(-1)!.query.get('from')).toBe(dates.addDays(today, -6)));
    const asked = api.to(PATH).length;
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    fireEvent.change(from, { target: { value: dates.addDays(today, 1) } });
    expect(await screen.findByText('The first day must be on or before the last')).toBeInTheDocument();
    fireEvent.change(to, { target: { value: dates.addDays(today, 2) } });
    expect(await screen.findByText('The last day cannot be in the future')).toBeInTheDocument();
    fireEvent.change(to, { target: { value: '' } });
    expect(await screen.findByText('Choose the first and the last day')).toBeInTheDocument();
    fireEvent.change(to, { target: { value: dates.addDays(today, -1) } });
    fireEvent.change(from, { target: { value: dates.addDays(today, -500) } });
    expect(await screen.findByText('Choose at most 366 days')).toBeInTheDocument();
    expect(api.to(PATH)).toHaveLength(asked);
    fireEvent.change(from, { target: { value: dates.addDays(today, -1) } });
    await waitFor(() => expect(api.to(PATH).length).toBe(asked + 1));
  });

  it('says when it cannot load', async () => {
    mockApi({ [PATH]: { status: 500, body: { error: 'The database is not answering.' } } });
    renderPage(<Dashboard title="Dashboard" />, { definition, session: member });
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
  });

  it('words changes, shares, channels and a stuck channel', () => {
    expect(change(0, 0, 1)).toBe('None in the day before either');
    expect(change(3, 0, 7)).toBe('None in the 7 days before');
    expect(change(5, 5, 7)).toBe('Same as the 7 days before');
    expect(share(1, 0)).toBe('—');
    expect(channelName('pigeon')).toBe('pigeon');
    renderPage(<HealthAlerts items={[{ channel: 'sms', name: 'SMS', kind: 'stuck', count: 2, since: '2026-12-10T10:00:00Z', reason: 'Paused', advice: 'Start it again.' }]} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/SMS: 2 messages are waiting to go out.*Since .*Paused\. Start it again\./);
  });
});
