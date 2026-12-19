import { type ApiCall, checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { config, CRM, definition, owner, score } from '../fixtures.ts';
import type { ItemRow, LeadPreview, LeadQuality, QualityEvent } from './api.ts';
import { evidenceSchema } from '../schemas.ts';
import { EvidenceDialog } from './EvidenceDialog.tsx';
import { isExpired, LeadQualityTab } from './LeadQualityTab.tsx';
import { PreviewDialog } from './PreviewDialog.tsx';

vi.setConfig({ testTimeout: 30_000 });

const Q = `${CRM}/leads/l1/quality`;
const items: ItemRow[] = [
  { key: 'uniqueness', criterion: 'Not already in the CRM', name: 'Not already in the CRM', points: 20, earned: 20, status: 'verified', mandatory: true, autoCheck: 'crm-uniqueness', threshold: null, guidance: '',
    evidence: { status: 'verified', note: 'No other lead shares its phone.', evidence: 'No other lead shares its phone.', source: '', by: 'system', at: '2026-12-01T10:00:00Z', auto: true, via: 'system', provider: 'crm', method: 'database', confidence: 'high', configVersion: 1, expiresAt: '2000-01-01T00:00:00Z' } },
  { key: 'contact.decision_maker', criterion: 'Reachable contact', name: 'Decision maker identified', points: 10, earned: 0, status: 'pending', mandatory: false, autoCheck: 'maps-reviews-min', threshold: 20, guidance: 'We know who decides.', evidence: null },
];
const quality = (over: Partial<LeadQuality> = {}): LeadQuality => ({
  leadId: 'l1', leadName: 'Blue Cafe', scored: true, recorded: true, result: score, current: score, items, evidence: {},
  scoredVersion: 1, publishedVersion: 1, stale: false, scoredAt: '2026-12-01T10:00:00Z', origin: 'research', candidate: 'c1', completenessPct: 50,
  diagnostics: {
    api: [{ code: 'provider-timeout', provider: 'maps', check: 'maps-listing', item: 'maps', message: 'The maps provider did not answer in time.', api: true, at: '2026-12-01T10:00:00Z' }],
    evidence: [{ code: 'not-found', provider: 'website', check: 'website-reachable', item: 'site', message: 'The website did not open.', api: false, at: '2026-12-01T10:00:00Z' }],
  },
  findings: [{ kind: 'maps-listing', label: 'Blue Cafe, Pune', rating: 4.5, reviews: 120, url: 'https://maps.example.com/blue' }],
  intelCheckedAt: null, config, canManage: true, ...over,
});
const history: { events: QualityEvent[] } = {
  events: [
    { id: 'e1', kind: 'score', lead: 'l1', trigger: 'recalculate', via: 'manual', by: 'owner@acme.com', at: '2026-12-01T10:00:00Z', version: 1, note: null, scoreBefore: 30, scoreAfter: 40, delta: 10, classification: 'warm', qualification: 'pending-verification', items: null, detail: null },
    { id: 'e2', kind: 'evidence', lead: 'l1', trigger: 'evidence', via: 'mcp', by: 'agent@acme.com', at: '2026-12-01T09:00:00Z', version: 1, note: null, scoreBefore: null, scoreAfter: null, delta: null, classification: null, qualification: null, items: ['contact.phone'], detail: null },
  ],
};
const scored = { score: { ...score, score: 50 }, evidence: {}, diagnostics: [], skipped: ['maps: the maps-listing check failed (timeout).'], conflicts: [], before: 40 };
const preview: LeadPreview = {
  leadId: 'l1', name: 'Blue Cafe', before: 40, after: 50, delta: 10, qualificationBefore: 'pending-verification', qualificationAfter: 'qualified',
  classificationBefore: 'warm', classificationAfter: 'warm', model: { version: 1, draft: false }, saved: false,
  changes: [{ key: 'contact.decision_maker', name: 'Decision maker identified', before: 'pending', after: 'verified', earnedBefore: 0, earnedAfter: 10 }],
};
const routes = (over: Record<string, unknown> = {}) => ({ [`GET ${Q}`]: quality(), [`GET ${Q}/history`]: history, ...over });

describe('Lead quality tab helpers', () => {
  it('checks evidence and links, and knows when an observation expired', () => {
    const checkEvidence = (form: object) => checkForm(evidenceSchema, form).errors;
    expect(checkEvidence({ status: 'verified', evidence: 'ok', source: '', notes: '' }).evidence).toMatch(/at least 3/);
    expect(checkEvidence({ status: 'failed', evidence: '', source: '', notes: '' }).evidence).toMatch(/not met/);
    expect(checkEvidence({ status: 'verified', evidence: 'Seen on the site', source: 'ftp://x', notes: '' }).source).toMatch(/http/);
    expect(checkEvidence({ status: 'verified', evidence: 'Seen on the site', source: 'https://blue.cafe', notes: 'x'.repeat(1001) }).notes).toMatch(/1000/);
    expect(checkEvidence({ status: 'pending', evidence: '', source: '', notes: '' })).toEqual({});
    expect(checkEvidence({ status: 'verified', evidence: 'Seen on the site', source: 'https://blue.cafe/menu' })).toEqual({});
    expect(checkEvidence({ status: 'verified', evidence: 'Seen on the site', source: 'blue.cafe' }).source).toMatch(/http/);
    expect(isExpired('2000-01-01T00:00:00Z')).toBe(true);
    expect(isExpired('2999-01-01T00:00:00Z')).toBe(false);
    expect(isExpired(null)).toBe(false);
  });
});

describe('Lead quality tab', () => {
  it('shows the score, gates, breakdown with evidence, diagnostics, findings and history', async () => {
    mockApi(routes());
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    expect(await screen.findByText('40/100')).toBeInTheDocument();
    expect(screen.getAllByText('Pending verification').length).toBeGreaterThan(0);
    expect(screen.getByText('Lead research')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Gates' })).getByText('Not already in the CRM')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show the items of Not already in the CRM' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Evidence' }));
    const panel = screen.getByLabelText('Item evidence');
    expect(within(panel).getByText('No other lead shares its phone.')).toBeInTheDocument();
    expect(within(panel).getByText('crm · database · high confidence')).toBeInTheDocument();
    expect(within(panel).getByText(/^Expired .*; reverify$/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'API trouble' })).getByText(/did not answer in time/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Evidence' })).getByText(/did not open/)).toBeInTheDocument();
    expect(within(screen.getByLabelText('Findings')).getByText(/rating 4.5 · 120 reviews/)).toBeInTheDocument();
    const rows = within(screen.getByRole('table', { name: 'Score history' })).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Recalculated');
    expect(rows[1]).toHaveTextContent('30 → 40 (+10)');
    expect(rows[2]).toHaveTextContent('Evidence: contact.phone');
    expect(rows[2]).toHaveTextContent('Through MCP');
  });

  it('warns when not scored or scored with an older model', async () => {
    mockApi(routes({ [`GET ${Q}`]: quality({ scored: false, stale: true, scoredVersion: 1, publishedVersion: 2, findings: [] }) }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    expect(await screen.findByText('This lead has not been scored yet. Recalculate to score it.')).toBeInTheDocument();
    expect(screen.getByText(/The scoring model changed since this lead was scored \(version 1 then, version 2 now\)/)).toBeInTheDocument();
    expect(screen.getByText('Not scored')).toBeInTheDocument();
  });

  it('recalculates and lists the skipped checks', async () => {
    const api = mockApi(routes({ [`POST ${Q}/recalculate`]: scored }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Recalculate' }));
    expect(await screen.findByText('Score recalculated: 40 → 50.')).toBeInTheDocument();
    expect(screen.getByText('maps: the maps-listing check failed (timeout).')).toBeInTheDocument();
    expect(api.to(`POST ${Q}/recalculate`)).toHaveLength(1);
  });

  it('starts a reverification and a deep verification job', async () => {
    const api = mockApi(routes({
      [`POST ${Q}/reverify`]: ({ body }: ApiCall) => ({ jobId: (body as { deep: boolean }).deep ? 'j2' : 'j1', total: 1 }),
      'GET /api/o/acme/jobs/j1': { id: 'j1', kind: 'lead-quality-recalc', label: 'Reverify lead', status: 'running', percent: 0.5, done: 0, total: 1 },
    }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Reverify' }));
    expect(await screen.findByText('Reverification started.')).toBeInTheDocument();
    expect(api.to(`POST ${Q}/reverify`)[0]?.body).toEqual({ deep: false });
    expect(screen.getByRole('button', { name: 'Deep verification' })).toBeDisabled();
  });

  it('shows a refused recalculation', async () => {
    mockApi(routes({ [`POST ${Q}/recalculate`]: { status: 409, body: { error: 'This lead was being scored by someone else at the same moment. Try again.' } } }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Recalculate' }));
    expect(await screen.findByText('This lead was being scored by someone else at the same moment. Try again.')).toBeInTheDocument();
  });

  it('records evidence for an item', async () => {
    const api = mockApi(routes({ [`POST ${Q}/evidence`]: { ...scored, skipped: [] } }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Show the items of Reachable contact' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Record evidence' }));
    const dialog = screen.getByRole('dialog', { name: 'Record evidence' });
    expect(within(dialog).getByText('We know who decides.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Evidence/), 'Owner named on Instagram');
    await userEvent.type(within(dialog).getByLabelText('Source link'), 'https://instagram.com/bluecafe');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save evidence' }));
    expect(await screen.findByText('Evidence saved. Score 50.')).toBeInTheDocument();
    expect(api.to(`POST ${Q}/evidence`)[0]?.body).toEqual({
      decisions: [{ key: 'contact.decision_maker', status: 'verified', evidence: 'Owner named on Instagram', source: 'https://instagram.com/bluecafe', notes: '' }],
    });
  });

  it('opens the preview of a recheck', async () => {
    mockApi(routes({ [`POST ${Q}/preview`]: preview }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Preview changes' }));
    const dialog = screen.getByRole('dialog', { name: 'What a recheck would change' });
    expect(await within(dialog).findByText('Score 40 → 50 (+10)')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows a failed load', async () => {
    mockApi(routes({ [`GET ${Q}`]: { status: 404, body: { error: 'No such lead.' } } }));
    renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });
    expect(await screen.findByText('No such lead.')).toBeInTheDocument();
  });
});

describe('Record evidence dialog', () => {
  const item = items[1]!;

  it('checks the form before sending and clears a decision', async () => {
    const api = mockApi({ [`POST ${Q}/evidence`]: scored });
    const onSaved = vi.fn();
    const onClose = vi.fn();
    renderPage(<EvidenceDialog org="acme" leadId="l1" item={item} onClose={onClose} onSaved={onSaved} />, { session: owner, definition });
    expect(screen.getByText(/Maps listing has at least N reviews \(20\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Not met'));
    await userEvent.click(screen.getByRole('button', { name: 'Save evidence' }));
    expect(await screen.findByText('Say why it is not met (at least 3 characters).')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
    await userEvent.click(screen.getByLabelText('Clear decision'));
    await userEvent.click(screen.getByRole('button', { name: 'Clear decision' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.to(`POST ${Q}/evidence`)[0]?.body).toMatchObject({ decisions: [{ status: 'pending' }] });
    expect(onClose).toHaveBeenCalled();
  });

  it('lists every rule the server refused', async () => {
    mockApi({ [`POST ${Q}/evidence`]: { status: 422, body: { error: 'The evidence has problems.', problems: ['Verified evidence needs at least 3 characters.', 'An agent must give a source link.'] } } });
    renderPage(<EvidenceDialog org="acme" leadId="l1" item={item} onClose={() => undefined} onSaved={() => undefined} />, { session: owner, definition });
    await userEvent.type(screen.getByLabelText(/^Evidence/), 'Owner named');
    await userEvent.click(screen.getByRole('button', { name: 'Save evidence' }));
    const list = await screen.findByRole('list', { name: 'Refusals' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('Preview dialog', () => {
  it('previews with the draft model, and shows a refusal', async () => {
    const api = mockApi({ [`POST ${Q}/preview`]: ({ body }: ApiCall) => ((body as { useDraft: boolean }).useDraft ? { status: 404, body: { error: 'There is no draft scoring model to preview.' } } : { ...preview, changes: [] }) });
    renderPage(<PreviewDialog org="acme" leadId="l1" hasDraft onClose={() => undefined} />, { session: owner, definition });
    expect(await screen.findByText('No item would change.')).toBeInTheDocument();
    expect(screen.getByLabelText('Call the outside checks')).toBeDisabled();
    await userEvent.click(screen.getByLabelText('Use the draft model'));
    expect(await screen.findByText('There is no draft scoring model to preview.')).toBeInTheDocument();
    expect(api.to(`POST ${Q}/preview`).map((c) => c.body)).toEqual([{ useDraft: false }, { useDraft: true }]);
  });
});
