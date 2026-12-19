import { checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailVerifier } from '../EmailVerifier.tsx';
import { CRM, definition, member, pick } from '../fixtures.ts';
import { MoveLeads } from '../MoveLeads.tsx';
import { asBadge, emailsFromCsv, MAX_BULK, type CheckResult, type CheckRow, type MoveRow } from './api.ts';
import { moveSchema } from '../schemas.ts';
import { pickLine } from './MoveLeadsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const T = `${CRM}/tools`;
const file = (text: string, name: string) => new File([text], name, { type: name.endsWith('.csv') ? 'text/csv' : 'application/octet-stream' });
const result = (over: Partial<CheckResult> = {}): CheckResult => ({
  email: 'sales@acme.com', status: 'risky', validFormat: true, hasMailServer: true, canConnectSmtp: true, deliverable: true, catchAll: true,
  fullInbox: false, disabled: false, disposable: false, roleAccount: true, suggestion: null, method: 'reacher', ...over,
});
const check = (over: Partial<CheckRow> = {}): CheckRow => ({
  id: 'e1', email: 'sales@acme.com', suggestion: null, status: 'risky', origin: 'single', job: '', checkedBy: 'sam@acme.com',
  checkedAt: '2026-12-01T10:00:00Z', lead: null, ...over,
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('dashapp.tour.crm-move-leads', 'done');
});

describe('Email verifier helpers', () => {
  it('maps the verifier status to the badge and reads a CSV', () => {
    expect(asBadge('valid')).toBe('verified');
    expect(asBadge('risky')).toBe('risky');
    expect(emailsFromCsv('Name,E-mail\nA,A@x.com\nB,a@x.com')).toEqual({ emails: ['a@x.com'], error: null });
    const many = Array.from({ length: MAX_BULK + 1 }, (_, i) => `p${i}@acme.com`).join('\n');
    expect(emailsFromCsv(`email\n${many}`).error).toBe(`Check at most ${MAX_BULK} emails at a time.`);
  });
});

