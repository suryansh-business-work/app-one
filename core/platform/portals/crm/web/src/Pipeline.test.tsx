import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PipelineAnswer } from './api.ts';
import { CRM, definition, detail, M, member, pick, stages } from './fixtures.ts';
import { Pipeline } from './Pipeline.tsx';

const board: PipelineAnswer = {
  stages,
  leadTypes: [{ value: 'business', label: 'Business' }],
  columns: stages.map((s) => ({
    key: s.key, name: s.name, tone: s.tone, outcome: s.outcome, targetDays: null,
    total: s.key === 'new' ? 1 : 0,
    items: s.key === 'new' ? [{ id: 'l1', version: 3, updatedAt: '2026-12-01T10:00:00Z', values: { name: 'Blue Cafe', company: 'Blue Cafe Pvt', city: 'Pune', score: 40, qualification: 'qualified' } }] : [],
  })),
};

const page = (path = '/o/acme/pipeline') => renderPage(<Pipeline title="Pipeline" />, { session: member, definition, path });

describe('Pipeline board', () => {
  it('shows each stage with its leads, and the empty ones', async () => {
    mockApi({ [`GET ${CRM}/pipeline`]: board });
    page();
    const col = await screen.findByRole('listitem', { name: 'New' });
    expect(within(col).getByText('Blue Cafe')).toBeInTheDocument();
    expect(within(col).getByText('Qualified')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Won' })).getByText('No leads here.')).toBeInTheDocument();
  });

  it('moves a lead with its version and reloads', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: board, [`POST ${CRM}/leads/l1/stage`]: { lead: {} } });
    page();
    await screen.findByText('Blue Cafe');
    await pick('Move to', 'Contacted', screen.getByRole('listitem', { name: 'New' }));
    expect(api.to(`POST ${CRM}/leads/l1/stage`)[0]?.body).toEqual({ stage: 'contacted', version: 3 });
    expect(api.to(`GET ${CRM}/pipeline`).length).toBeGreaterThan(1);
  });

  it('filters by lead type', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: board });
    page();
    await screen.findByText('Blue Cafe');
    await pick('Lead type', 'Partner');
    expect(api.calls.some((c) => c.path === `${CRM}/pipeline` && c.query.get('type') === 'partner')).toBe(true);
  });

  it('shows the error with a retry', async () => {
    mockApi({ [`GET ${CRM}/pipeline`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    page();
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('Lead detail', () => {
  it('opens from the board and shows the score, evidence and history', async () => {
    mockApi({ [`GET ${CRM}/pipeline`]: board, [`GET ${CRM}/leads/l1`]: detail() });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Blue Cafe' }));
    expect(await screen.findByRole('heading', { name: 'Blue Cafe' })).toBeInTheDocument();
    expect(screen.getByLabelText('Score')).toHaveTextContent('40/100');
    expect(screen.getByText(/Up to 80 once pending items are verified/)).toBeInTheDocument();
    expect(screen.getByText(/Phone number on record \(10\/10\) — On the website · automatic/)).toBeInTheDocument();
    expect(screen.getByText('To move on: We know who decides.')).toBeInTheDocument();
    expect(screen.getByText('Seats')).toBeInTheDocument();
  });

  it('moves to a lost stage with a reason', async () => {
    const api = mockApi({ [`GET ${CRM}/leads/l1`]: detail(), [`POST ${CRM}/leads/l1/stage`]: { lead: {} } });
    page('/o/acme/pipeline?lead=l1');
    await userEvent.click(await screen.findByRole('button', { name: 'Lost' }));
    const dialog = screen.getByRole('dialog');
    await pick('Reason (optional)', 'No budget', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    await screen.findByRole('heading', { name: 'Blue Cafe' });
    expect(api.to(`POST ${CRM}/leads/l1/stage`)[0]?.body).toEqual({ stage: 'lost', version: 3, lostReason: 'no-budget' });
  });

  it('checks evidence before recording it', async () => {
    const api = mockApi({ [`GET ${CRM}/leads/l1`]: detail(), [`PUT ${CRM}/leads/l1/evidence`]: { score: {}, evidence: {}, lead: {} } });
    page('/o/acme/pipeline?lead=l1');
    await userEvent.click(await screen.findByRole('button', { name: 'Evidence for Decision maker identified' }));
    const dialog = screen.getByRole('dialog');
    await pick('Status', 'Verified', dialog);
    await userEvent.type(within(dialog).getByLabelText('Source link'), 'linkedin.com/in/asha');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a full link starting with https://')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/leads/l1/evidence`)).toHaveLength(0);
    await userEvent.clear(within(dialog).getByLabelText('Source link'));
    await userEvent.type(within(dialog).getByLabelText('Source link'), 'https://linkedin.com/in/asha');
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Owner, Asha');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Blue Cafe' });
    expect(api.to(`PUT ${CRM}/leads/l1/evidence`)[0]?.body).toEqual({ key: 'contact.decision_maker', status: 'verified', note: 'Owner, Asha', source: 'https://linkedin.com/in/asha' });
  });

  it('adds a reminder on the lead', async () => {
    const api = mockApi({ [`GET ${CRM}/leads/l1`]: detail(), [`POST ${M}/reminders`]: {} });
    page('/o/acme/pipeline?lead=l1');
    await userEvent.click(await screen.findByRole('button', { name: 'Add reminder' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Say what to do')).toBeInTheDocument();
    expect(within(dialog).getByText('Pick when it is due')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What to do'), 'Call back');
    await userEvent.type(within(dialog).getByLabelText('Due'), '2026-12-20T10:30');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Blue Cafe' });
    const body = api.to(`POST ${M}/reminders`)[0]?.body as { values: Record<string, unknown> };
    expect(body.values).toMatchObject({ title: 'Call back', lead: 'l1', status: 'pending', notes: '' });
    expect(body.values.dueAt).toBe(new Date('2026-12-20T10:30').toISOString());
  });

  it('previews a template for the lead and warns about duplicates', async () => {
    const api = mockApi({
      [`GET ${CRM}/leads/l1`]: detail({ duplicates: [{ id: 'l2', name: 'Blue Cafe Two', matched: 'phone', value: '9876543210' }] }),
      [`POST ${CRM}/templates/render`]: { subject: 'Hi Blue', body: 'Hello from us', placeholders: [], unknown: [], variables: {} },
    });
    page('/o/acme/pipeline?lead=l1');
    expect(await screen.findByText('Same phone as Blue Cafe Two.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Intro' }));
    expect(await screen.findByText('Hi Blue')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/templates/render`)[0]?.body).toEqual({ subject: 'Hi {{first_name}}', body: 'Hello from us', leadId: 'l1' });
  });
});
