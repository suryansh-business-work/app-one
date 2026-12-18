import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AccessChanges, MemberHistory, movesOf } from './AccessChanges.tsx';
import { ADMIN, definition, M, member, owner } from './fixtures.ts';

function Where() {
  return <output>{useLocation().pathname}</output>;
}
const page = (section: 'access-changes' | 'member-history', session = owner) =>
  renderPage(
    <>
      <Where />
      <Routes>
        <Route path="/o/acme/access-changes" element={<AccessChanges title="Access changes" />} />
        <Route path="/o/acme/member-history" element={<MemberHistory title="Member history" />} />
        <Route path="*" element={null} />
      </Routes>
    </>,
    { definition, session, path: `/o/acme/${section}` },
  );
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 25 });

describe('Access changes', () => {
  const LIST = `GET ${M}/member-changes`;
  const waiting = record({ email: 'new@acme.com', action: 'invite', status: 'waiting', role: 'member', portals: ['crm'], reason: 'Joins sales', requestedBy: 'owner@acme.com' }, { id: 'c1' });
  const done = record({ email: 'ravi@acme.com', action: 'remove', status: 'done', reason: 'Left', requestedBy: 'owner@acme.com' }, { id: 'c2' });

  it('lists what was asked and takes back one that waits', async () => {
    const api = mockApi({ [LIST]: pageOf([waiting, done]), [`POST ${ADMIN}/member-changes/c1/cancel`]: record({}) });
    page('access-changes');
    const row = await screen.findByRole('row', { name: 'Open new@acme.com' });
    expect(within(row).getByText('CRM')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: 'Open ravi@acme.com' })).getByText('No access')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Take it back' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Take it back' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Take it back' }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('The access of new@acme.com stays as it is.')).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText('Reason'), 'Wrong address');
    const before = api.to(LIST).length;
    await userEvent.click(dialog.getByRole('button', { name: 'Take it back' }));
    await waitFor(() => expect(api.to(LIST).length).toBeGreaterThan(before));
    expect(api.to(`POST ${ADMIN}/member-changes/c1/cancel`)[0]?.body).toEqual({ reason: 'Wrong address' });
  });

  it('opens the person, and is empty for a plain member', async () => {
    mockApi({ [LIST]: pageOf([done]) });
    const { unmount } = page('access-changes');
    await userEvent.click(await screen.findByRole('row', { name: 'Open ravi@acme.com' }));
    expect(screen.getByRole('status')).toHaveTextContent('/o/acme/members/ravi%40acme.com');
    unmount();
    mockApi({ [LIST]: pageOf([]) });
    page('access-changes', member);
    expect(await screen.findByText('Nobody asked for a change yet.')).toBeInTheDocument();
    expect(screen.getByText(/You can look but not edit/)).toBeInTheDocument();
  });
});

describe('Member history', () => {
  it('reads the stored moves', () => {
    expect(movesOf('[{"field":"role"}]')).toEqual([{ field: 'role' }]);
    expect(movesOf('{}')).toEqual([]);
    expect(movesOf(undefined)).toEqual([]);
  });

  it('shows what moved, who did it and why', async () => {
    mockApi({ [`GET ${M}/member-history`]: pageOf([record({ email: 'ravi@acme.com', action: 'access', step: 'done', changes: '[{"field":"role","before":"member","after":"admin"}]', reason: 'Promoted', changedBy: 'owner@acme.com' })]) });
    const { unmount } = page('member-history');
    expect(await screen.findByText('Role: Member → Admin')).toBeInTheDocument();
    expect(screen.getByText('Promoted')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${M}/member-history`]: pageOf([]) });
    page('member-history', member);
    expect(await screen.findByText('Nothing changed yet.')).toBeInTheDocument();
  });
});
