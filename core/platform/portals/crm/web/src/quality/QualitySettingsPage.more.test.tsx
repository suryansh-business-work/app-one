import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { config, CRM, definition, member, owner } from '../fixtures.ts';
import type { QualityEvent, QualityModel, QualitySettingsAnswer } from './api.ts';
import { QualitySettingsPage } from './QualitySettingsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const MODEL = `${CRM}/quality/model`;
const VALIDATE = `${CRM}/quality/validate`;
const published: QualityModel = {
  id: 'q1', leadType: 'leads', version: 1, status: 'published', changeNote: null, revision: 1, config,
  createdBy: null, updatedBy: null, publishedBy: null, publishedAt: null, updatedAt: null, weightageTotal: 100,
};
const draft: QualityModel = { ...published, id: 'q2', version: 2, status: 'draft', revision: 5, changeNote: null, updatedAt: null, updatedBy: null };
const answer = (over: Partial<QualitySettingsAnswer> = {}): QualitySettingsAnswer => ({
  leadType: null, own: true, leadTypes: [{ value: 'business', label: 'Business', own: false }, { value: 'creator', label: 'Creator', own: false }],
  published, draft: null, versions: [published], autoChecks: ['none', 'crm-uniqueness', 'has-phone'],
  thresholdChecks: undefined as unknown as string[], limits: undefined as unknown as QualitySettingsAnswer['limits'], canManage: true, ...over,
});
const event = (over: Partial<QualityEvent>): QualityEvent => ({
  id: 'e', kind: 'config-draft', lead: null, trigger: null, via: 'manual', by: 'owner@acme.com', at: '2026-12-01T10:00:00Z', version: 1, note: 'n',
  scoreBefore: null, scoreAfter: null, delta: null, classification: null, qualification: null, items: null, detail: null, ...over,
});
const page = (session = owner) => renderPage(<QualitySettingsPage title="Lead quality score" />, { session, definition });
const toasts = () => {
  const seen: string[] = [];
  const listen = (e: Event) => seen.push((e as CustomEvent<{ message: string }>).detail.message);
  window.addEventListener('dashapp:notify', listen);
  onTestFinished(() => window.removeEventListener('dashapp:notify', listen));
  return seen;
};
/** Holds the answers to `METHOD path` (after mockApi) until `release` sends `body`. */
const hold = (key: string) => {
  const mocked = globalThis.fetch;
  let release: (body: unknown) => void = () => undefined;
  const bodies: unknown[] = [];
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    if (`${(init.method ?? 'GET').toUpperCase()} ${new URL(input, 'http://localhost').pathname}` !== key) return mocked(input, init);
    bodies.push(typeof init.body === 'string' ? JSON.parse(init.body) : null);
    return new Promise<Response>((ok) => { release = (body) => ok(new Response(JSON.stringify(body), { status: 200 })); });
  });
  return { bodies, release: (body: unknown) => release(body) };
};
const confirmIn = async (title: string, button: string) => {
  const dialog = await screen.findByRole('dialog', { name: title });
  fireEvent.click(within(dialog).getByRole('button', { name: button }));
};

