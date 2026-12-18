import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PipelineAnswer } from './api.ts';
import { CRM, definition, member, pick, stages } from './fixtures.ts';
import { choicesOf, Pipeline } from './Pipeline.tsx';

const board: PipelineAnswer = {
  stages,
  stagesByType: {},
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
    expect(within(col).getByRole('link', { name: 'Blue Cafe' })).toHaveAttribute('href', '/o/acme/leads/l1');
    expect(within(col).getByText('Qualified')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Won' })).getByText('No leads here.')).toBeInTheDocument();
  });

  it('moves a lead with its version and reloads', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: board, [`POST ${CRM}/leads/l1/status`]: { lead: {}, status: {} } });
    page();
    await screen.findByText('Blue Cafe');
    await pick('Move to', 'Contacted', screen.getByRole('listitem', { name: 'New' }));
    expect(api.to(`POST ${CRM}/leads/l1/status`)[0]?.body).toEqual({ stage: 'contacted', version: 3 });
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

describe('Pipeline board details', () => {
  const offline = () => { throw 'offline'; };
  const card = (id: string, values: Record<string, unknown>) => ({ id, version: 1, updatedAt: '2026-12-01T10:00:00Z', values });
  const loose: PipelineAnswer = {
    stages,
    stagesByType: { partner: [stages[0]!, { ...stages[1]!, key: 'agreement', name: 'Agreement' }, stages[3]!] },
    leadTypes: [],
    columns: [
      { key: '', name: 'No stage', tone: 'neutral', outcome: 'open', targetDays: null, total: 5, items: [card('l9', { name: 'Loose' })] },
      { key: 'new', name: 'New', tone: 'info', outcome: 'open', targetDays: null, total: 1, items: [card('l1', { name: 'Blue Cafe', city: 'Pune', score: 40, leadType: 'partner' })] },
      { key: 'qualified', name: 'Qualified', tone: 'info', outcome: 'open', targetDays: null, total: 1, items: [card('l2', { name: 'Red Cafe', leadType: 'business' })] },
    ],
  };

  it('shows leads without a stage, cards without details, and a column with more leads than shown', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: loose });
    page();
    const col = await screen.findByRole('listitem', { name: 'No stage' });
    expect(within(col).getByText('—')).toBeInTheDocument();
    expect(within(col).queryByText(/\/100/)).not.toBeInTheDocument();
    expect(within(col).getByText('Showing 1 of 5. Narrow the filter to see the rest.')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'New' })).getByText('40/100')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search'), 'blue');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('q')).toBe('blue'));
  });

  it('offers each card the later stages of its own lead type', async () => {
    mockApi({ [`GET ${CRM}/pipeline`]: loose });
    page();
    const options = async (column: string) => {
      await userEvent.click(within(await screen.findByRole('listitem', { name: column })).getByRole('combobox', { name: 'Move to' }));
      const list = (await screen.findAllByRole('option')).map((o) => [o.textContent, o.getAttribute('aria-disabled') === 'true']);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument());
      return list;
    };
    expect(await options('New')).toEqual([['Agreement', false], ['Won', false]]);
    expect(await options('Qualified')).toEqual([['New', true], ['Contacted', true], ['Won', false], ['Lost', false]]);
    expect(await options('No stage')).toEqual([['New', false], ['Contacted', false], ['Qualified', false], ['Won', false], ['Lost', false]]);
    expect(choicesOf(stages, 'qualified').map((s) => s.allowed)).toEqual([false, false, true, true, true]);
  });

  it('asks for the reason before a lead is lost', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: loose, [`POST ${CRM}/leads/l2/status`]: { lead: {}, status: {} } });
    page();
    const col = await screen.findByRole('listitem', { name: 'Qualified' });
    await pick('Move to', 'Lost', col);
    const dialog = await screen.findByRole('dialog', { name: 'Change stage' });
    expect(api.to(`POST ${CRM}/leads/l2/status`)).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await pick('Move to', 'Lost', col);
    await pick('Reason (optional)', 'No budget', await screen.findByRole('dialog', { name: 'Change stage' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(await screen.findByText('Red Cafe moved to Lost')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/leads/l2/status`)[0]?.body).toEqual({ stage: 'lost', version: 1, lostReason: 'no-budget' });
    expect(api.to(`GET ${CRM}/pipeline`).length).toBeGreaterThan(1);
  });

  it('shows why a move failed', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: loose, [`POST ${CRM}/leads/l1/status`]: { status: 409, body: { error: 'Someone else moved this lead.' } } });
    page();
    const col = await screen.findByRole('listitem', { name: 'New' });
    await pick('Move to', 'Won', col);
    expect(await screen.findByText('Someone else moved this lead.')).toBeInTheDocument();
    api.set(`POST ${CRM}/leads/l1/status`, offline);
    await pick('Move to', 'Agreement', col);
    expect(await screen.findByText('The move failed')).toBeInTheDocument();
  });
});
