import type { Job } from '@dashapp/platform-ui';
import { mockApi, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member } from '../fixtures.ts';
import { Research } from '../Research.tsx';
import type { CandidateDetail, CandidateRow, DiscoveryList } from './api.ts';
import { discoveryError, queryString } from './api.ts';
import { discoverySchema } from './Discoveries.tsx';
import { contactsCell } from './ReviewQueue.tsx';

vi.setConfig({ testTimeout: 30_000 });

const R = `${CRM}/research`;
const row = (over: Partial<CandidateRow> = {}): CandidateRow => ({
  id: 'c1', name: 'Green Studio', leadType: 'business', socialProfile: 'https://www.instagram.com/green/', website: '', category: 'Yoga studio',
  city: 'Pune', area: 'Baner', phones: ['9988776655'], emails: ['hi@green.in'], score: 72, classification: 'Hot', tone: 'good',
  qualification: 'qualified', duplicates: 0, missingEvidence: 1, origin: 'discovery', status: 'new', job: 'j1', lead: null,
  createdAt: '2026-12-01T10:00:00Z', createdBy: 'mcp@acme.com', ...over,
});
const detail = (over: Partial<CandidateDetail> = {}): CandidateDetail => ({
  candidate: row(),
  facts: { city: 'Pune', area: 'Baner', address: '', category: 'Yoga studio', phones: ['9988776655'], emails: ['hi@green.in'], website: '', socialProfile: 'https://www.instagram.com/green/', description: 'A studio.', company: '' },
  sources: [{ kind: 'maps', url: 'https://maps.example/green', title: 'Green Studio on maps', text: 'Yoga in Baner' }],
  duplicates: [], result: null, evidence: null, missing: [{ key: 'reviews', name: 'Reviews' }], skipped: [],
  outcome: 'Scored 72/100 (Hot). Qualified.', decision: { by: null, at: null, note: null, lead: null }, version: 1, ...over,
});
const job = (over: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'lead-discovery', label: 'Discover 5 business leads in Baner, Pune', url: '/research', status: 'running', total: 5, succeeded: 2, failed: 0,
  percent: 0.4, failures: [], stats: { found: 6, saved: 4, qualifying: 2, duplicates: 1, searchesRun: 2, searchesTotal: 3 },
  params: { request: { leadType: 'business', city: 'Pune', area: 'Baner', category: 'cafe', keywords: '', targetCount: 5, minScore: null, sources: ['maps'], aiEvidence: false }, sources: ['maps'], queries: ['cafe Baner Pune'], searches: [], planNote: '' },
  result: null, errorMessage: '', startedBy: 'sam@acme.com', retryOf: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
  finishedAt: null, dismissed: false, mine: true, canCancel: true, ...over,
});
const list = (over: Partial<DiscoveryList> = {}): DiscoveryList => ({ jobs: [], total: 0, configured: true, cities: ['Pune'], defaults: { business: ['maps', 'social'] }, ...over });
const page = (path = '/o/acme/research') => renderPage(<Research title="Lead research" />, { session: member, definition, path });

