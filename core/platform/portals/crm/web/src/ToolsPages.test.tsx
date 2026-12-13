import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Dashboard, PipelineAnswer } from './api.ts';
import { CRM, definition, member, pick, stages } from './fixtures.ts';
import { Funnel } from './Funnel.tsx';
import { Import, MAX_ROWS } from './Import.tsx';
import { LeadsDashboard } from './LeadsDashboard.tsx';
import { Pipeline } from './Pipeline.tsx';

vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};
const failed = { status: 500, body: { error: 'Something went wrong on our side. Try again.' } };
const csv = (text: string, name = 'leads.csv') => new File([text], name, { type: 'text/csv' });

describe('Import leads page', () => {
  const fields = { fields: [
    { key: 'seats', label: 'Seats', kind: 'number', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true },
    { key: 'old', label: 'Old field', kind: 'text', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: false },
  ], revision: 1, leadTypes: [], canManage: false };

  it('ignores an empty pick, and refuses an empty file and one with too many rows', async () => {
    mockApi({ [`GET ${CRM}/settings/fields`]: fields });
    renderPage(<Import title="Import leads" />, { session: member, definition });
    const input = await screen.findByLabelText('CSV file');
    fireEvent.change(input, { target: { files: [] } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { files: [csv('')] } });
    expect(await screen.findByText('The file has no rows to import.')).toBeInTheDocument();
    const rows = Array.from({ length: MAX_ROWS + 1 }, (_, i) => `Lead ${i}`).join('\n');
    fireEvent.change(input, { target: { files: [csv(`name\n${rows}`)] } });
    expect(await screen.findByText(`This file has ${MAX_ROWS + 1} rows — split it into files of up to ${MAX_ROWS}.`)).toBeInTheDocument();
  });

  it('lets a column be matched by hand, offers another file, and imports', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/fields`]: fields, [`POST ${CRM}/tools/import`]: { inserted: 1, failed: 0, total: 1, errors: [] } });
    renderPage(<Import title="Import leads" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('CSV file'), { target: { files: [csv('Name,Town\nGreen,Pune')] } });
    expect(await screen.findByText('Match columns · leads.csv · 1 rows')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Old field' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    fireEvent.change(await screen.findByLabelText('CSV file'), { target: { files: [csv('Name,Town\nGreen,Pune')] } });
    await screen.findByText('Match columns · leads.csv · 1 rows');
    await pick('City', 'Town');
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('Imported 1 of 1 rows')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Rows not imported' })).not.toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/import`)[0]?.body).toEqual({ rows: [{ name: 'Green', city: 'Pune' }] });
  });

  it('shows why the import failed', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/fields`]: fields, [`POST ${CRM}/tools/import`]: { status: 413, body: { error: 'The file is too large.' } } });
    renderPage(<Import title="Import leads" />, { session: member, definition });
    fireEvent.change(await screen.findByLabelText('CSV file'), { target: { files: [csv('Name\nGreen')] } });
    await userEvent.click(await screen.findByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('The file is too large.')).toBeInTheDocument();
    api.set(`POST ${CRM}/tools/import`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Import 1 rows' }));
    expect(await screen.findByText('The import failed')).toBeInTheDocument();
  });
});

describe('Dashboards that fail or have gaps', () => {
  it('shows a failed funnel', async () => {
    mockApi({ [`GET ${CRM}/funnel`]: failed });
    renderPage(<Funnel title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('shows the leads dashboard without owners, and an unassigned owner', async () => {
    const dashboard: Dashboard = {
      totals: { total: 2, open: 2, won: 0, lost: 0, conversionRate: null, winRate: null, unassigned: 2, highPriority: 0, overdueFollowUps: 0, scored: 0, qualified: 0, avgQualityScore: null },
      byType: [], stages: [], priorities: [], sources: [], cities: [], qualityBands: [], followUps: [], ages: [],
      contact: { withPhone: 0, withEmail: 0, withSocial: 0, withWebsite: 0 }, owners: [], trend: [],
    };
    mockApi({ [`GET ${CRM}/dashboard`]: dashboard });
    const { unmount } = renderPage(<LeadsDashboard title="Leads dashboard" />, { session: member, definition });
    expect(await screen.findByText('No owners assigned.')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${CRM}/dashboard`]: { ...dashboard, owners: [{ owner: '', total: 2, open: 2, won: 0, overdue: 0 }] } });
    renderPage(<LeadsDashboard title="Leads dashboard" />, { session: member, definition });
    expect(within(await screen.findByRole('table', { name: 'Owners' })).getByText('Unassigned')).toBeInTheDocument();
  });
});

describe('Pipeline board details', () => {
  const card = (id: string, values: Record<string, unknown>) => ({ id, version: 1, updatedAt: '2026-12-01T10:00:00Z', values });
  const board: PipelineAnswer = {
    stages,
    leadTypes: [],
    columns: [
      { key: '', name: 'No stage', tone: 'neutral', outcome: 'open', targetDays: null, total: 5, items: [card('l9', { name: 'Loose' })] },
      { key: 'new', name: 'New', tone: 'info', outcome: 'open', targetDays: null, total: 1, items: [card('l1', { name: 'Blue Cafe', city: 'Pune', score: 40 })] },
    ],
  };

  it('shows leads without a stage, cards without details, and a column with more leads than shown', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: board });
    renderPage(<Pipeline title="Pipeline" />, { session: member, definition, path: '/o/acme/pipeline' });
    const loose = await screen.findByRole('listitem', { name: 'No stage' });
    expect(within(loose).getByText('—')).toBeInTheDocument();
    expect(within(loose).queryByText(/\/100/)).not.toBeInTheDocument();
    expect(within(loose).getByText('Showing 1 of 5. Narrow the filter to see the rest.')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'New' })).getByText('40/100')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search'), 'blue');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('q')).toBe('blue'));
  });

  it('shows why a move failed', async () => {
    const api = mockApi({ [`GET ${CRM}/pipeline`]: board, [`POST ${CRM}/leads/l1/stage`]: { status: 409, body: { error: 'Someone else moved this lead.' } } });
    renderPage(<Pipeline title="Pipeline" />, { session: member, definition, path: '/o/acme/pipeline' });
    const col = await screen.findByRole('listitem', { name: 'New' });
    await pick('Move to', 'Won', col);
    expect(await screen.findByText('Someone else moved this lead.')).toBeInTheDocument();
    api.set(`POST ${CRM}/leads/l1/stage`, offline);
    await pick('Move to', 'Lost', col);
    expect(await screen.findByText('The move failed')).toBeInTheDocument();
  });
});
