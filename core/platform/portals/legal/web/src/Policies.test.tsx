import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { definition, LEGAL, M, member, owner, page, privacy } from './fixtures.ts';
import { Consents, Policies, PolicyForm } from './Policies.tsx';
import { slugify } from './schemas.ts';

const list = (session = member) => renderPage(<Policies title="Policies" />, { definition, session });
const form = (session = owner, onSaved = vi.fn()) => {
  renderPage(<PolicyForm policy={privacy} consent={false} onClose={() => {}} onSaved={onSaved} />, { definition, session });
  return onSaved;
};
const history = {
  items: [
    { id: 'p1', versionNo: 2, title: 'Privacy Policy', slug: 'privacy-policy', content: 'We keep little.', contentHash: 'b'.repeat(64), editedBy: 'nisha@acme.com', createdAt: '2026-11-02T10:00:00Z', isCurrent: true },
    { id: 'v1', versionNo: 1, title: 'Privacy Policy', slug: 'privacy-policy', content: 'We keep a lot.', contentHash: 'a'.repeat(64), editedBy: 'boss@acme.com', createdAt: '2026-10-01T10:00:00Z', isCurrent: false },
  ],
};

describe('Policies', () => {
  it('makes a slug from a title', () => {
    expect(slugify('Privacy Policy!')).toBe('privacy-policy');
    expect(slugify('  Terms & Conditions 2026 ')).toBe('terms-conditions-2026');
  });

  it('creates a policy with a slug made from its title', async () => {
    const api = mockApi({ [`GET ${M}/policies`]: page([]), [`POST ${LEGAL}/policies`]: privacy });
    list();
    expect(await screen.findByText('No policies yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New policy' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create policy' }));
    expect(await within(dialog).findByText('Title is required')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Cookie Policy');
    expect(within(dialog).getByLabelText('Slug')).toHaveValue('cookie-policy');
    await userEvent.type(within(dialog).getByLabelText('Content'), 'We use cookies.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create policy' }));
    await waitFor(() => expect(api.to(`POST ${LEGAL}/policies`)).toHaveLength(1));
    expect(api.to(`POST ${LEGAL}/policies`)[0]?.body).toMatchObject({
      title: 'Cookie Policy', slug: 'cookie-policy', category: 'other', status: 'draft', requiresAcceptance: true, sortOrder: 0, content: 'We use cookies.', notify: false,
    });
  });

  it('shows the server’s slug clash under the slug', async () => {
    mockApi({
      [`GET ${M}/policies`]: page([]),
      [`POST ${LEGAL}/policies`]: { status: 422, body: { error: 'Check the highlighted fields', fields: { slug: 'A policy with this slug already exists' } } },
    });
    list();
    await userEvent.click(await screen.findByRole('button', { name: 'New policy' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Privacy Policy');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create policy' }));
    expect(await within(dialog).findByText('A policy with this slug already exists')).toBeInTheDocument();
  });

  it('offers to tell everyone who accepted when an owner rewords a published policy', async () => {
    const api = mockApi({
      [`GET ${LEGAL}/policies/p1/reach`]: { count: 2, alreadyNotified: false, lastNotifiedAt: null, lastNotifiedCount: null },
      [`PUT ${LEGAL}/policies/p1`]: { policy: privacy, notified: 2 },
    });
    const onSaved = form();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText(/accepted this policy/)).not.toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Content'), ' Even less now.');
    expect(await within(dialog).findByText('2 people have accepted this policy.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByLabelText('Tell everyone who accepted this policy about the change'));
    await userEvent.type(within(dialog).getByLabelText('What changed'), 'Shorter retention');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.to(`PUT ${LEGAL}/policies/p1`)[0]?.body).toMatchObject({ content: 'We keep little. Even less now.', notify: true, notifySummary: 'Shorter retention', version: 3 });
  });

  it('does not offer the notice to a member', async () => {
    mockApi({});
    form(member);
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Content'), ' More.');
    expect(within(dialog).queryByText(/Tell everyone/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Send change notice' })).not.toBeInTheDocument();
  });

  it('lists every wording, newest first', async () => {
    mockApi({ [`GET ${LEGAL}/policies/p1/versions`]: history });
    form();
    await userEvent.click(screen.getByRole('button', { name: 'Version history (2)' }));
    const dialog = screen.getAllByRole('dialog').at(-1)!;
    expect(await within(dialog).findByText(/Version 2 \(current\)/)).toBeInTheDocument();
    expect(within(dialog).getByText('We keep a lot.')).toBeInTheDocument();
    expect(within(dialog).getByText(/boss@acme.com/)).toBeInTheDocument();
  });

  it('sends a change notice after confirming', async () => {
    const api = mockApi({
      [`GET ${LEGAL}/policies/p1/reach`]: { count: 1, alreadyNotified: false, lastNotifiedAt: null, lastNotifiedCount: null },
      [`POST ${LEGAL}/policies/p1/notify`]: { policy: privacy, notified: 1 },
    });
    form();
    await userEvent.click(screen.getByRole('button', { name: 'Send change notice' }));
    const confirm = screen.getAllByRole('dialog').at(-1)!;
    expect(await within(confirm).findByText(/goes to the 1 person who accepted it/)).toBeInTheDocument();
    await userEvent.type(within(confirm).getByLabelText('What changed'), 'Typo fixes');
    await userEvent.click(within(confirm).getByRole('button', { name: 'Send notice' }));
    expect(await screen.findByText('Change notice queued for 1 person.')).toBeInTheDocument();
    expect(api.to(`POST ${LEGAL}/policies/p1/notify`)[0]?.body).toEqual({ summary: 'Typo fixes' });
  });
});

describe('Consents', () => {
  it('lists only consent forms and checks their wording', async () => {
    const api = mockApi({ [`GET ${M}/policies`]: page([]), [`POST ${LEGAL}/policies`]: record({ ...privacy.values, category: 'consent' }, { id: 'p2' }) });
    renderPage(<Consents title="Consents" />, { definition, session: member });
    await screen.findByText('No consent forms yet.');
    expect(api.to(`GET ${M}/policies`)[0]?.query.get('f.category')).toBe('consent');
    await userEvent.click(screen.getByRole('button', { name: 'New consent form' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Photo consent');
    await userEvent.type(within(dialog).getByLabelText('Consent text'), 'Too short');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create consent form' }));
    expect(await within(dialog).findByText('Consent text must be at least 20 characters')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Consent text'), ' but now it is long enough.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create consent form' }));
    await waitFor(() => expect(api.to(`POST ${LEGAL}/policies`)).toHaveLength(1));
    expect(api.to(`POST ${LEGAL}/policies`)[0]?.body).toMatchObject({ category: 'consent', slug: 'photo-consent' });
  });
});
