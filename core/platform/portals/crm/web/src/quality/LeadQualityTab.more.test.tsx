import { ApiError } from '@dashapp/platform-ui';
import { type ApiCall, checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { config, CRM, definition, owner, score } from '../fixtures.ts';
import { issuesOf, problemsOf, type ItemRow, type LeadPreview, type LeadQuality, type Provenance, type QualityEvent } from './api.ts';
import { evidenceSchema } from '../schemas.ts';
import { EvidenceDialog } from './EvidenceDialog.tsx';
import { checkLabel, signed, statusOf } from './labels.ts';
import { EvidencePanel, LeadQualityTab } from './LeadQualityTab.tsx';
import { PreviewDialog } from './PreviewDialog.tsx';

vi.setConfig({ testTimeout: 30_000 });

const Q = `${CRM}/leads/l1/quality`;
const item = (over: Partial<ItemRow> = {}): ItemRow => ({
  key: 'k', criterion: 'Reach', name: 'Followers', points: 10, earned: 0, status: 'pending', mandatory: false, autoCheck: 'none', threshold: null, guidance: '', evidence: null, ...over,
});
const quality = (over: Partial<LeadQuality> = {}): LeadQuality => ({
  leadId: 'l1', leadName: 'Blue Cafe', scored: true, recorded: true, result: score, current: score, items: [], evidence: {},
  scoredVersion: 1, publishedVersion: 1, stale: false, scoredAt: '2026-12-01T10:00:00Z', origin: 'manual', candidate: null, completenessPct: 50,
  diagnostics: { api: [], evidence: [] }, findings: [], intelCheckedAt: null, config, canManage: true, ...over,
});
const event = (over: Partial<QualityEvent>): QualityEvent => ({
  id: 'e', kind: 'score', lead: 'l1', trigger: null, via: 'manual', by: 'owner@acme.com', at: null, version: 1, note: null, scoreBefore: null, scoreAfter: null,
  delta: null, classification: null, qualification: null, items: null, detail: null, ...over,
});
const preview = (over: Partial<LeadPreview> = {}): LeadPreview => ({
  leadId: 'l1', name: 'Blue Cafe', before: null, after: 50, delta: null, qualificationBefore: null, qualificationAfter: 'strange',
  classificationBefore: null, classificationAfter: 'warm', model: { version: 2, draft: true }, saved: false,
  changes: [{ key: 'k', name: 'Followers', before: null, after: 'verified', earnedBefore: null, earnedAfter: null }], ...over,
});
const tab = () => renderPage(<LeadQualityTab org="acme" leadId="l1" />, { session: owner, definition });

describe('Quality labels and errors', () => {
  it('names checks and statuses, signs numbers, and reads issues and problems from refusals', () => {
    expect(checkLabel('mystery')).toBe('mystery');
    expect(statusOf(null)).toEqual({ label: '—', tone: 'neutral' });
    expect(statusOf('odd')).toEqual({ label: 'odd', tone: 'neutral' });
    expect(statusOf('verified').label).toBe('Verified');
    expect(signed(null)).toBe('—');
    expect(signed(undefined)).toBe('—');
    expect(signed(3)).toBe('+3');
    expect(signed(-2)).toBe('-2');
    const issues = [{ path: 'bands', code: 'x', message: 'Bad', amount: null }];
    expect(issuesOf(new ApiError(422, 'No', {}, { issues }))).toEqual(issues);
    expect(issuesOf(new ApiError(422, 'No', {}, { issues: 'nope' }))).toEqual([]);
    expect(issuesOf(new Error('x'))).toEqual([]);
    expect(problemsOf(new ApiError(422, 'No', {}, { problems: ['Too short'] }))).toEqual(['Too short']);
    expect(problemsOf(new ApiError(422, 'No', {}, null))).toEqual([]);
    expect(checkForm(evidenceSchema, { status: 'verified', evidence: 'x'.repeat(1001), source: '', notes: '' }).errors.evidence).toBe('Keep it to 1000 characters.');
  });
});

describe('Evidence panel', () => {
  const base: Provenance = { status: 'verified', note: '', source: '', by: 'sam@acme.com', at: '', auto: false };

  it('says when there is no evidence', () => {
    renderPage(<EvidencePanel evidence={null} />, { session: owner, definition });
    expect(screen.getByText('No evidence recorded yet.')).toBeInTheDocument();
  });

  it('shows a bare manual decision with dashes', () => {
    renderPage(<EvidencePanel evidence={base} />, { session: owner, definition });
    const panel = screen.getByLabelText('Item evidence');
    expect(within(panel).getAllByText('—')).toHaveLength(4);
    expect(within(panel).getByText('sam@acme.com')).toBeInTheDocument();
    expect(within(panel).queryByText('Observed')).not.toBeInTheDocument();
    expect(within(panel).queryByText('Model version')).not.toBeInTheDocument();
  });

  it('shows the note, conflict, source, channel, observation, freshness, more sources and notes', () => {
    renderPage(<EvidencePanel evidence={{
      ...base, note: 'Seen on maps', source: 'https://maps/x', sources: ['https://maps/x', 'https://site/y'], via: 'robot', at: '2026-12-01T10:00:00Z',
      method: 'scrape', observed: 0, expiresAt: '2999-01-01T00:00:00Z', conflict: 'A person said otherwise', notes: 'Double-checked',
    }} />, { session: owner, definition });
    const panel = screen.getByLabelText('Item evidence');
    expect(within(panel).getByText('Seen on maps')).toBeInTheDocument();
    expect(within(panel).getByText('A person said otherwise')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'https://maps/x' })).toBeInTheDocument();
    expect(within(panel).getByText('sam@acme.com · robot')).toBeInTheDocument();
    expect(within(panel).getByText('scrape')).toBeInTheDocument();
    expect(within(panel).getByText('0')).toBeInTheDocument();
    expect(within(panel).getByText(/^Fresh until /)).toBeInTheDocument();
    expect(within(panel).getByText('More sources')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'https://site/y' })).toBeInTheDocument();
    expect(within(panel).getByText('Double-checked')).toBeInTheDocument();
  });

  it('hides an empty observation', () => {
    renderPage(<EvidencePanel evidence={{ ...base, observed: '' }} />, { session: owner, definition });
    expect(screen.queryByText('Observed')).not.toBeInTheDocument();
  });
});

