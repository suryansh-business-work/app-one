import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { BackupSummary } from './api.ts';
import { emptyPage, M, member, options, TECH } from './fixtures.ts';
import { Backups, VerificationRequests } from './Security.tsx';

const theirs = record({ email: 'sam@acme.com', exceptionStatus: 'pending', exceptionReason: 'Travelling', locationError: 'Outside the office' }, { id: 'v1' });
const mine = record({ email: 'olga@acme.com', exceptionStatus: 'pending', exceptionReason: 'At home' }, { id: 'v2' });

describe('Verification requests', () => {
  it('lets an owner decide someone else’s request, with a note', async () => {
    const api = mockApi({
      [`GET ${TECH}/verifications`]: { items: [theirs, mine], canManage: true, me: 'olga@acme.com' },
      [`POST ${TECH}/verifications/v1/decide`]: { request: theirs },
    });
    renderPage(<VerificationRequests title="Verification requests" />, options());
    const table = await screen.findByRole('table', { name: 'Verification requests' });
    const own = within(table).getByText('olga@acme.com').closest('tr')!;
    expect(within(own).getByText('Your own request')).toBeInTheDocument();
    expect(within(own).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    const row = within(table).getByText('sam@acme.com').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'x'.repeat(301) } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Use at most 300 characters.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Note'));
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Use the VPN');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByRole('table', { name: 'Verification requests' });
    expect(api.to(`POST ${TECH}/verifications/v1/decide`)[0]?.body).toEqual({ approve: false, note: 'Use the VPN' });
  });

  it('shows members the requests without the buttons', async () => {
    mockApi({ [`GET ${TECH}/verifications`]: { items: [theirs], canManage: false, me: 'dev@acme.com' } });
    renderPage(<VerificationRequests title="Verification requests" />, options(member));
    expect(await screen.findByText('Here are your own requests. Only the organization\'s owners and admins decide them.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});

describe('Backups', () => {
  const summary: BackupSummary = {
    enabled: true, lastRunAt: '2026-12-10T21:30:00Z', lastDueAt: '2026-12-11T21:30:00Z', nextRunAt: '2026-12-12T21:30:00Z', due: true,
    keepLast: 7, toExpire: 2, byStatus: { completed: 9 }, completedSizeMb: 120, canManage: true,
  };

  it('warns of an owed run and expires old backups', async () => {
    const api = mockApi({ [`GET ${TECH}/backups/summary`]: summary, [`POST ${TECH}/backups/prune`]: { expired: 2 }, [`GET ${M}/backups`]: emptyPage });
    renderPage(<Backups title="Backups" />, options());
    expect(await screen.findByText(/A scheduled backup is owed/)).toBeInTheDocument();
    expect(screen.getByText('7 scheduled backups')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Expire old backups' }));
    expect(await screen.findByText('2 old scheduled backups marked expired.')).toBeInTheDocument();
    expect(api.to(`POST ${TECH}/backups/prune`)).toHaveLength(1);
  });

  it('says when the schedule is off', async () => {
    mockApi({ [`GET ${TECH}/backups/summary`]: { ...summary, enabled: false, canManage: false }, [`GET ${M}/backups`]: emptyPage });
    renderPage(<Backups title="Backups" />, options(member));
    expect(await screen.findByText('Scheduled backups are off. Turn them on under Settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expire old backups' })).not.toBeInTheDocument();
  });
});

describe('Security: every state', () => {
  const fail = { status: 500, body: { error: 'Security service down' } };

  it('shows each page’s load failure', async () => {
    mockApi({ [`GET ${TECH}/verifications`]: fail, [`GET ${TECH}/backups/summary`]: fail });
    for (const page of [<VerificationRequests key="v" title="Verification requests" />, <Backups key="b" title="Backups" />]) {
      const { unmount } = renderPage(page, options());
      expect(await screen.findByText('Security service down')).toBeInTheDocument();
      unmount();
    }
  });

  it('says until when an exception counts, and that its time is up', async () => {
    const validUntil = '2026-12-19T09:00:00Z';
    const items = [['r1', false], ['r2', true]].map(([id, over]) => ({ ...record({ email: `${String(id)}@acme.com`, exceptionStatus: 'approved', validUntil }, { id: String(id) }), over }));
    mockApi({ [`GET ${TECH}/verifications`]: { items, canManage: true, me: 'olga@acme.com' } });
    renderPage(<VerificationRequests title="Verification requests" />, options());
    expect(await screen.findByText('Approved')).toBeInTheDocument();
    expect(screen.getByText('Time is up')).toBeInTheDocument();
    expect(screen.getAllByText(`until ${formatDateTime(validUntil)}`)).toHaveLength(2);
  });

  it('says when no one asked for an exception', async () => {
    mockApi({ [`GET ${TECH}/verifications`]: { items: [], canManage: true, me: 'olga@acme.com' } });
    renderPage(<VerificationRequests title="Verification requests" />, options());
    expect(await screen.findByText('No one has asked for an exception.')).toBeInTheDocument();
  });

  it('shows where a sign-in failed and who decided, and approves another request', async () => {
    const decided = record({ email: 'kim@acme.com', exceptionStatus: 'approved', location: 'Pune', ip: '10.1.1.1', attemptedAt: '2026-12-10T09:00:00Z', decidedBy: 'olga@acme.com', decisionNote: 'Known trip' }, { id: 'v3' });
    const noNote = record({ email: 'lee@acme.com', exceptionStatus: 'rejected', decidedBy: 'olga@acme.com' }, { id: 'v4' });
    const bare = record({ email: 'ray@acme.com', exceptionStatus: 'pending' }, { id: 'v5' });
    const api = mockApi({
      [`GET ${TECH}/verifications`]: { items: [decided, noNote, bare], canManage: true, me: 'olga@acme.com' },
      [`POST ${TECH}/verifications/v5/decide`]: { request: bare },
    });
    renderPage(<VerificationRequests title="Verification requests" />, options());
    const table = await screen.findByRole('table', { name: 'Verification requests' });
    const kim = within(table).getByText('kim@acme.com').closest('tr')!;
    expect(within(kim).getByText(/^Pune · 10\.1\.1\.1 · /)).toBeInTheDocument();
    expect(within(kim).getByText('by olga@acme.com: Known trip')).toBeInTheDocument();
    expect(within(table).getByText('lee@acme.com').closest('tr')!).toHaveTextContent('by olga@acme.com');
    const ray = within(table).getByText('ray@acme.com').closest('tr')!;
    expect(within(ray).getAllByText('—')).toHaveLength(2);

    await userEvent.click(within(ray).getByRole('button', { name: 'Reject' }));
    expect(screen.getByText('ray@acme.com asked: no reason given')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(within(ray).getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Approve the exception')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.to(`POST ${TECH}/verifications/v5/decide`)[0]?.body).toEqual({ approve: true, note: '' }));
  });

  it('shows a failed expiry and dashes for runs that never happened', async () => {
    const summary: BackupSummary = {
      enabled: true, lastRunAt: null, lastDueAt: null, nextRunAt: null, due: false,
      keepLast: 7, toExpire: 0, byStatus: {}, completedSizeMb: 0, canManage: true,
    };
    mockApi({ [`GET ${TECH}/backups/summary`]: { ...summary, toExpire: 1 }, [`POST ${TECH}/backups/prune`]: { status: 500, body: { error: 'Backups are locked.' } }, [`GET ${M}/backups`]: emptyPage });
    renderPage(<Backups title="Backups" />, options());
    expect(await screen.findByText('Last scheduled run')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/A scheduled backup is owed/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Expire old backups' }));
    expect(await screen.findByText('Backups are locked.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Backups are locked.')).not.toBeInTheDocument();
  });
});
