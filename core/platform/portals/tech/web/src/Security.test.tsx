import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { BackupSummary, DeletionRow } from './api.ts';
import { emptyPage, M, member, options, TECH } from './fixtures.ts';
import { AccountDeletions, Backups, VerificationRequests } from './Security.tsx';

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
    await userEvent.type(within(dialog).getByLabelText('Note'), 'x'.repeat(301));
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
    expect(await screen.findByText('Only the organization\'s owners and admins decide these requests.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});

const pending: DeletionRow = { ...record({ email: 'gone@example.com', status: 'pending', requestedAt: '2026-12-01', scheduledDeleteAt: '2026-12-31', reason: 'Moving on' }, { id: 'x1' }), daysRemaining: 19 };
const due: DeletionRow = { ...record({ email: 'late@example.com', status: 'pending', requestedAt: '2026-11-01', scheduledDeleteAt: '2026-12-01' }, { id: 'x2' }), daysRemaining: 0 };

describe('Account deletions', () => {
  it('shows days left and needs a reason to reject', async () => {
    const api = mockApi({
      [`GET ${TECH}/deletions`]: { items: [due, pending], retentionDays: 30, canManage: true },
      [`POST ${TECH}/deletions/x1/reject`]: { request: pending },
    });
    renderPage(<AccountDeletions title="Account deletions" />, options());
    const table = await screen.findByRole('table', { name: 'Deletion requests' });
    expect(within(table).getByText('19 days')).toBeInTheDocument();
    expect(within(table).getByText('Due now')).toBeInTheDocument();
    const row = within(table).getByText('gone@example.com').closest('tr')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Say why the request is rejected.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Why it is rejected'), 'Open orders');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByRole('table', { name: 'Deletion requests' });
    expect(api.to(`POST ${TECH}/deletions/x1/reject`)[0]?.body).toEqual({ note: 'Open orders' });
  });

  it('records a request with a checked email', async () => {
    const api = mockApi({
      [`GET ${TECH}/deletions`]: { items: [], retentionDays: 14, canManage: false },
      [`POST ${TECH}/deletions`]: { status: 201, body: { request: pending } },
    });
    renderPage(<AccountDeletions title="Account deletions" />, options(member));
    expect(await screen.findByText(/A request waits 14 days/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Record a request' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Email'), 'nope');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Enter an email address like name@example.com.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Email'));
    await userEvent.type(within(dialog).getByLabelText('Email'), 'Gone@Example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await screen.findByRole('button', { name: 'Record a request' });
    expect(api.to(`POST ${TECH}/deletions`)[0]?.body).toEqual({ email: 'gone@example.com', name: '', reason: '', channel: 'app' });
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