describe('Lead quality tab, more cases', () => {
  it('shows a gates-only model with failing and pending gates, mixed groups, findings and odd history', async () => {
    mockApi({
      [`GET ${Q}`]: quality({
        scoredAt: '2026-12-01T10:00:00Z', scoredVersion: null, intelCheckedAt: '2026-12-02T10:00:00Z', origin: 'import',
        result: {
          ...score, tone: 'success', classificationLabel: 'Hot', qualification: 'qualified', verification: 'odd', minQualificationScore: null,
          gates: [{ key: 'g1', name: 'Phone', state: 'failed' }, { key: 'g2', name: 'Reviews', state: 'pending' }],
        },
        items: [
          item({ key: 'a', criterion: 'Reach', status: 'verified', earned: 10, mandatory: true, evidence: { status: 'verified', note: 'ok', source: '', by: 'x', at: '', auto: true, conflict: 'Disagrees' } }),
          item({ key: 'b', criterion: 'Reach', status: 'failed' }),
          item({ key: 'c', criterion: 'Fit', status: 'pending', autoCheck: 'maps-reviews-min', threshold: 5 }),
          item({ key: 'd', criterion: 'Fit', status: 'failed' }),
          item({ key: 'e', criterion: 'Tone', status: 'failed' }),
          item({ key: 'f', criterion: 'Tone', status: 'odd' as 'failed' }),
        ],
        diagnostics: { api: [{ code: 'RATE_LIMITED', provider: 'maps', check: 'maps-listing', item: '', message: 'Slow down.', api: true, at: '' }], evidence: [] },
        findings: [
          { kind: 'social-profile', label: '', followers: 900, lastPostAt: '2026-11-01T10:00:00Z', detail: 'Active' },
          { kind: 'website', label: 'Blue site', url: 'https://blue.in' },
        ],
      }),
      [`GET ${Q}/history`]: { events: [
        event({ id: 'e1', kind: 'config-discard', trigger: null, via: 'robot' as 'ai', qualification: 'odd' }),
        event({ id: 'e2', kind: 'evidence', items: null, qualification: 'qualified' }),
        event({ id: 'e3', kind: 'score', trigger: 'unknown-trigger', scoreBefore: null, scoreAfter: null, delta: 0 }),
      ] },
    });
    tab();
    expect(await screen.findByText('Hot')).toBeInTheDocument();
    expect(screen.getAllByText('odd').length).toBeGreaterThan(1);
    expect(screen.getByText('Gates only')).toBeInTheDocument();
    expect(screen.getByText(/· v—$/)).toBeInTheDocument();
    expect(screen.queryByText('Not run yet')).not.toBeInTheDocument();
    expect(screen.getByText('import')).toBeInTheDocument();
    const gates = screen.getByRole('list', { name: 'Gates' });
    expect(within(gates).getByText('Blocks qualification')).toBeInTheDocument();
    expect(within(gates).getByText('Must be verified to qualify')).toBeInTheDocument();
    expect(screen.queryByText('Every gate passed.')).not.toBeInTheDocument();
    const breakdown = screen.getByRole('table', { name: 'Score breakdown' });
    const rows = within(breakdown).getAllByRole('row');
    expect(rows.find((r) => r.textContent?.startsWith('Reach'))).toHaveTextContent('Reach · required');
    expect(rows.find((r) => r.textContent?.startsWith('Reach'))).toHaveTextContent('Partly verified');
    expect(rows.find((r) => r.textContent?.startsWith('Fit'))).toHaveTextContent('Pending');
    expect(rows.find((r) => r.textContent?.startsWith('Tone'))).toHaveTextContent('Not met');
    fireEvent.click(screen.getByRole('button', { name: 'Show the items of Reach' }));
    expect(await screen.findByText('Conflict')).toBeInTheDocument();
    expect(screen.getByText('Followers (required)')).toBeInTheDocument();
    const evidenceButtons = screen.getAllByRole('button', { name: 'Evidence' });
    fireEvent.click(evidenceButtons[0]!);
    expect(screen.getByLabelText('Item evidence')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide evidence' }));
    expect(screen.queryByLabelText('Item evidence')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the items of Reach' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show the items of Fit' }));
    expect(await screen.findByText(/Maps listing has at least N reviews · threshold 5/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'API trouble' })).getByText('The provider asked us to slow down')).toBeInTheDocument();
    expect(screen.getByText('None.')).toBeInTheDocument();
    const findings = screen.getByLabelText('Findings');
    expect(within(findings).getByText('Social profile: —')).toBeInTheDocument();
    expect(within(findings).getByText(/^Active · 900 followers · last post /)).toBeInTheDocument();
    expect(within(findings).getByText('website: Blue site')).toBeInTheDocument();
    const history = within(screen.getByRole('table', { name: 'Score history' })).getAllByRole('row');
    expect(history[1]).toHaveTextContent('—config-discard');
    expect(history[1]).toHaveTextContent('odd');
    expect(history[1]).toHaveTextContent('robot');
    expect(history[2]).toHaveTextContent('Evidence: Qualified');
    expect(history[3]).toHaveTextContent('unknown-trigger');
    expect(history[3]).toHaveTextContent('— → — (0)');
  });

  it('shows a model with no gates and every gate passed, a bad tone and no history', async () => {
    mockApi({
      [`GET ${Q}`]: quality({ scoredAt: null, result: { ...score, tone: 'error', qualification: 'odd' as 'qualified', gates: [] } }),
      [`GET ${Q}/history`]: { events: [] },
    });
    tab();
    expect(await screen.findByText('This model has no required items.')).toBeInTheDocument();
    expect(screen.getByText('No score events yet.')).toBeInTheDocument();
    expect(screen.queryByText('Every gate passed.')).not.toBeInTheDocument();
  });

  it('says every gate passed and shows a failed history load', async () => {
    mockApi({ [`GET ${Q}`]: quality(), [`GET ${Q}/history`]: { status: 500, body: { error: 'History is down.' } } });
    tab();
    expect(await screen.findByText('Every gate passed.')).toBeInTheDocument();
    expect(await screen.findByText('History is down.')).toBeInTheDocument();
  });

  it('treats an empty history answer as no events', async () => {
    mockApi({ [`GET ${Q}`]: quality(), [`GET ${Q}/history`]: () => new Response('', { status: 200 }) });
    tab();
    expect(await screen.findByText('No score events yet.')).toBeInTheDocument();
  });

  it('recalculates a never-scored lead, closes the skipped list and the failure', async () => {
    let fail = false;
    mockApi({
      [`GET ${Q}`]: quality(),
      [`GET ${Q}/history`]: { events: [] },
      [`POST ${Q}/recalculate`]: () => (fail ? { status: 500, body: { error: 'Scoring failed.' } } : { score: { ...score, score: 55 }, evidence: {}, diagnostics: [], skipped: ['maps skipped'], conflicts: [], before: null }),
      [`POST ${Q}/reverify`]: { jobId: null, total: 0 },
    });
    tab();
    fireEvent.click(await screen.findByRole('button', { name: 'Recalculate' }));
    expect(await screen.findByText('Score recalculated: — → 55.')).toBeInTheDocument();
    const skipped = screen.getByText('maps skipped').closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(skipped).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('maps skipped')).not.toBeInTheDocument());
    fail = true;
    await waitFor(() => expect(screen.getByRole('button', { name: 'Recalculate' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Recalculate' }));
    const failure = (await screen.findByText('Scoring failed.')).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(failure).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('Scoring failed.')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Reverify' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reverify' })).toBeEnabled());
    expect(screen.queryByText('Reverification started.')).not.toBeInTheDocument();
  });

  it('follows a deep verification job to the end, and a reverification that failed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const reads: Record<string, number> = {};
      const jobAnswer = (id: string, end: string, percent: number | null) => () => {
        reads[id] = (reads[id] ?? 0) + 1;
        return { id, kind: 'lead-quality-recalc', label: 'Verify lead', status: reads[id] === 1 ? 'running' : end, percent, total: 1, succeeded: 0, failed: 0, failures: [] };
      };
      const api = mockApi({
        [`GET ${Q}`]: quality(),
        [`GET ${Q}/history`]: { events: [] },
        [`POST ${Q}/reverify`]: ({ body }: ApiCall) => ({ jobId: (body as { deep: boolean }).deep ? 'j2' : 'j1', total: 1 }),
        'GET /api/o/acme/jobs/j2': jobAnswer('j2', 'completed', null),
        'GET /api/o/acme/jobs/j1': jobAnswer('j1', 'failed', 0.5),
      });
      const toasts: string[] = [];
      const listen = (e: Event) => toasts.push((e as CustomEvent<{ message: string }>).detail.message);
      window.addEventListener('dashapp:notify', listen);
      onTestFinished(() => window.removeEventListener('dashapp:notify', listen));
      tab();
      fireEvent.click(await screen.findByRole('button', { name: 'Deep verification' }));
      await waitFor(() => expect(toasts).toContain('Deep verification started.'));
      expect(await screen.findByText('Verify lead: running')).toBeInTheDocument();
      expect(api.to(`POST ${Q}/reverify`)[0]?.body).toEqual({ deep: true });
      await act(async () => { await vi.advanceTimersByTimeAsync(3_500); });
      await waitFor(() => expect(toasts).toContain('Verification finished.'));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Reverify' })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: 'Reverify' }));
      expect(await screen.findByText('Verify lead: running (50%)')).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(3_500); });
      await waitFor(() => expect(toasts).toContain('Verification failed.'));
      expect(toasts).toContain('Reverification started.');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Record evidence dialog, more cases', () => {
  it('starts from a manual decision and sends the notes', async () => {
    const api = mockApi({ [`POST ${Q}/evidence`]: { score, evidence: {}, diagnostics: [], skipped: [], conflicts: [], before: 40 } });
    const onSaved = vi.fn();
    renderPage(<EvidenceDialog org="acme" leadId="l1" onClose={vi.fn()} onSaved={onSaved} item={item({
      evidence: { status: 'failed', note: 'Closed on Sundays', source: 'https://maps.example/x', notes: 'Old', by: 'sam', at: '', auto: false },
    })} />, { session: owner, definition });
    const dialog = screen.getByRole('dialog', { name: 'Record evidence' });
    expect(within(dialog).getByText(/Checked by hand$/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Why it is not met' })).toHaveValue('Closed on Sundays');
    expect(within(dialog).getByText('What you checked and what was missing.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Notes' }), { target: { value: 'Rechecked' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save evidence' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.to(`POST ${Q}/evidence`)[0]?.body).toEqual({ decisions: [{ key: 'k', status: 'failed', evidence: 'Closed on Sundays', source: 'https://maps.example/x', notes: 'Rechecked' }] });
  });

  it('starts empty from a manual decision with no words, and ignores an automatic one', () => {
    renderPage(<EvidenceDialog org="acme" leadId="l1" onClose={vi.fn()} onSaved={vi.fn()} item={item({ evidence: { status: 'verified', note: '', source: '', by: 'sam', at: '', auto: false } })} />, { session: owner, definition });
    expect(screen.getByRole('textbox', { name: 'Evidence' })).toHaveValue('');
  });

  it('shows the single refusal the server gave', async () => {
    mockApi({ [`POST ${Q}/evidence`]: { status: 422, body: { error: 'An agent must give a source link.', problems: ['An agent must give a source link.'] } } });
    renderPage(<EvidenceDialog org="acme" leadId="l1" onClose={vi.fn()} onSaved={vi.fn()} item={item()} />, { session: owner, definition });
    fireEvent.change(screen.getByRole('textbox', { name: 'Evidence' }), { target: { value: 'Owner named' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save evidence' }));
    expect(await screen.findByText('An agent must give a source link.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Refusals' })).not.toBeInTheDocument();
  });
});

describe('Preview dialog, more cases', () => {
  it('shows an unscored lead, an unknown qualification and a draft model, and says when there is no draft', async () => {
    mockApi({ [`POST ${Q}/preview`]: preview() });
    renderPage(<PreviewDialog org="acme" leadId="l1" hasDraft={false} onClose={vi.fn()} />, { session: owner, definition });
    expect(await screen.findByText('Score — → 50 (—)')).toBeInTheDocument();
    expect(screen.getByText('Not scored')).toBeInTheDocument();
    expect(screen.getByText('strange')).toBeInTheDocument();
    expect(screen.getByText('Model v2 (draft)')).toBeInTheDocument();
    expect(screen.getByText(/There is no draft model to preview/)).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Item changes' })).getByText('0 → 0')).toBeInTheDocument();
  });

  it('drops answers that arrive after the dialog changed its question', async () => {
    const pending: Array<{ ok: (r: Response) => void; no: (e: unknown) => void }> = [];
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((ok, no) => { pending.push({ ok, no }); })));
    renderPage(<PreviewDialog org="acme" leadId="l1" hasDraft onClose={vi.fn()} />, { session: owner, definition });
    fireEvent.click(screen.getByRole('switch', { name: 'Use the draft model' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Use the draft model' }));
    await waitFor(() => expect(pending).toHaveLength(3));
    await act(async () => {
      pending[0]!.ok(new Response(JSON.stringify(preview({ after: 11 })), { status: 200 }));
      pending[1]!.no(new Error('stale failure'));
    });
    expect(screen.queryByText(/→ 11/)).not.toBeInTheDocument();
    expect(screen.queryByText('stale failure')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Working it out…');
    await act(async () => { pending[2]!.ok(new Response(JSON.stringify(preview({ after: 33 })), { status: 200 })); });
    expect(await screen.findByText('Score — → 33 (—)')).toBeInTheDocument();
  });
});
