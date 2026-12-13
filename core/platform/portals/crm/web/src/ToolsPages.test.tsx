import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Dashboard, PipelineAnswer, QualityAnalytics as Analytics } from './api.ts';
import { EmailVerifier } from './EmailVerifier.tsx';
import { CRM, definition, M, member, pick, stages } from './fixtures.ts';
import { Funnel } from './Funnel.tsx';
import { Import, MAX_ROWS } from './Import.tsx';
import { LeadsDashboard } from './LeadsDashboard.tsx';
import { MoveLeads } from './MoveLeads.tsx';
import { Pipeline } from './Pipeline.tsx';
import { QualityAnalytics } from './QualityAnalytics.tsx';

vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};
const failed = { status: 500, body: { error: 'Something went wrong on our side. Try again.' } };
const csv = (text: string, name = 'leads.csv') => new File([text], name, { type: 'text/csv' });
const noLeads: PortalDefinition = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') };

describe('Move leads page', () => {
  const leads = [record({ name: 'Blue Cafe', company: 'Blue Pvt', city: 'Pune', leadType: 'business' }, { id: 'l1' }), record({ name: 'Red Hall', leadType: 'business' }, { id: 'l2' })];

  it('shows a failed load', async () => {
    mockApi({ [`GET ${M}/leads`]: failed });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('says so when a type has no leads, even without lead types in the definition', async () => {
    const api = mockApi({ [`GET ${M}/leads`]: { items: [], total: 0 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition: noLeads });
    expect(await screen.findByText('No business leads.')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.leadType')).toBe('business');
  });

  it('picks and unpicks leads, searches, and changes the type to move from', async () => {
    const api = mockApi({ [`GET ${M}/leads`]: { items: leads, total: 2 } });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    const row = (await screen.findByText('Blue Cafe')).closest('tr')!;
    expect(row).toHaveTextContent('Blue Pvt');
    expect(screen.getByText('Red Hall').closest('tr')).toHaveTextContent('——');
    await userEvent.click(row);
    expect(screen.getByRole('checkbox', { name: 'Pick Blue Cafe' })).toBeChecked();
    await userEvent.click(row);
    expect(screen.getByRole('checkbox', { name: 'Pick Blue Cafe' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pick all' }));
    expect(screen.getByText('2 picked · at most 100 at a time')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pick all' }));
    expect(screen.getByText('0 picked · at most 100 at a time')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search'), 'blue');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('q')).toBe('blue'));
    await userEvent.click(row);
    await pick('From', 'Partner');
    await waitFor(() => expect(api.calls.at(-1)?.query.get('f.leadType')).toBe('partner'));
    expect(screen.getByText('0 picked · at most 100 at a time')).toBeInTheDocument();
  });

  it('moves without a reason, shows rows that only have an id, and closes the dialog', async () => {
    const api = mockApi({
      [`GET ${M}/leads`]: { items: leads, total: 2 },
      [`POST ${CRM}/tools/move`]: { to: 'partner', moved: 0, skipped: 1, failed: 0, rows: [{ id: 'l2', name: '', outcome: 'skipped', reason: '', carried: [] }] },
    });
    renderPage(<MoveLeads title="Move leads" />, { session: member, definition });
    await userEvent.click(await screen.findByText('Red Hall'));
    await pick('To', 'Partner');
    await userEvent.click(screen.getByRole('button', { name: 'Move 1 leads' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${CRM}/tools/move`)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Move 1 leads' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Move 1 leads?' })).getByRole('button', { name: 'Move' }));
    expect(await screen.findByText('0 moved, 1 skipped, 0 failed.')).toBeInTheDocument();
    const results = screen.getByRole('list', { name: 'Move results' });
    expect(within(results).getByText('Skipped')).toBeInTheDocument();
    expect(within(results).getByText('l2')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/move`)[0]?.body).toEqual({ ids: ['l2'], to: 'partner' });
  });
});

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

describe('Email verifier page', () => {
  const empty = { items: [], total: 0 };

  it('shows a failed history and unknown results in it', async () => {
    mockApi({ [`GET ${M}/email-checks`]: failed });
    const { unmount } = renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${M}/email-checks`]: { items: [record({ email: 'x@y.co', status: 'greylisted' }, { id: 'e1' })], total: 1 } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    const table = await screen.findByRole('table', { name: 'Verification history' });
    expect(within(table).getByText('greylisted')).toBeInTheDocument();
  });

  it('shows a suggestion, a disposable address and a domain without mail', async () => {
    mockApi({
      [`GET ${M}/email-checks`]: empty,
      [`POST ${CRM}/tools/verify`]: { results: [record({ email: 'a@gmial.com', status: 'invalid', suggestion: 'a@gmail.com', disposable: true, hasMailServer: false }, { id: 'e1' })] },
    });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email'), 'a@gmial.com{enter}');
    const result = await screen.findByLabelText('Result');
    expect(within(result).getByText('Invalid')).toBeInTheDocument();
    expect(within(result).getByText('Did you mean a@gmail.com?')).toBeInTheDocument();
    expect(within(result).getByText('Disposable address · No mail server')).toBeInTheDocument();
  });

  it('shows nothing when the check has no result or an unknown one', async () => {
    const api = mockApi({ [`GET ${M}/email-checks`]: empty, [`POST ${CRM}/tools/verify`]: { results: [] } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/tools/verify`)).toHaveLength(1));
    expect(screen.queryByLabelText('Result')).not.toBeInTheDocument();
    api.set(`POST ${CRM}/tools/verify`, { results: [record({ email: 'a@b.co', status: 'odd' })] });
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/tools/verify`)).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check' })).toBeEnabled());
    expect(screen.queryByLabelText('Result')).not.toBeInTheDocument();
  });

  it('shows why a check failed', async () => {
    const api = mockApi({ [`GET ${M}/email-checks`]: empty, [`POST ${CRM}/tools/verify`]: { status: 429, body: { error: 'Too many checks. Wait a minute.' } } });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Too many checks. Wait a minute.')).toBeInTheDocument();
    api.set(`POST ${CRM}/tools/verify`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('The check failed')).toBeInTheDocument();
  });

  it('ignores an empty pick, refuses a CSV without emails, and stops a bulk check that fails', async () => {
    let calls = 0;
    const api = mockApi({
      [`GET ${M}/email-checks`]: empty,
      [`POST ${CRM}/tools/verify`]: () => (calls++ === 0 ? { results: [] } : { status: 429, body: { error: 'Too many checks. Wait a minute.' } }),
    });
    renderPage(<EmailVerifier title="Email verifier" />, { session: member, definition });
    const input = await screen.findByLabelText('CSV file');
    fireEvent.change(input, { target: { files: [] } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { files: [csv('name\nAsha')] } });
    expect(await screen.findByText('No email column found. Name a column "email".')).toBeInTheDocument();
    const emails = Array.from({ length: 250 }, (_, i) => `p${i}@acme.com`).join('\n');
    fireEvent.change(input, { target: { files: [csv(`email\n${emails}`)] } });
    expect(await screen.findByText('Too many checks. Wait a minute.')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/tools/verify`)).toHaveLength(2);
    api.set(`POST ${CRM}/tools/verify`, offline);
    fireEvent.change(input, { target: { files: [csv(`email\n${emails}`)] } });
    expect(await screen.findByText('The check failed')).toBeInTheDocument();
  });
});

describe('Dashboards that fail or have gaps', () => {
  it('shows a failed funnel and a failed quality page', async () => {
    mockApi({ [`GET ${CRM}/funnel`]: failed, [`GET ${CRM}/quality/analytics`]: failed });
    const { unmount } = renderPage(<Funnel title="Leads funnel" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    unmount();
    renderPage(<QualityAnalytics title="Lead quality" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('shows the quality page with missing names and values', async () => {
    const analytics: Analytics = {
      totals: { total: 2, scored: 0, averageScore: null, qualified: 0, notQualified: 0, pendingVerification: 2 },
      byType: [], topLeads: [],
      cities: [{ city: '', leads: 2, averageScore: null, qualified: 0 }],
      trend: [], conversion: [{ label: '', leads: 2, won: 0, conversionRate: null }],
      missingEvidence: [], duplicateLeads: 0, researchQueue: [{ status: 'parked', count: 1 }],
    };
    mockApi({ [`GET ${CRM}/quality/analytics`]: analytics });
    renderPage(<QualityAnalytics title="Lead quality" />, { session: member, definition });
    expect(await screen.findByText('No scored leads yet.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Research queue' })).getByText('parked')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Cities' })).getByText('Not set')).toBeInTheDocument();
    const conversion = within(screen.getByRole('table', { name: 'Conversion by band' })).getByRole('row');
    expect(conversion).toHaveTextContent('Not scored');
    expect(conversion).toHaveTextContent('—');
  });

  it('shows a top lead without a city or band', async () => {
    const analytics: Analytics = {
      totals: { total: 1, scored: 1, averageScore: 20, qualified: 0, notQualified: 1, pendingVerification: 0 },
      byType: [], cities: [], trend: [], conversion: [], missingEvidence: [], duplicateLeads: 0, researchQueue: [],
      topLeads: [{ id: 'l1', name: 'Blue Cafe', city: '', leadType: 'business', score: null, classification: '', qualification: 'not-qualified' }],
    };
    mockApi({ [`GET ${CRM}/quality/analytics`]: analytics });
    renderPage(<QualityAnalytics title="Lead quality" />, { session: member, definition });
    const row = (await screen.findByRole('link', { name: 'Blue Cafe' })).closest('tr')!;
    expect(within(row).getAllByText('—')).toHaveLength(3);
    expect(within(row).getByText('Not qualified')).toBeInTheDocument();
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