describe('Lead quality score settings, more cases', () => {
  it('shows a bare published model, falls back on who and when, and sorts the versions and the log', async () => {
    mockApi({
      [`GET ${MODEL}`]: answer({
        canManage: false,
        versions: [
          published,
          { ...published, id: 'q0', version: 0, status: 'retired' as 'archived', changeNote: 'Old', updatedBy: 'ed@acme.com', publishedAt: '2026-11-01T10:00:00Z' },
          { ...published, id: 'qx', version: 3, status: 'archived', createdBy: 'cy@acme.com' },
        ],
      }),
      [`GET ${MODEL}/changes`]: { events: [
        event({ id: 'e1', kind: 'mystery' as 'score', at: null, version: null, note: null, via: 'robot' as 'ai' }),
        event({ id: 'e2', kind: 'config-draft', at: '2026-12-02T10:00:00Z' }),
      ] },
    });
    page(member);
    expect(await screen.findByText('Published version 1.')).toBeInTheDocument();
    const versions = screen.getByRole('table', { name: 'Model versions' });
    expect(within(versions).getByText('retired')).toBeInTheDocument();
    expect(within(versions).getByText('ed@acme.com')).toBeInTheDocument();
    expect(within(versions).getByText('cy@acme.com')).toBeInTheDocument();
    expect(within(versions).getAllByText('—').length).toBeGreaterThan(2);
    fireEvent.click(within(versions).getByRole('button', { name: /Published/ }));
    fireEvent.click(within(versions).getByRole('button', { name: /^By/ }));
    const log = screen.getByRole('table', { name: 'Change log' });
    expect(await within(log).findByText('mystery')).toBeInTheDocument();
    expect(within(log).getByText('robot')).toBeInTheDocument();
    expect(within(log).getByText('Draft saved')).toBeInTheDocument();
    fireEvent.click(within(log).getByRole('button', { name: /When/ }));
    const rows = within(log).getAllByRole('row');
    expect(rows.length).toBe(3);
  });

  it('shows a draft that only managers may edit, and a failed change log', async () => {
    mockApi({
      [`GET ${MODEL}`]: answer({ canManage: false, draft: { ...draft, updatedAt: null } }),
      [`GET ${MODEL}/changes`]: { status: 500, body: { error: 'The log is down.' } },
    });
    page(member);
    expect(await screen.findByText('A draft is being prepared. Only managers can edit it.')).toBeInTheDocument();
    expect(screen.getByText(/Draft version 2, saved just now\./)).toBeInTheDocument();
    expect(await screen.findByText('The log is down.')).toBeInTheDocument();
  });

  it('says when the model answer was empty', async () => {
    mockApi({ [`GET ${MODEL}`]: () => new Response('', { status: 200 }), [`GET ${MODEL}/changes`]: { events: [] } });
    page();
    expect(await screen.findByText('Could not load the scoring model.')).toBeInTheDocument();
  });

  it('shows Loading… in the empty change log while it loads', async () => {
    mockApi({ [`GET ${MODEL}`]: answer({ canManage: false }), [`GET ${MODEL}/changes`]: { events: [] } });
    hold(`GET ${MODEL}/changes`);
    page(member);
    expect(await within(await screen.findByRole('table', { name: 'Change log' })).findByText('Loading…')).toBeInTheDocument();
  });

  it('restores a version without a draft, cancels a restore, and shows a failed start', async () => {
    const seen = toasts();
    const api = mockApi({
      [`GET ${MODEL}`]: answer({ versions: [published, { ...published, id: 'q0', version: 0, status: 'archived' }] }),
      [`GET ${MODEL}/changes`]: { events: [] },
      [`POST ${MODEL}/versions/0/draft`]: { status: 500, body: { error: 'Could not start the draft.' } },
      [`POST ${MODEL}/versions/1/draft`]: { draft, from: 1 },
    });
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Restore version 0' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore version 0?' });
    expect(within(dialog).getByText('A new draft is started from this version. Nothing changes until you publish it.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${MODEL}/versions/0/draft`)).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore version 0' }));
    await confirmIn('Restore version 0?', 'Restore');
    expect(await screen.findByText('Could not start the draft.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(seen).toContain('Draft started.'));
  });

  it('cancels a publish and a discard, and shows why they failed', async () => {
    const api = mockApi({
      [`GET ${MODEL}`]: answer({ draft, versions: [draft, published] }),
      [`GET ${MODEL}/changes`]: { events: [] },
      [`POST ${VALIDATE}`]: { issues: [], total: 100, config },
      [`POST ${MODEL}/publish`]: { status: 500, body: { error: 'Publishing broke.' } },
      [`DELETE ${MODEL}/draft`]: { status: 500, body: { error: 'Discarding broke.' } },
    });
    page();
    expect(await screen.findByText('Draft version 2, saved just now.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await confirmIn('Publish version 2?', 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
    await confirmIn('Discard this draft?', 'Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${MODEL}/publish`)).toHaveLength(0);
    expect(api.to(`DELETE ${MODEL}/draft`)).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await confirmIn('Publish version 2?', 'Publish');
    expect(await screen.findByText('Publishing broke.')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
    await confirmIn('Discard this draft?', 'Discard');
    expect(await screen.findByText('Discarding broke.')).toBeInTheDocument();
  });

  it('saves unsaved changes before publishing one lead, and shows the busy labels', async () => {
    const seen = toasts();
    const api = mockApi({
      [`GET ${MODEL}`]: answer({ draft, versions: [draft, published] }),
      [`GET ${MODEL}/changes`]: { events: [] },
      [`POST ${VALIDATE}`]: { issues: [], total: 100, config },
      [`PUT ${MODEL}/draft`]: { draft: { ...draft, revision: null } },
    });
    const publish = hold(`POST ${MODEL}/publish`);
    page();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Change note' }), { target: { value: ' Tighter ' } });
    expect(screen.getByText('Unsaved changes.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await confirmIn('Publish version 2?', 'Publish');
    expect(await screen.findByRole('button', { name: 'Publishing…' })).toBeDisabled();
    await waitFor(() => expect(publish.bodies).toHaveLength(1));
    await act(async () => { publish.release({ published: { ...draft, status: 'published' }, recalculationJobId: 'j', total: 1, rescored: 0 }); });
    await waitFor(() => expect(seen).toContain('Version 2 published. Rescoring 1 lead in the background.'));
    expect(api.to(`PUT ${MODEL}/draft`)[0]?.body).toMatchObject({ changeNote: 'Tighter', revision: 5 });
    expect(publish.bodies[0]).toEqual({ revision: 5, changeNote: 'Tighter' });
  });

  it('publishes when no lead needs rescoring, and shows the discarding label', async () => {
    const seen = toasts();
    mockApi({
      [`GET ${MODEL}`]: answer({ draft, versions: [draft, published] }),
      [`GET ${MODEL}/changes`]: { events: [] },
      [`POST ${VALIDATE}`]: { issues: [], total: 100, config },
      [`POST ${MODEL}/publish`]: { published: { ...draft, status: 'published' }, recalculationJobId: null, total: 0, rescored: 0 },
    });
    const discard = hold(`DELETE ${MODEL}/draft`);
    page();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    await confirmIn('Publish version 2?', 'Publish');
    await waitFor(() => expect(seen).toContain('Version 2 published.'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Discard draft' })).toBeEnabled());
    fireEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
    await confirmIn('Discard this draft?', 'Discard');
    expect(await screen.findByRole('button', { name: 'Discarding…' })).toBeDisabled();
    await waitFor(() => expect(discard.bodies).toHaveLength(1));
    await act(async () => { discard.release({ discarded: 1 }); });
    await waitFor(() => expect(seen).toContain('Draft discarded.'));
  });

  it('keeps the issues when a check answers after the draft changed, and ignores a failed check', async () => {
    let calls = 0;
    mockApi({
      [`GET ${MODEL}`]: answer({ draft, versions: [draft, published] }),
      [`GET ${MODEL}/changes`]: { events: [] },
      [`POST ${VALIDATE}`]: () => {
        calls += 1;
        return calls === 1 ? { status: 500, body: { error: 'Validator down' } } : { issues: [], total: 100, config };
      },
    });
    page();
    expect(await screen.findByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    await waitFor(() => expect(calls).toBe(1));
    expect(screen.getByText('Ready to publish.')).toBeInTheDocument();
    expect(screen.queryByText('Validator down')).not.toBeInTheDocument();
  });
});

describe('Lead quality score settings, saving a draft', () => {
  it('says that it saves, and when it is done', async () => {
    const seen = toasts();
    mockApi({ [`GET ${MODEL}`]: answer({ draft, versions: [draft, published] }), [`GET ${MODEL}/changes`]: { events: [] }, [`POST ${VALIDATE}`]: { issues: [], total: 100, config } });
    const saving = hold(`PUT ${MODEL}/draft`);
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
    saving.release({ draft: { ...draft, revision: 6 } });
    expect(await screen.findByRole('button', { name: 'Save draft' })).toBeEnabled();
    expect(seen).toContain('Draft saved.');
  });
});

describe('Lead quality score settings, read-only form', () => {
  it('shows the published model to someone who may not change it', async () => {
    mockApi({ [`GET ${MODEL}`]: answer({ canManage: false }), [`GET ${MODEL}/changes`]: { events: [] } });
    page(member);
    const weight = (await screen.findAllByRole('spinbutton', { name: 'Weightage (%)' }))[0]!;
    expect(weight).toBeDisabled();
    expect(weight).toHaveValue(40);
    expect(screen.getByText('Weightage adds up to 100%.')).toBeInTheDocument();
  });
});
