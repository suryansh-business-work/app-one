import { formatDate } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CustomField, LeadDetail as Detail } from './api.ts';
import { CRM, definition, detail, lead, M, member, pick, score, stages } from './fixtures.ts';
import { LeadDetail } from './LeadDetail.tsx';
import { Pipeline } from './Pipeline.tsx';

vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};

const page = (d: Detail | (() => unknown), extra: Record<string, unknown> = {}) => {
  const api = mockApi({ [`GET ${CRM}/leads/l1`]: d, ...extra });
  renderPage(<LeadDetail id="l1" onBack={() => undefined} />, { session: member, definition });
  return api;
};

const field = (over: Partial<CustomField>): CustomField => ({
  key: 'x', label: 'X', kind: 'text', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true, ...over,
});

const withValues = (values: Record<string, unknown>, over: Partial<Detail> = {}) =>
  detail({ lead: record({ ...lead.values, ...values }, { id: 'l1', version: 3 }), ...over });

describe('Lead detail page', () => {
  it('shows a failed load with a retry', async () => {
    page(() => ({ status: 404, body: { error: 'Lead not found.' } }));
    expect(await screen.findByText('Lead not found.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('goes back to the board', async () => {
    mockApi({ [`GET ${CRM}/leads/l1`]: detail(), [`GET ${CRM}/pipeline`]: { columns: [], stages, leadTypes: [] } });
    renderPage(<Pipeline title="Pipeline" />, { session: member, definition, path: '/o/acme/pipeline?lead=l1' });
    await userEvent.click(await screen.findByRole('button', { name: '← Back to the pipeline' }));
    expect(await screen.findByRole('heading', { name: 'Pipeline' })).toBeInTheDocument();
  });

  it('shows the overview of a lead with every detail filled in', async () => {
    page(withValues({
      pipelineStage: 'gone', emailStatus: undefined, nextFollowUp: '2026-12-24', doNotContact: true, notes: 'Call after lunch', company: '', city: '',
    }, { emailStatus: null }));
    expect(await screen.findByRole('heading', { name: 'Blue Cafe' })).toBeInTheDocument();
    expect(screen.getByText('Business')).toBeInTheDocument();
    expect(screen.getByText('Not in a stage')).toBeInTheDocument();
    expect(screen.queryByText(/To move on/)).not.toBeInTheDocument();
    expect(screen.getByText('hello@bluecafe.in')).toBeInTheDocument();
    expect(screen.getByText(formatDate('2026-12-24'))).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText('Call after lunch')).toBeInTheDocument();
  });

  it('moves to an open stage, and leaves the current one alone', async () => {
    const api = page(detail(), { [`POST ${CRM}/leads/l1/stage`]: { lead: {} } });
    await userEvent.click(await screen.findByRole('button', { name: 'New' }));
    expect(api.to(`POST ${CRM}/leads/l1/stage`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Won' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/leads/l1/stage`)).toHaveLength(1));
    expect(api.to(`POST ${CRM}/leads/l1/stage`)[0]?.body).toEqual({ stage: 'converted', version: 3 });
    await waitFor(() => expect(api.to(`GET ${CRM}/leads/l1`)).toHaveLength(2));
  });

  it('shows why a move failed', async () => {
    const api = page(detail(), { [`POST ${CRM}/leads/l1/stage`]: { status: 409, body: { error: 'Someone else changed this lead.' } } });
    await userEvent.click(await screen.findByRole('button', { name: 'Qualified' }));
    expect(await screen.findByText('Someone else changed this lead.')).toBeInTheDocument();
    api.set(`POST ${CRM}/leads/l1/stage`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Contacted' }));
    expect(await screen.findByText('The move failed')).toBeInTheDocument();
  });

  it('closes the lost dialog without moving', async () => {
    const api = page(detail());
    await userEvent.click(await screen.findByRole('button', { name: 'Lost' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${CRM}/leads/l1/stage`)).toHaveLength(0);
  });

  it('runs the checks and reloads, or says why they failed', async () => {
    let answer: unknown = { score, evidence: {}, lead: {} };
    const api = page(detail(), { [`POST ${CRM}/leads/l1/checks`]: () => (typeof answer === 'function' ? (answer as () => unknown)() : answer) });
    await userEvent.click(await screen.findByRole('button', { name: 'Run checks' }));
    await waitFor(() => expect(api.to(`GET ${CRM}/leads/l1`)).toHaveLength(2));
    answer = { status: 502, body: { error: 'The website did not answer.' } };
    await userEvent.click(screen.getByRole('button', { name: 'Run checks' }));
    expect(await screen.findByText('The website did not answer.')).toBeInTheDocument();
    answer = offline;
    await userEvent.click(screen.getByRole('button', { name: 'Run checks' }));
    expect(await screen.findByText('The checks failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run checks' })).toBeEnabled();
  });

  it('says so when the lead has no score, fields, reminders, calls, scripts, templates or history', async () => {
    page(detail({ quality: { score: null, evidence: {}, version: 1 }, fields: [], scripts: [], templates: [], history: [] }));
    expect(await screen.findByText('No score yet. Record evidence or run the checks.')).toBeInTheDocument();
    expect(screen.getByText('No custom fields for this lead type. Owners add them under Settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByText('No reminders for this lead.')).toBeInTheDocument();
    expect(screen.getByText('No calls logged for this lead.')).toBeInTheDocument();
    expect(screen.getByText('No call scripts for this lead type.')).toBeInTheDocument();
    expect(screen.getByText('No email templates for this lead type.')).toBeInTheDocument();
    expect(screen.getByText('No stage moves yet.')).toBeInTheDocument();
  });

  it('shows a score without a band or gates, and evidence by hand', async () => {
    const plain = {
      ...score, classificationLabel: '', gates: [],
      criteria: [{ ...score.criteria[1]!, mandatory: false, items: [{ ...score.criteria[1]!.items[0]!, status: 'failed' as const }] }],
    };
    page(detail({ quality: { score: plain, evidence: { 'contact.phone': { status: 'failed', note: '', source: '', by: 'sam@acme.com', at: '2026-12-01T10:00:00Z', auto: false } }, version: 2 } }));
    expect(await screen.findByText('Reachable contact · 20/30')).toBeInTheDocument();
    expect(screen.getByText('Phone number on record (10/10)')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.queryByText(/Gates:/)).not.toBeInTheDocument();
    expect(screen.getByText(/model v2/)).toBeInTheDocument();
  });

  it('lists reminders, calls and every stage move', async () => {
    page(detail({
      reminders: [
        record({ title: 'Send menu', status: 'done', dueAt: '2026-12-20T10:00:00Z' }, { id: 'r1' }),
        record({ title: 'Visit', status: 'pending' }, { id: 'r2' }),
      ],
      calls: [record({ status: 'answered', notes: 'Liked the offer' }, { id: 'c1' })],
      history: [{ from: 'gone', to: 'mystery', at: '2026-12-02T10:00:00Z', by: 'sam@acme.com' }],
    }));
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.getAllByText('Pending')).toHaveLength(2);
    expect(screen.getByText('Visit · —')).toBeInTheDocument();
    expect(screen.getByText(/answered Liked the offer/)).toBeInTheDocument();
    expect(screen.getByText(/gone → mystery · sam@acme.com/)).toBeInTheDocument();
  });

  it('closes the evidence and reminder dialogs without saving', async () => {
    const api = page(detail({ quality: { ...detail().quality, evidence: {} } }));
    await userEvent.click(await screen.findByRole('button', { name: 'Evidence for Phone number on record' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Record what you checked and where.')).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Status' })).toHaveTextContent('Verified');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Add reminder' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });

  it('opens and closes a call script', async () => {
    page(detail());
    const button = await screen.findByRole('button', { name: 'First call' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(screen.getByText('Hello, this is Sam.')).toBeInTheDocument();
    await userEvent.click(button);
    expect(screen.queryByText('Hello, this is Sam.')).not.toBeInTheDocument();
  });

  it('shows why a template preview failed', async () => {
    const api = page(detail(), { [`POST ${CRM}/templates/render`]: { status: 422, body: { error: 'The template has an unclosed placeholder.' } } });
    await userEvent.click(await screen.findByRole('button', { name: 'Intro' }));
    expect(await screen.findByText('The template has an unclosed placeholder.')).toBeInTheDocument();
    api.set(`POST ${CRM}/templates/render`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Intro' }));
    expect(await screen.findByText('The preview failed')).toBeInTheDocument();
  });

  it('keeps the notes of a new reminder', async () => {
    const api = page(detail(), { [`POST ${M}/reminders`]: {} });
    await userEvent.click(await screen.findByRole('button', { name: 'Add reminder' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('What to do'), 'Send the menu');
    await userEvent.type(within(dialog).getByLabelText('Due'), '2026-12-20T10:30');
    await userEvent.type(within(dialog).getByLabelText('Notes (optional)'), 'Ask for Asha');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((api.to(`POST ${M}/reminders`)[0]?.body as { values: Record<string, unknown> }).values).toMatchObject({ title: 'Send the menu', notes: 'Ask for Asha', lead: 'l1' });
  });
});

describe('Custom fields on a lead', () => {
  const fields = [
    field({ key: 'seats', label: 'Seats', kind: 'number', hint: 'Indoor seats' }),
    field({ key: 'vibe', label: 'Vibe', kind: 'select', required: true, options: [{ value: 'calm', label: 'Calm' }] }),
    field({ key: 'outdoor', label: 'Outdoor', kind: 'boolean' }),
    field({ key: 'opened', label: 'Opened', kind: 'date' }),
    field({ key: 'about', label: 'About', kind: 'textarea' }),
    field({ key: 'site', label: 'Site', kind: 'text', placeholder: 'https://' }),
  ];

  it('shows each kind of value', async () => {
    page(withValues({ customFields: JSON.stringify({ seats: 40, vibe: ['calm', 'loud'], outdoor: true, opened: '2026-01-05', about: '', site: null }) }, { fields }));
    expect(await screen.findByText('40')).toBeInTheDocument();
    expect(screen.getByText('Calm, loud')).toBeInTheDocument();
    expect(screen.getByText('Yes')).toBeInTheDocument();
    expect(screen.getByText(formatDate('2026-01-05'))).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('shows a single choice, a no and a date that is not text', async () => {
    page(withValues({ customFields: JSON.stringify({ vibe: 'calm', outdoor: false, opened: 20260105 }) }, { fields }));
    expect(await screen.findByText('Calm')).toBeInTheDocument();
    expect(screen.getAllByText('No')).toHaveLength(2);
    expect(screen.getByText('20260105')).toBeInTheDocument();
  });

  it('edits every kind of field and saves them with the version', async () => {
    const api = page(withValues({ customFields: JSON.stringify({ seats: 40, vibe: 'calm', about: null }) }, { fields }), {
      [`PUT ${CRM}/leads/l1/custom`]: { lead: {} },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Custom fields' });
    expect(within(dialog).getByText('Indoor seats')).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Vibe' })).toHaveTextContent('Calm');
    const seats = within(dialog).getByLabelText('Seats (optional)');
    await userEvent.clear(seats);
    await userEvent.type(seats, '12');
    await pick('Vibe', '—', dialog);
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Outdoor' }));
    await userEvent.type(within(dialog).getByLabelText('Opened (optional)'), '2026-02-01');
    await userEvent.type(within(dialog).getByLabelText('About (optional)'), 'Rooftop');
    await userEvent.type(within(dialog).getByLabelText('Site (optional)'), 'https://blue.cafe');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`PUT ${CRM}/leads/l1/custom`)[0]?.body).toEqual({
      values: { seats: 12, vibe: '', outdoor: true, opened: '2026-02-01', about: 'Rooftop', site: 'https://blue.cafe' },
      version: 3,
    });
  });

  it('clears a number, shows the server errors, and closes without saving', async () => {
    const api = page(withValues({ customFields: JSON.stringify({ seats: 40 }) }, { fields: [fields[0]!, field({ key: 'pick', label: 'Pick', kind: 'select', options: [] })] }), {
      [`PUT ${CRM}/leads/l1/custom`]: { status: 422, body: { error: 'Check the fields.', fields: { seats: 'Seats must be under 1000.', pick: 'Pick one.' } } },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.clear(within(dialog).getByLabelText('Seats (optional)'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Seats must be under 1000.')).toBeInTheDocument();
    expect(within(dialog).getByText('Pick one.')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/leads/l1/custom`)[0]?.body).toEqual({ values: { seats: null }, version: 3 });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