describe('Email verifier page', () => {
  const base = {
    [`GET ${T}/email/checks`]: { rows: [check(), check({ id: 'e2', email: 'bob@shop.in', status: 'verified', origin: 'bulk', suggestion: 'bob@shop.com' })], total: 2 },
    [`GET ${T}/email/running`]: { jobs: [], total: 0 },
    [`POST ${T}/email/statuses`]: { statuses: { 'sales@acme.com': 'risky', 'bob@shop.in': 'verified' } },
  };

  it('shows the history with source, who checked, badges and suggestions', async () => {
    const api = mockApi(base);
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Email checks' });
    expect(await within(table).findByText('bob@shop.in')).toBeInTheDocument();
    expect(within(table).getByText('Did you mean bob@shop.com?')).toBeInTheDocument();
    expect(within(table).getByText('Bulk CSV')).toBeInTheDocument();
    expect(within(table).getByText('Single')).toBeInTheDocument();
    expect(await within(table).findByLabelText('Email Verified')).toBeInTheDocument();
    const q = api.to(`GET ${T}/email/checks`)[0]!.query;
    expect([q.get('sort'), q.get('dir')]).toEqual(['checkedAt', 'desc']);
  });

  it('checks the address before asking the server', async () => {
    const api = mockApi(base);
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Check' }));
    expect(screen.getByText('Enter an email address')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email address'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(api.to(`POST ${T}/email/verify`)).toHaveLength(0);
  });

  it('shows every flag of a check and offers the suggestion', async () => {
    const api = mockApi({ ...base, [`POST ${T}/email/verify`]: { check: check(), result: result({ suggestion: 'sales@acme.co' }) } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email address'), ' Sales@Acme.com ');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    const card = await screen.findByLabelText('Check result');
    expect(within(card).getByText('Risky')).toBeInTheDocument();
    for (const flag of ['Valid format: yes', 'Domain accepts mail: yes', 'Mailbox exists: yes', 'Catch-all domain: yes', 'Disposable address: no', 'Role address (info@, sales@…): yes']) {
      expect(within(card).getByText(flag)).toBeInTheDocument();
    }
    expect(within(card).getByText(/Checked with the mail server/)).toBeInTheDocument();
    expect(api.to(`POST ${T}/email/verify`)[0]?.body).toEqual({ email: 'Sales@Acme.com' });
    await userEvent.click(within(card).getByRole('button', { name: 'Did you mean sales@acme.co?' }));
    await waitFor(() => expect(api.to(`POST ${T}/email/verify`)).toHaveLength(2));
    expect(api.to(`POST ${T}/email/verify`)[1]?.body).toEqual({ email: 'sales@acme.co' });
  });

  it('says what was not checked without the SMTP verifier', async () => {
    mockApi({ ...base, [`POST ${T}/email/verify`]: { check: check(), result: result({ status: 'valid', method: 'dns', deliverable: null, catchAll: null, canConnectSmtp: null, roleAccount: false }) } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email address'), 'maria@shop.in');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    const card = await screen.findByLabelText('Check result');
    expect(within(card).getByText('Verified')).toBeInTheDocument();
    expect(within(card).getByText('Mailbox exists: not checked')).toBeInTheDocument();
    expect(within(card).getByText(/the mailbox itself was not asked/)).toBeInTheDocument();
  });

  it('shows the server error of a check', async () => {
    mockApi({ ...base, [`POST ${T}/email/verify`]: { status: 502, body: { error: 'The email verifier is not answering. Try again in a minute.' } } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email address'), 'maria@shop.in');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('The email verifier is not answering. Try again in a minute.')).toBeInTheDocument();
  });

  it('starts a bulk check from a CSV and says it is running', async () => {
    const api = mockApi({
      ...base,
      [`POST ${T}/email/bulk`]: { job: { id: 'j1' }, count: 2 },
    });
    let running = 0;
    api.set(`GET ${T}/email/running`, () => ({ jobs: [], total: running }));
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await screen.findByRole('table', { name: 'Email checks' });
    running = 1;
    fireEvent.change(screen.getByLabelText('Email file'), { target: { files: [file('email\na@x.com\nb@x.com', 'people.csv')] } });
    expect(await screen.findByText('Checking 2 emails. Follow the progress in the header.')).toBeInTheDocument();
    expect(await screen.findByText(/1 bulk check is running/)).toBeInTheDocument();
    const body = api.to(`POST ${T}/email/bulk`)[0]?.body as { fileName: string; data: string; url: string };
    expect(body.fileName).toBe('people.csv');
    expect(atob(body.data)).toBe('email\na@x.com\nb@x.com');
    expect(body.url).toBe('/email-verifier');
  });

  it('refuses a CSV without an email column, and other file types, before uploading', async () => {
    const api = mockApi(base);
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    const input = await screen.findByLabelText('Email file');
    fireEvent.change(input, { target: { files: [file('name\nAsha', 'people.csv')] } });
    expect(await screen.findByText('No email column found. Name a column "email".')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [file('x', 'notes.txt')] } });
    expect(await screen.findByText('Upload a CSV or Excel file.')).toBeInTheDocument();
    expect(api.to(`POST ${T}/email/bulk`)).toHaveLength(0);
  });

  it('shows the server error of a file', async () => {
    mockApi({ ...base, [`POST ${T}/email/bulk`]: { status: 422, body: { error: 'This file has 6000 emails — split it into files of up to 5000' } } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('Email file'), { target: { files: [file('xlsx-bytes', 'people.xlsx')] } });
    expect(await screen.findByText('This file has 6000 emails — split it into files of up to 5000')).toBeInTheDocument();
  });
});

describe('Move leads helpers', () => {
  it('checks the form and the pick count', () => {
    const moveProblems = (from: string, to: string, reason: string) => checkForm(moveSchema, { from, to, reason }).errors;
    expect(moveProblems('business', '', '')).toEqual({ to: 'Pick a lead type to move to' });
    expect(moveProblems('business', 'business', '')).toEqual({ to: 'Pick a different type' });
    expect(moveProblems('business', 'partner', 'x'.repeat(301))).toEqual({ reason: 'Keep the reason under 300 characters' });
    expect(pickLine(0)).toEqual({ text: 'Tick the leads to move', tooMany: false });
    expect(pickLine(3)).toEqual({ text: '3 selected', tooMany: false });
    expect(pickLine(101)).toEqual({ text: 'At most 100 at a time', tooMany: true });
  });
});

describe('Move leads page', () => {
  const rows: MoveRow[] = [
    { id: 'l1', leadType: 'business', name: 'Blue Cafe', city: 'Pune', area: 'Baner', place: 'Baner, Pune', stage: 'New', stageKey: 'new', owner: '', score: 71.6, createdAt: '2026-12-01T10:00:00Z' },
    { id: 'l2', leadType: 'business', name: 'Red Hall', city: 'Pune', area: '', place: 'Pune', stage: 'Contacted', stageKey: 'contacted', owner: 'sam@acme.com', score: null, createdAt: '2026-11-01T10:00:00Z' },
  ];

  it('lists the leads of the From type with their columns', async () => {
    const api = mockApi({ [`GET ${T}/move/leads`]: { rows, total: 2 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Leads to move' });
    expect(await within(table).findByText('Blue Cafe')).toBeInTheDocument();
    expect(within(table).getByText('Baner, Pune')).toBeInTheDocument();
    expect(within(table).getByText('Unassigned')).toBeInTheDocument();
    expect(within(table).getByText('72')).toBeInTheDocument();
    expect(within(table).getByText('Contacted')).toBeInTheDocument();
    const q = api.to(`GET ${T}/move/leads`)[0]!.query;
    expect([q.get('from'), q.get('sort'), q.get('dir')]).toEqual(['business', 'createdAt', 'desc']);
    expect(screen.getByText('Tick the leads to move')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move 0 leads' })).toBeDisabled();
  });

  it('disables the To option equal to From and clears To when From becomes it', async () => {
    mockApi({ [`GET ${T}/move/leads`]: { rows, total: 2 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    await screen.findByText('Blue Cafe');
    await userEvent.click(screen.getByRole('combobox', { name: 'To' }));
    expect(screen.getByRole('option', { name: 'Business' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('option', { name: 'Partner' }));
    expect(screen.getByRole('combobox', { name: 'To' })).toHaveTextContent('Partner');
    await pick('From', 'Partner');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'To' })).not.toHaveTextContent('Partner'));
  });

  it('moves the picked leads and shows how it went', async () => {
    const api = mockApi({
      [`GET ${T}/move/leads`]: { rows, total: 2 },
      [`POST ${T}/move/run`]: { from: 'business', to: 'partner', moved: 1, skipped: 0, failed: 1, rows: [
        { id: 'l1', name: 'Blue Cafe', outcome: 'moved', reason: '', carried: ['Seats'], openUrl: '/leads/l1' },
        { id: 'l2', name: 'Red Hall', outcome: 'failed', reason: 'A partner lead needs City first.', carried: [], openUrl: null },
      ] },
    });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Leads to move' });
    await within(table).findByText('Blue Cafe');
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select Blue Cafe' }));
    await userEvent.click(within(table).getByRole('checkbox', { name: 'Select Red Hall' }));
    expect(screen.getAllByText('2 selected').length).toBeGreaterThan(0);
    await pick('To', 'Partner');
    await userEvent.type(screen.getByLabelText('Reason (optional)'), 'They resell');
    await userEvent.click(screen.getByRole('button', { name: 'Move 2 leads' }));
    const dialog = screen.getByRole('dialog', { name: 'Move 2 leads from Business to Partner?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    const outcome = await screen.findByLabelText('How the move went');
    expect(within(outcome).getByText('1 moved, 0 skipped, 1 failed.')).toBeInTheDocument();
    expect(within(outcome).getByText('Kept in its notes: Seats')).toBeInTheDocument();
    expect(within(outcome).getByText('A partner lead needs City first.')).toBeInTheDocument();
    expect(within(outcome).getAllByRole('link', { name: 'Open lead' })).toHaveLength(1);
    expect(within(outcome).getByRole('link', { name: 'Open lead' })).toHaveAttribute('href', expect.stringContaining('/leads/l1'));
    expect(api.to(`POST ${T}/move/run`)[0]?.body).toEqual({ from: 'business', to: 'partner', leadIds: ['l1', 'l2'], reason: 'They resell' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move 0 leads' })).toBeDisabled());
  });

  it('shows the intro, hides it, and runs the two-step tour', async () => {
    localStorage.removeItem('dashapp.tour.crm-move-leads');
    mockApi({ [`GET ${T}/move/leads`]: { rows, total: 2 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const first = await screen.findByRole('dialog', { name: 'Choose the types' });
    expect(within(first).getByText('Step 1 of 2')).toBeInTheDocument();
    await userEvent.click(within(first).getByRole('button', { name: 'Next' }));
    const second = await screen.findByRole('dialog', { name: 'Pick the leads' });
    await userEvent.click(within(second).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem('dashapp.tour.crm-move-leads')).toBe('done');
    const intro = screen.getByLabelText('How moving leads works');
    await userEvent.click(within(intro).getByRole('button', { name: 'Close' }));
    expect(screen.queryByLabelText('How moving leads works')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start tour' }));
    expect(await screen.findByRole('dialog', { name: 'Choose the types' })).toBeInTheDocument();
  });
});
