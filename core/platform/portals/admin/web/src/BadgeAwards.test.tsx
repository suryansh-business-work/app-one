import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { BadgeProgress } from './api.ts';
import { BadgeAwards, PersonBadges } from './BadgeAwards.tsx';
import { ADMIN, definition, M, member, owner } from './fixtures.ts';

const LIST = `GET ${M}/badge-awards`;
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 25 });
const dialog = () => within(screen.getByRole('dialog'));
const takeBack = async (reason: string) => {
  await userEvent.type(dialog().getByLabelText('Reason'), reason);
  await userEvent.click(dialog().getByRole('button', { name: 'Take it back' }));
};

describe('Badges given', () => {
  const star = record({ email: 'asha@acme.com', badge: 'g1', status: 'held', given: 'hand', reason: 'Great quarter' }, { id: 'w1', refs: { badge: { id: 'g1', title: 'Star', deleted: false } } });
  const old = record({ email: 'ravi@acme.com', badge: 'g2', status: 'revoked', given: 'rule' }, { id: 'w2' });
  const lost = record({ email: 'meera@acme.com', badge: 'g3', status: 'held', given: 'rule' }, { id: 'w3' });
  const page = (session = owner) => renderPage(<BadgeAwards title="Badges given" />, { definition, session });

  it('lists who holds what, and takes one back with a reason', async () => {
    const BACK = `POST ${ADMIN}/badge-awards/w1/revoke`;
    const api = mockApi({ [LIST]: pageOf([star, old, lost]), [BACK]: star });
    page();
    const row = within((await screen.findByText('asha@acme.com')).closest('tr')!);
    expect(row.getByText('Star')).toBeInTheDocument();
    expect(row.getByText('Held')).toBeInTheDocument();
    expect(within(screen.getByText('ravi@acme.com').closest('tr')!).getByText('Taken back')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Take it back' })).toHaveLength(2);
    await userEvent.click(within(screen.getByText('meera@acme.com').closest('tr')!).getByRole('button', { name: 'Take it back' }));
    expect(dialog().getByText(/meera@acme.com loses “this badge”/)).toBeInTheDocument();
    await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(row.getByRole('button', { name: 'Take it back' }));
    expect(dialog().getByText(/asha@acme.com loses “Star”/)).toBeInTheDocument();
    const before = api.to(LIST).length;
    await takeBack('Given by mistake');
    await waitFor(() => expect(api.to(LIST).length).toBeGreaterThan(before));
    expect(api.to(BACK)[0]?.body).toEqual({ reason: 'Given by mistake' });
  });

  it('shows a plain member their own, without taking back', async () => {
    mockApi({ [LIST]: pageOf([star]) });
    const { unmount } = page(member);
    expect(await screen.findByText('Star')).toBeInTheDocument();
    expect(screen.getByText('The badges you got.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take it back' })).not.toBeInTheDocument();
    unmount();
    mockApi({ [LIST]: pageOf([]) });
    page();
    expect(await screen.findByText('No badge was given yet.')).toBeInTheDocument();
  });
});

describe('The badges of one person', () => {
  const PROGRESS = `GET ${ADMIN}/badge-awards/progress`;
  const at = '2026-12-10T10:00:00Z';
  const badge = { id: 'g1', title: 'Star', description: 'For great work', image: { id: 'f1', name: 's.png', mime: 'image/png', size: 1 }, condition: 'manual' };
  const held: BadgeProgress = { badge, held: true, revoked: false, award: { id: 'w1', at, reason: 'Great quarter', given: 'hand' }, has: null, needs: null };
  const walking: BadgeProgress = { badge: { ...badge, id: 'g2', title: 'Complete', description: null, image: null, condition: 'profile-complete' }, held: false, revoked: false, award: null, has: 4, needs: 6 };
  const taken: BadgeProgress = { ...held, badge: { ...badge, id: 'g3', title: 'Lead' }, held: false, revoked: true };
  const page = (session = owner) => renderPage(<PersonBadges email="asha@acme.com" />, { definition, session });

  it('shows what they hold and how far they are with the rest', async () => {
    const BACK = `POST ${ADMIN}/badge-awards/w1/revoke`;
    const api = mockApi({ [PROGRESS]: { items: [held, walking, taken] }, [BACK]: record({}) });
    page();
    const star = within(await screen.findByRole('group', { name: 'Star' }));
    expect(star.getByText(`Since ${formatDateTime(at)} · Great quarter`)).toBeInTheDocument();
    expect(star.getByText('Held')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Complete' })).getByText('4 of 6')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progress of Complete' })).toHaveAttribute('aria-valuenow', '67');
    const lead = within(screen.getByRole('group', { name: 'Lead' }));
    expect(lead.getByText('Taken back')).toBeInTheDocument();
    expect(lead.getByText('An owner or admin gives this one.')).toBeInTheDocument();
    expect(api.to(PROGRESS)[0]?.query.get('email')).toBe('asha@acme.com');
    await userEvent.click(star.getByRole('button', { name: 'Take it back: Star' }));
    await userEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    await userEvent.click(star.getByRole('button', { name: 'Take it back: Star' }));
    await takeBack('Given by mistake');
    await waitFor(() => expect(api.to(PROGRESS)).toHaveLength(2));
    expect(api.to(BACK)[0]?.body).toEqual({ reason: 'Given by mistake' });
  });

  it('shows no badges, a failed load, and nothing to take back for a plain member', async () => {
    const api = mockApi({ [PROGRESS]: { status: 500, body: { error: 'Badges are down' } } });
    page(member);
    expect(await screen.findByText('Badges are down')).toBeInTheDocument();
    api.set(PROGRESS, { items: [held] });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('For great work')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take it back: Star' })).not.toBeInTheDocument();
    mockApi({ [PROGRESS]: { items: [] } });
    page();
    expect(await screen.findByText('The organization has no badges yet.')).toBeInTheDocument();
  });
});
