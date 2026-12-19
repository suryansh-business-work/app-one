import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailVerifier } from '../EmailVerifier.tsx';
import { CRM, definition, member, pick } from '../fixtures.ts';
import { MoveLeads } from '../MoveLeads.tsx';
import { emailsFromCsv, fileText, fileToBase64, type CheckResult, type CheckRow, type MoveRow } from './api.ts';

vi.setConfig({ testTimeout: 30_000 });

const T = `${CRM}/tools`;
const offline = () => { throw 'offline'; };
const result = (over: Partial<CheckResult> = {}): CheckResult => ({
  email: 'gone@acme.com', status: 'invalid', validFormat: true, hasMailServer: true, canConnectSmtp: true, deliverable: false, catchAll: false,
  fullInbox: false, disabled: false, disposable: false, roleAccount: false, suggestion: null, method: 'reacher', ...over,
});
const check = (over: Partial<CheckRow> = {}): CheckRow => ({
  id: 'e1', email: 'sales@acme.com', suggestion: null, status: 'risky', origin: 'single', job: '', checkedBy: 'sam@acme.com',
  checkedAt: '2026-12-01T10:00:00Z', lead: null, ...over,
});
const base = {
  [`GET ${T}/email/checks`]: { rows: [check()], total: 1 },
  [`GET ${T}/email/running`]: { jobs: [], total: 0 },
  [`POST ${T}/email/statuses`]: { statuses: { 'sales@acme.com': 'risky' } },
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('dashapp.tour.crm-move-leads', 'done');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Reading files', () => {
  it('rejects when the browser cannot read the file', async () => {
    class BrokenReader {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() { this.onerror?.(); }
      readAsText() { this.onerror?.(); }
    }
    vi.stubGlobal('FileReader', BrokenReader);
    const blob = new Blob(['email']);
    await expect(fileToBase64(blob)).rejects.toThrow('Could not read the file.');
    await expect(fileText(blob)).rejects.toThrow('Could not read the file.');
  });
});

describe('Reading the email column of a CSV', () => {
  it('finds no column in an empty file, skips short rows and refuses an empty column', () => {
    expect(emailsFromCsv('').error).toBe('No email column found. Name a column "email".');
    expect(emailsFromCsv('name,email\nAsha\nBob,bob@x.com')).toEqual({ emails: ['bob@x.com'], error: null });
    expect(emailsFromCsv('email\n \n')).toEqual({ emails: [], error: 'The email column is empty.' });
  });
});

describe('Email verifier page, more', () => {
  it('finishes an upload after the page was closed', async () => {
    const api = mockApi({ ...base, [`POST ${T}/email/bulk`]: { job: { id: 'j1' }, count: 1 } });
    const answer = globalThis.fetch;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { open = resolve; });
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (input.endsWith('/email/bulk')) await gate;
      return answer(input, init);
    });
    const { unmount } = renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('Email file'), { target: { files: [new File(['xlsx'], 'people.xlsx')] } });
    expect(await screen.findByText('Uploading…')).toBeInTheDocument();
    unmount();
    await act(async () => { open(); });
    await waitFor(() => expect(api.to(`POST ${T}/email/bulk`)).toHaveLength(1));
  });

  it('checks on Enter and shows an invalid and an unknown result', async () => {
    const api = mockApi({ ...base, [`POST ${T}/email/verify`]: { check: check(), result: result() } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email address'), 'gone@acme.com{Enter}');
    let card = await screen.findByLabelText('Check result');
    expect(within(card).getByText('Invalid')).toBeInTheDocument();
    expect(within(card).getByText(/Mail to this address will bounce/)).toBeInTheDocument();
    expect(api.to(`POST ${T}/email/verify`)).toHaveLength(1);

    api.set(`POST ${T}/email/verify`, { check: check(), result: result({ status: 'unknown', method: 'syntax' }) });
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(within(screen.getByLabelText('Check result')).getByText('Unknown')).toBeInTheDocument());
    card = screen.getByLabelText('Check result');
    expect(within(card).getByText(/The format is wrong, so nothing else was checked/)).toBeInTheDocument();
  });

  it('shows the server\'s message for the address field, and a bare failure', async () => {
    const api = mockApi({ ...base, [`POST ${T}/email/verify`]: { status: 422, body: { error: 'Invalid input', fields: { email: 'That domain cannot be checked' } } } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email address'), 'maria@shop.in');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('That domain cannot be checked')).toBeInTheDocument();
    api.set(`POST ${T}/email/verify`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  });

  it('checks a history address that was never checked from its badge', async () => {
    const api = mockApi({
      ...base,
      [`GET ${T}/email/checks`]: { rows: [check({ email: 'new@acme.com', status: 'unknown' })], total: 1 },
      [`POST ${T}/email/statuses`]: { statuses: { 'new@acme.com': 'not-checked' } },
      [`POST ${T}/email/verify`]: { check: check(), result: result({ email: 'new@acme.com', status: 'valid' }) },
    });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Check new@acme.com' }));
    await waitFor(() => expect(api.to(`POST ${T}/email/verify`)).toHaveLength(1));
    expect(api.to(`POST ${T}/email/verify`)[0]!.body).toEqual({ email: 'new@acme.com' });
    expect(await screen.findByLabelText('Email Verified')).toBeInTheDocument();
  });

  it('exports the history with the status of each check', async () => {
    let blob: Blob | null = null;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x'; }, revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    mockApi(base);
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await within(await screen.findByRole('table', { name: 'Email checks' })).findByText('sales@acme.com');
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await userEvent.click(screen.getByRole('menuitem', { name: /^CSV: this page/ }));
    await waitFor(() => expect(blob).not.toBeNull());
    const line = (await blob!.text()).split('\n').find((l) => l.includes('sales@acme.com'))!;
    expect(line).toContain('Risky');
  });

  it('follows running bulk checks and refreshes the history once they end', async () => {
    const api = mockApi(base);
    let running = 2;
    api.set(`GET ${T}/email/running`, () => ({ jobs: [], total: running }));
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    expect(await screen.findByText('2 bulk checks are running. The history updates when they finish.')).toBeInTheDocument();
    const before = api.to(`GET ${T}/email/checks`).length;
    running = 0;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(screen.queryByText(/bulk checks? (is|are) running/)).not.toBeInTheDocument());
    await waitFor(() => expect(api.to(`GET ${T}/email/checks`).length).toBeGreaterThan(before));
  });

  it('does nothing without a file, and a bare upload failure reads "The upload failed"', async () => {
    const api = mockApi({ ...base, [`POST ${T}/email/bulk`]: offline });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    const input = await screen.findByLabelText('Email file');
    fireEvent.change(input, { target: { files: [] } });
    expect(api.to(`POST ${T}/email/bulk`)).toHaveLength(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { files: [new File(['xlsx'], 'people.xlsx')] } });
    expect(await screen.findByText('The upload failed')).toBeInTheDocument();
    expect(await screen.findByText('The bulk check did not start.')).toBeInTheDocument();
  });
});

