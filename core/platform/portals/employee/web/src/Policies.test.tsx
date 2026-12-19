import { formatDate, formatDateTime } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Paper, Policy, PolicyText } from './desk.ts';
import { definition, ME, member } from './fixtures.ts';
import { Policies } from './Policies.tsx';

const P = `${ME}/policies`;
const policy = (id: string, over: Partial<Policy> = {}): Policy => ({
  id, title: `Policy ${id}`, category: 'acceptable-use', revision: 2, effectiveDate: '2026-12-01', waits: false, changed: false, message: null, answerBy: null, acceptedAt: null, signedName: null, ...over,
});
const paper = (id: string, over: Partial<Paper> = {}): Paper => ({ id, title: `Paper ${id}`, kind: 'contract', status: 'sent', message: null, sentAt: '2026-12-02T08:00:00.000Z', answerBy: null, closedAt: null, ...over });
const text = (p: Policy, content = 'Lock your screen.\nAlways.'): PolicyText => ({ ...p, content, contentHash: 'h1' });
const page = (at = '/o/acme/policies') => renderPage(<Policies title="Policies and papers" />, { definition, session: member, path: at });

describe('Policies and papers', () => {
  it('reads a policy and accepts it with a name', async () => {
    const waits = policy('a', { waits: true, message: 'Please by Friday', answerBy: '2026-12-31' });
    const api = mockApi({ [`GET ${P}`]: { policies: [waits], papers: [] }, [`GET ${P}/a`]: text(waits), [`POST ${P}/a/accept`]: { status: 409, body: { error: 'The wording changed a moment ago. Read it again' } } });
    page();
    expect(await screen.findByText('1 policy waits for you. Read it, then accept it with your name.')).toBeInTheDocument();
    for (const t of ['To accept', 'Acceptable use', 'Please by Friday', formatDate('2026-12-31'), 'Nothing to sign.']) expect(screen.getByText(t)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Read and accept' }));
    const d = within(await screen.findByRole('dialog', { name: 'Policy a' }));
    expect(d.getByText(/Lock your screen/)).toBeInTheDocument();
    expect(d.getByText(`Valid from ${formatDate('2026-12-01')}`)).toBeInTheDocument();
    await userEvent.click(d.getByRole('button', { name: 'Accept and sign' }));
    expect(await d.findByText('Read it first, then tick this.')).toBeInTheDocument();
    expect(d.getByText('Type your name to sign.')).toBeInTheDocument();
    await userEvent.click(d.getByRole('checkbox'));
    await userEvent.type(d.getByLabelText(/Your full name/), 'Asha Rao');
    await userEvent.click(d.getByRole('button', { name: 'Accept and sign' }));
    expect(await d.findByText('The wording changed a moment ago. Read it again')).toBeInTheDocument();
    const done = { ...waits, waits: false, acceptedAt: '2026-12-19T09:00:00.000Z', signedName: 'Asha Rao' };
    api.set(`POST ${P}/a/accept`, text(done));
    api.set(`GET ${P}/a`, text(done));
    api.set(`GET ${P}`, { policies: [done], papers: [] });
    await userEvent.click(d.getByRole('button', { name: 'Accept and sign' }));
    expect(await d.findByText(`You accepted it on ${formatDateTime(done.acceptedAt)} as Asha Rao.`)).toBeInTheDocument();
    expect(api.to(`POST ${P}/a/accept`)[1]!.body).toEqual({ contentHash: 'h1', signedName: 'Asha Rao' });
    await userEvent.click(d.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Accepted')).toBeInTheDocument();
    expect(screen.queryByText(/waits for you/)).not.toBeInTheDocument();
  });

  it('asks again after a change, and shows one that need not be accepted', async () => {
    const changed = policy('a', { waits: true, changed: true });
    const free = policy('b', { category: null, effectiveDate: null });
    const old = policy('c', { acceptedAt: '2026-11-02T09:00:00.000Z' });
    mockApi({
      [`GET ${P}`]: { policies: [changed, policy('d', { waits: true }), free, old], papers: [] },
      [`GET ${P}/a`]: text(changed, '<p>Rich <strong>words</strong></p>'), [`GET ${P}/b`]: text(free), [`GET ${P}/c`]: text(old),
    });
    const { unmount } = page('/o/acme/policies?policy=a');
    const d = within(await screen.findByRole('dialog'));
    expect(await d.findByText('The wording changed since you accepted it.')).toBeInTheDocument();
    expect(d.getByText('words').tagName).toBe('STRONG');
    expect(screen.getByText('2 policies wait for you. Read it, then accept it with your name.')).toBeInTheDocument();
    expect(screen.getByText('Changed, accept again')).toBeInTheDocument();
    unmount();
    page('/o/acme/policies?policy=c');
    expect(await screen.findByText(`You accepted it on ${formatDateTime('2026-11-02T09:00:00.000Z')}.`)).toBeInTheDocument();
  });

  it('lists the papers to sign', async () => {
    mockApi({ [`GET ${P}`]: { policies: [], papers: [paper('a', { message: 'Your new contract', answerBy: '2026-12-24' }), paper('b', { kind: 'document', status: 'signed', closedAt: '2026-12-05T08:00:00.000Z' })] } });
    page();
    expect(await screen.findByText('No policies yet.')).toBeInTheDocument();
    for (const t of ['To sign', 'Contract', 'Your new contract', formatDate('2026-12-24'), 'Signed', 'Document', formatDate('2026-12-05T08:00:00.000Z')]) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.getAllByText('Sign it with your personal link in the email from Legal.')).toHaveLength(1);
  });
});
