import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AcceptanceDetailDialog, AcceptanceForm, AcceptanceLog } from './AcceptanceLog.tsx';
import type { AcceptanceDetail } from './api.ts';
import { acceptance, definition, LEGAL, M, member, page, privacy } from './fixtures.ts';

const terms = record({ title: 'Terms of Service', status: 'published', category: 'terms', content: 'Be nice.' }, { id: 'p2' });
const wording = (versionNo: number, isCurrent: boolean, contentHash: string, content: string) =>
  ({ id: `w${versionNo}`, versionNo, title: 'Privacy Policy', slug: 'privacy-policy', content, contentHash, editedBy: 'nisha@acme.com', createdAt: '2026-10-01T10:00:00Z', isCurrent });
const detail = (over: Partial<AcceptanceDetail> = {}): AcceptanceDetail => ({
  acceptance,
  policy: privacy,
  acceptedVersion: wording(1, false, 'abc123', 'We keep a lot.'),
  isCurrent: false,
  policyHistory: [wording(1, false, 'abc123', 'We keep a lot.'), wording(2, true, 'def456', 'We keep little.')],
  personAcceptances: [acceptance],
  outstanding: [privacy],
  ...over,
});

describe('Acceptance log', () => {
  it('lists who accepted what', async () => {
    mockApi({ [`GET ${M}/acceptances`]: page([acceptance]) });
    renderPage(<AcceptanceLog title="Acceptance log" />, { definition, session: member });
    expect(await screen.findByText('a@x.com')).toBeInTheDocument();
  });

  it('says when nobody has accepted anything', async () => {
    mockApi({ [`GET ${M}/acceptances`]: page([]) });
    renderPage(<AcceptanceLog title="Acceptance log" />, { definition, session: member });
    expect(await screen.findByText('Nobody has accepted a policy yet.')).toBeInTheDocument();
  });

  it('records an acceptance of published policies', async () => {
    const onSaved = vi.fn();
    const api = mockApi({ [`GET ${M}/policies`]: page([privacy, terms]), [`POST ${LEGAL}/acceptances`]: { items: [acceptance] } });
    renderPage(<AcceptanceForm onClose={() => {}} onSaved={onSaved} />, { definition, session: member });
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(api.to(`GET ${M}/policies`)[0]?.query.get('f.status')).toBe('published'));
    await userEvent.type(within(dialog).getByLabelText('Email'), 'bad');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Enter a valid email address')).toBeInTheDocument();
    expect(within(dialog).getByText('Select at least one policy to accept')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Email'));
    await userEvent.type(within(dialog).getByLabelText('Email'), 'a@x.com');
    await userEvent.click(within(dialog).getByLabelText('Policies'));
    await userEvent.click(await screen.findByRole('option', { name: 'Terms of Service' }));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.to(`POST ${LEGAL}/acceptances`)[0]?.body).toMatchObject({ email: 'a@x.com', policyIds: ['p2'], method: 'manual', surface: 'portal' });
  });

  it('records a consent only with the name it was signed with', async () => {
    const api = mockApi({ [`GET ${M}/policies`]: page([]) });
    renderPage(<AcceptanceForm consent onClose={() => {}} onSaved={() => {}} />, { definition, session: member });
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(api.to(`GET ${M}/policies`)[0]?.query.get('f.category')).toBe('consent'));
    expect(await within(dialog).findByText('Nothing is published yet.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record' }));
    expect(await within(dialog).findByText('Type the name the consent is signed with')).toBeInTheDocument();
  });

  it('shows the accepted wording against the current one and what is still owed', async () => {
    mockApi({ [`GET ${LEGAL}/acceptances/a1/detail`]: detail() });
    renderPage(<AcceptanceDetailDialog acceptance={acceptance} onClose={() => {}} />, { definition, session: member });
    expect(await screen.findByText('Accepted version 1; the policy has changed since.')).toBeInTheDocument();
    expect(screen.getByText('We keep a lot.')).toBeInTheDocument();
    expect(screen.getByText(/Version 2 \(current\)/)).toBeInTheDocument();
    expect(screen.getByText('Still to accept').parentElement?.parentElement).toHaveTextContent('Privacy Policy');
  });

  it('says when the current wording was accepted and nothing is owed', async () => {
    mockApi({ [`GET ${LEGAL}/acceptances/a1/detail`]: detail({ acceptedVersion: wording(2, true, 'abc123', 'We keep little.'), isCurrent: true, outstanding: [] }) });
    renderPage(<AcceptanceDetailDialog acceptance={acceptance} onClose={() => {}} />, { definition, session: member });
    expect(await screen.findByText('Accepted the current wording (version 2).')).toBeInTheDocument();
    expect(screen.getByText('Nothing: every published policy is accepted in its current wording.')).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${LEGAL}/acceptances/a1/detail`]: { status: 404, body: { error: 'Acceptance not found' } } });
    renderPage(<AcceptanceDetailDialog acceptance={acceptance} onClose={() => {}} />, { definition, session: member });
    expect(await screen.findByText('Acceptance not found')).toBeInTheDocument();
  });
});