describe('Lead research helpers', () => {
  it('builds the table query string', () => {
    expect(queryString({ search: ' baner ', page: 2, pageSize: 25, sort: { field: 'score', dir: 'desc' }, filters: [{ field: 'status', op: 'eq', value: 'new' }] }))
      .toBe('?q=baner&page=2&pageSize=25&sort=score&dir=desc&filters=%5B%7B%22field%22%3A%22status%22%2C%22op%22%3A%22eq%22%2C%22value%22%3A%22new%22%7D%5D');
    expect(queryString({ search: '', page: 1, pageSize: 10, sort: null, filters: [] }, { from: 'business' })).toBe('?from=business&page=1&pageSize=10');
  });

  it('shows the first phone and email, then how many more', () => {
    expect(contactsCell({ phones: ['1', '2'], emails: ['a@b.c'] })).toBe('1 · a@b.c +1 more');
    expect(contactsCell({ phones: [], emails: [] })).toBe('—');
  });

  it('checks the discovery form', () => {
    const base = { city: 'Pune', area: '', category: '', keywords: '', targetCount: 20, minScore: null };
    expect(discoverySchema.safeParse(base).success).toBe(true);
    const bad = discoverySchema.safeParse({ ...base, city: '', targetCount: 101, minScore: 50.123 });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues.map((i) => i.message)).toEqual([
      'Pick the city to search', 'Keep the city between 2 and 80 characters', 'Enter a whole number from 1 to 100', 'Enter a score from 0 to 100, with at most 2 decimals',
    ]);
  });

  it('explains discovery errors', () => {
    expect(discoveryError(new Error('Lead discovery needs a web search provider. Ask an admin.'))).toBe('Lead discovery is not set up: an admin needs to connect a web search provider in Integrations.');
    expect(discoveryError(new Error('That discovery is still running.'))).toBe('That discovery is still running. Cancel it first or wait for it to finish.');
    expect(discoveryError(new Error(''))).toBe('Something went wrong. Try again.');
  });
});