describe('Move leads page, more', () => {
  const row = (i: number, over: Partial<MoveRow> = {}): MoveRow => ({
    id: `l${i}`, leadType: 'business', name: `Lead ${i}`, city: 'Pune', area: '', place: 'Pune', stage: 'New', stageKey: 'new', owner: '', score: 10,
    createdAt: '2026-12-01T10:00:00Z', ...over,
  });

  it('shows the intro and skips the tour when the browser blocks storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    mockApi({ [`GET ${T}/move/leads`]: { rows: [], total: 0 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    expect(await screen.findByLabelText('How moving leads works')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows no table when the portal has no lead types', async () => {
    const bare: PortalDefinition = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') };
    const api = mockApi({ [`GET ${T}/move/leads`]: { rows: [], total: 0 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition: bare });
    expect(await screen.findByRole('button', { name: 'Move 0 leads' })).toBeDisabled();
    expect(screen.queryByRole('table', { name: 'Leads to move' })).not.toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('shows dashes and ids for leads without a place, stage or name, keeps To when From changes elsewhere, and cancels', async () => {
    const api = mockApi({ [`GET ${T}/move/leads`]: { rows: [row(1, { name: '', place: '', stage: '' })], total: 1 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Leads to move' });
    const r = (await within(table).findByRole('checkbox', { name: 'Select l1' })).closest('tr')!;
    expect(within(r).getAllByText('—')).toHaveLength(3);
    await pick('To', 'Partner');
    await pick('From', 'Individual');
    expect(screen.getByRole('combobox', { name: 'To' })).toHaveTextContent('Partner');
    await waitFor(() => expect(api.to(`GET ${T}/move/leads`).at(-1)!.query.get('from')).toBe('individual'));
    await userEvent.click(await within(screen.getByRole('table', { name: 'Leads to move' })).findByRole('checkbox', { name: 'Select l1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move 1 lead' }));
    const dialog = screen.getByRole('dialog', { name: 'Move 1 lead from Individual to Partner?' });
    expect(within(dialog).getByText('Moving: .')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('names the first five leads and how many more, reports a clean move and closes the report', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => row(i + 1));
    mockApi({
      [`GET ${T}/move/leads`]: { rows, total: 7 },
      [`POST ${T}/move/run`]: { from: 'business', to: 'partner', moved: 1, skipped: 1, failed: 0, rows: [
        { id: 'l1', name: '', outcome: 'moved', reason: '', carried: [], openUrl: '/leads/l1' },
        { id: 'l2', name: 'Lead 2', outcome: 'skipped', reason: 'Already a partner lead.', carried: [], openUrl: null },
      ] },
    });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Leads to move' });
    await within(table).findByText('Lead 1');
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select all rows on this page' }));
    await pick('To', 'Partner');
    await userEvent.click(screen.getByRole('button', { name: 'Move 7 leads' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Moving: Lead 1, Lead 2, Lead 3, Lead 4, Lead 5 and 2 more.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    const outcome = await screen.findByLabelText('How the move went');
    expect(within(outcome).getByText('1 moved, 1 skipped, 0 failed.')).toBeInTheDocument();
    expect(within(outcome).getByText('l1')).toBeInTheDocument();
    expect(within(outcome).getByText('Already a partner lead.')).toBeInTheDocument();
    await userEvent.click(within(outcome).getByRole('button', { name: 'Close' }));
    expect(screen.queryByLabelText('How the move went')).not.toBeInTheDocument();
  });

  it('refuses more than 100 leads at a time', async () => {
    localStorage.setItem('dashapp.table.crm-move-leads-business', JSON.stringify({ pageSize: 100 }));
    const all = Array.from({ length: 101 }, (_, i) => row(i + 1));
    mockApi({ [`GET ${T}/move/leads`]: (c: { query: URLSearchParams }) => (c.query.get('page') === '2' ? { rows: all.slice(100), total: 101 } : { rows: all.slice(0, 100), total: 101 }) });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Leads to move' });
    await within(table).findByText('Lead 100');
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select all rows on this page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
    fireEvent.click(await within(table).findByRole('checkbox', { name: 'Select Lead 101' }));
    expect(await screen.findByText('At most 100 at a time')).toBeInTheDocument();
    await pick('To', 'Partner');
    expect(screen.getByRole('button', { name: 'Move 101 leads' })).toBeDisabled();
  });
});
