import { mockApi, record, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Approvals } from './Approvals.tsx';
import { API, definition, member, owner } from './fixtures.ts';

const waiting = record({ title: 'Post: Launch', kind: 'post', status: 'pending', requestedBy: 'sam@acme.com', details: 'For Monday' }, { id: 'a1' });
const summary = { awaiting: 1, runningNow: 2, failedThisWeek: 0, medianDecisionHours: 3.5 };
const list = (items: unknown[]) => (c: ApiCall) => (c.query.get('f.status') === 'pending' ? { items, total: items.length, page: 1, pageSize: 50 } : { items: [], total: 0, page: 1, pageSize: 25 });

describe('Approvals', () => {
  it('says when nothing waits', async () => {
    mockApi({ [`GET ${API}/approvals/summary`]: { ...summary, awaiting: 0 }, [`GET ${API}/m/approvals`]: list([]) });
    renderPage(<Approvals title="Approvals" />, { definition, session: owner });
    expect(await screen.findByText(/Nothing to approve/)).toBeInTheDocument();
    expect(screen.getByText('Awaiting approval')).toBeInTheDocument();
  });

  it('shows the error of the waiting list', async () => {
    mockApi({ [`GET ${API}/approvals/summary`]: summary, [`GET ${API}/m/approvals`]: { status: 500, body: { error: 'Approvals are not available' } } });
    renderPage(<Approvals title="Approvals" />, { definition, session: owner });
    expect((await screen.findAllByText('Approvals are not available')).length).toBeGreaterThan(0);
  });

  it('lets only a manager decide', async () => {
    mockApi({ [`GET ${API}/approvals/summary`]: summary, [`GET ${API}/m/approvals`]: list([waiting]) });
    renderPage(<Approvals title="Approvals" />, { definition, session: member });
    expect(await screen.findByText('Post: Launch')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Decide' })).not.toBeInTheDocument();
  });

  it('needs a note to reject, then sends the decision', async () => {
    const api = mockApi({ [`GET ${API}/approvals/summary`]: summary, [`GET ${API}/m/approvals`]: list([waiting]), [`POST ${API}/approvals/a1/decide`]: { approval: waiting, post: null } });
    renderPage(<Approvals title="Approvals" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Decide' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Reject'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Add a note so the requester knows why.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Wrong picture');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByText('Post: Launch');
    expect(api.to(`POST ${API}/approvals/a1/decide`)[0]?.body).toEqual({ decision: 'rejected', note: 'Wrong picture' });
  });
});

describe('Approvals, more', () => {
  it('shows unknown kinds, due dates, no median and closes the dialog', async () => {
    const odd = record({ title: 'Flyer', kind: 'flyer', status: 'pending', requestedBy: 'sam@acme.com', reviewer: 'boss@acme.com', dueDate: '2026-12-20' }, { id: 'a2' });
    mockApi({ [`GET ${API}/approvals/summary`]: { ...summary, medianDecisionHours: null }, [`GET ${API}/m/approvals`]: list([odd]) });
    renderPage(<Approvals title="Approvals" />, { definition, session: owner });
    expect(await screen.findByText('flyer')).toBeInTheDocument();
    expect(screen.getByText('boss@acme.com')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('For Monday')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Decide' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Request changes'));
    expect(within(dialog).getByRole('button', { name: 'Request changes' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens a campaign and says that approving launches it', async () => {
    const campaign = record({ title: 'Campaign: Winter', kind: 'campaign', status: 'pending', requestedBy: 'sam@acme.com', campaign: 'c1' }, { id: 'a3' });
    mockApi({ [`GET ${API}/approvals/summary`]: summary, [`GET ${API}/m/approvals`]: list([campaign]) });
    renderPage(<Approvals title="Approvals" />, { definition, session: owner });
    expect(await screen.findByRole('link', { name: 'Open the campaign' })).toHaveAttribute('href', '/o/acme/campaigns?campaign=c1');
    await userEvent.click(screen.getByRole('button', { name: 'Decide' }));
    expect(screen.getByText(/^Approving launches the campaign\./)).toBeInTheDocument();
  });
});