describe('Review queue', () => {
  it('shows a failed load', async () => {
    mockApi({ [`GET ${R}/candidates`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    page();
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('lists candidates from the server, or says there are none', async () => {
    const api = mockApi({ [`GET ${R}/candidates`]: { rows: [], total: 0 } });
    page();
    expect(await screen.findByText('No candidates yet. Start a discovery to fill the queue.')).toBeInTheDocument();
    const q = api.to(`GET ${R}/candidates`)[0]!.query;
    expect(q.get('sort')).toBe('createdAt');
    expect(q.get('dir')).toBe('desc');
  });

  it('shows a row with score, qualification, place, contacts and status', async () => {
    mockApi({ [`GET ${R}/candidates`]: { rows: [row({ duplicates: 2 })], total: 1 } });
    page();
    const table = await screen.findByRole('table', { name: 'Lead candidates' });
    expect(await within(table).findByText('Green Studio')).toBeInTheDocument();
    expect(within(table).getByText('Baner, Pune')).toBeInTheDocument();
    expect(within(table).getByText('9988776655 · hi@green.in')).toBeInTheDocument();
    expect(within(table).getByText('2 in CRM')).toBeInTheDocument();
    expect(within(table).getByText('Hot')).toBeInTheDocument();
  });

  it('filters the queue to one discovery from the URL', async () => {
    const api = mockApi({ [`GET ${R}/candidates`]: { rows: [], total: 0 } });
    page('/o/acme/research?job=j1');
    expect(await screen.findByText('Showing the candidates one discovery found: j1')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${R}/candidates`).length).toBeGreaterThan(0));
    const filters = JSON.parse(api.to(`GET ${R}/candidates`).at(-1)!.query.get('filters') ?? '[]') as Array<{ field: string; value: string }>;
    expect(filters).toContainEqual(expect.objectContaining({ field: 'job', value: 'j1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Show all candidates' }));
    await waitFor(() => expect(screen.queryByText(/Showing the candidates one discovery found/)).not.toBeInTheDocument());
  });

  it('opens the drawer with the evidence and adds the candidate, showing the outcomes', async () => {
    const api = mockApi({
      [`GET ${R}/candidates`]: { rows: [row()], total: 1 },
      [`GET ${R}/candidates/c1`]: detail(),
      [`POST ${R}/approve`]: { added: 1, total: 1, outcomes: [{ id: 'c1', name: 'Green Studio', outcome: 'added', message: 'Added to the CRM.', lead: 'l9' }] },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Review Green Studio' }));
    expect(await screen.findByLabelText('Outcome')).toHaveTextContent('Scored 72/100 (Hot). Qualified.');
    expect(screen.getByText('Green Studio on maps')).toBeInTheDocument();
    expect(screen.getAllByText('Missing evidence').length).toBeGreaterThan(1);
    const footer = screen.getAllByRole('button', { name: 'Add to CRM' }).at(-1)!;
    await userEvent.click(footer);
    const dialog = await screen.findByRole('dialog', { name: 'Add 1 candidates to the CRM?' });
    await userEvent.type(within(dialog).getByLabelText('Reason (optional)'), 'Good fit');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 1 to CRM' }));
    const outcomes = await screen.findByLabelText('Approval outcomes');
    expect(within(outcomes).getByText('1 of 1 added to the CRM')).toBeInTheDocument();
    expect(within(outcomes).getByRole('link', { name: 'Open lead', hidden: true })).toHaveAttribute('href', expect.stringContaining('/leads/l9'));
    expect(api.to(`POST ${R}/approve`)[0]?.body).toEqual({ ids: ['c1'], allowUnqualified: false, note: 'Good fit' });
  });

  it('rejects from the drawer with a note', async () => {
    const api = mockApi({
      [`GET ${R}/candidates`]: { rows: [row()], total: 1 },
      [`GET ${R}/candidates/c1`]: detail(),
      [`POST ${R}/reject`]: { rejected: 1, total: 1, outcomes: [] },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Review Green Studio' }));
    await screen.findByLabelText('Outcome');
    await userEvent.click(screen.getAllByRole('button', { name: 'Reject' }).at(-1)!);
    const dialog = await screen.findByRole('dialog', { name: 'Reject 1 candidates?' });
    await userEvent.type(within(dialog).getByLabelText('Reason (optional)'), 'Closed down');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject 1' }));
    await waitFor(() => expect(api.to(`POST ${R}/reject`)).toHaveLength(1));
    expect(api.to(`POST ${R}/reject`)[0]?.body).toEqual({ ids: ['c1'], note: 'Closed down' });
  });

  it('disables the decision once a candidate was decided, and shows who decided', async () => {
    mockApi({
      [`GET ${R}/candidates`]: { rows: [row({ status: 'added', lead: 'l9' })], total: 1 },
      [`GET ${R}/candidates/c1`]: detail({ candidate: row({ status: 'added', lead: 'l9' }), decision: { by: 'sam@acme.com', at: '2026-12-02T10:00:00Z', note: 'Good fit', lead: 'l9' } }),
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Review Green Studio' }));
    expect(await screen.findByText(/Decided by sam@acme.com/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add to CRM' }).at(-1)).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Open the CRM lead' })).toHaveAttribute('href', expect.stringContaining('/leads/l9'));
  });

  it('warns about a duplicate before adding a candidate by hand, then adds anyway', async () => {
    const api = mockApi({
      [`GET ${R}/candidates`]: { rows: [], total: 0 },
      [`POST ${R}/check-duplicates`]: { keys: [], duplicates: [{ id: 'l1', name: 'Blue Cafe', matched: 'phone', value: '9876543210' }], queued: [], isDuplicate: true },
      [`POST ${R}/candidates`]: { saved: [{ id: 'c2', name: 'Blue Again', status: 'duplicate', duplicates: ['Already in the CRM: Blue Cafe (phone).'] }], duplicates: [], alreadyQueued: [], refused: [], counts: { saved: 1, duplicates: 1, alreadyQueued: 0, refused: 0 } },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Add candidate' }));
    const dialog = screen.getByRole('dialog', { name: 'Add candidate' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add candidate' }));
    expect(await within(dialog).findByText('Enter a name of at least 2 characters.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Blue Again');
    await userEvent.type(within(dialog).getByLabelText('Phones'), '9876543210');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add candidate' }));
    expect(await within(dialog).findByText('Already known: Blue Cafe (phone).')).toBeInTheDocument();
    expect(api.to(`POST ${R}/candidates`)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add anyway' }));
    await waitFor(() => expect(api.to(`POST ${R}/candidates`)).toHaveLength(1));
    const body = api.to(`POST ${R}/candidates`)[0]?.body as { candidates: Array<{ name: string; phones: string[] }> };
    expect(body.candidates[0]).toMatchObject({ name: 'Blue Again', phones: ['9876543210'] });
  });
});

describe('Discoveries', () => {
  const discoveries = (path = '/o/acme/research?selectedtab=discoveries') => page(path);

  it('says when there are none and when the search key is missing', async () => {
    mockApi({ [`GET ${R}/discoveries`]: list({ configured: false }), [`GET ${R}/candidates`]: { rows: [], total: 0 } });
    discoveries();
    expect(await screen.findByText('No discoveries yet. Start one to fill the review queue.')).toBeInTheDocument();
    expect(screen.getByText(/connect a web search provider in Integrations/)).toBeInTheDocument();
  });

  it('shows a running discovery with its counts and cancels it', async () => {
    const api = mockApi({
      [`GET ${R}/discoveries`]: list({ jobs: [job()], total: 1 }),
      [`POST ${R}/discoveries/j1/cancel`]: job({ status: 'cancelled', canCancel: false }),
    });
    discoveries();
    const card = await screen.findByLabelText('Discover 5 business leads in Baner, Pune');
    expect(within(card).getByText('2 of 5 qualifying leads found')).toBeInTheDocument();
    expect(within(card).getByText('Searches: 2 of 3')).toBeInTheDocument();
    expect(within(card).getByText('1 planned searches')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(api.to(`POST ${R}/discoveries/j1/cancel`)).toHaveLength(1));
  });

  it('runs a finished discovery again and shows its candidates in the queue', async () => {
    const api = mockApi({
      [`GET ${R}/discoveries`]: list({ jobs: [job({ status: 'completed', finishedAt: '2026-12-01T11:00:00Z', canCancel: false })], total: 1 }),
      [`POST ${R}/discoveries/j1/retry`]: job({ id: 'j2' }),
      [`GET ${R}/candidates`]: { rows: [], total: 0 },
    });
    discoveries();
    const card = await screen.findByLabelText('Discover 5 business leads in Baner, Pune');
    await userEvent.click(within(card).getByRole('button', { name: 'Run again' }));
    await waitFor(() => expect(api.to(`POST ${R}/discoveries/j1/retry`)).toHaveLength(1));
    await userEvent.click(within(card).getByRole('button', { name: 'Show candidates' }));
    expect(await screen.findByText('Showing the candidates one discovery found: Discover 5 business leads in Baner, Pune')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Review queue' })).toHaveAttribute('aria-selected', 'true');
  });

  it('checks the form and starts a discovery', async () => {
    const api = mockApi({
      [`GET ${R}/discoveries`]: list(),
      [`POST ${R}/discoveries`]: ({ body }: ApiCall) => ({ job: job(), plan: { request: body, target: 5, sources: ['maps'], queries: [], searches: [], planNote: '', aiEvidence: false } }),
    });
    discoveries();
    await userEvent.click(await screen.findByRole('button', { name: 'Discover leads' }));
    const dialog = screen.getByRole('dialog', { name: 'Discover leads' });
    expect(within(dialog).getByText("None ticked: this lead type's default (Maps search and Social profiles).")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start discovery' }));
    expect(await within(dialog).findByText('Pick the city to search')).toBeInTheDocument();
    expect(api.to(`POST ${R}/discoveries`)).toHaveLength(0);
    await userEvent.type(within(dialog).getByRole('combobox', { name: 'City' }), 'Pune');
    await userEvent.clear(within(dialog).getByLabelText(/How many leads/));
    await userEvent.type(within(dialog).getByLabelText(/How many leads/), '5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start discovery' }));
    await waitFor(() => expect(api.to(`POST ${R}/discoveries`)).toHaveLength(1));
    expect(api.to(`POST ${R}/discoveries`)[0]?.body).toMatchObject({ leadType: 'business', city: 'Pune', targetCount: 5, minScore: null, sources: [] });
  });
});
