import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRM, definition, member, pick, stages, everyGroup } from '../fixtures.ts';
import type { LeadPage, LeadRow } from './api.ts';
import { LeadsPage } from './LeadsPage.tsx';
import { PriorityChip } from './LeadList.tsx';

vi.setConfig({ testTimeout: 30_000 });

const BASE = '/o/acme/leads';
const views = { 'GET /api/o/acme/views/crm-leads': { items: [] }, 'GET /api/o/acme/jobs': { items: [], total: 0, page: 1, pageSize: 20 } };
const stagesAnswer = { stages };

const row = (id: string, values: Record<string, unknown>, over: Partial<LeadRow> = {}): LeadRow => ({
  id, version: 1, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', isDuplicate: false, assigneeName: '', quality: null, distanceKm: null, geoPrecision: null,
  values: { leadType: 'business', city: 'Pune', pipelineStage: 'new', ...values },
  ...over,
});
const page = (items: LeadRow[], extra: Partial<LeadPage> = {}): LeadPage => ({ items, total: items.length, page: 1, pageSize: 25, unlocated: null, lowQuality: 0, ...extra });

const rows = [
  row('l1', { name: 'Blue Cafe', priority: 'high', pipelineStage: 'mystery', owner: 'Old Owner', nextFollowUp: '2026-12-20', email: 'a@b.in', profile: JSON.stringify({ followers: 10, members: 3 }), platform: 'instagram', category: 'Cafe' }, {
    quality: { score: 80, maxScore: 0, classification: 'hot', classificationLabel: '', qualification: 'qualified', verification: 'verified', failedGates: [], factors: [] },
    distanceKm: 1.24,
  }),
  row('l2', { name: 'Red Cafe', priority: 'low', contacts: JSON.stringify([{ name: 'No phone' }]) }, { assigneeName: 'Sam', distanceKm: null }),
  row('l3', { name: 'Green Cafe', priority: '', profile: { followers: 5 }, phone: '+91 90000 00000' }, { distanceKm: 30, geoPrecision: 'area' }),
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Leads table, more', () => {
  it('shows priorities by tone and nothing without one', () => {
    renderPage(<><PriorityChip value="high" label="High" /><PriorityChip value="low" label="Low" /><PriorityChip value="" label="None" /></>);
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    expect(screen.queryByText('None')).not.toBeInTheDocument();
  });

  it('checks an email, opens, edits and creates from the table, and opens the quality tab', async () => {
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`POST ${CRM}/email-statuses`]: { statuses: { 'a@b.in': { status: 'not-checked' } } },
      [`POST ${CRM}/tools/verify`]: { results: [] },
      [`GET ${CRM}/leads`]: page(rows),
      [`GET ${CRM}/leads/meta`]: { status: 500, body: { error: 'Form is down' } },
      [`GET ${CRM}/leads/l1/form`]: { status: 500, body: { error: 'Form is down' } },
      [`GET ${CRM}/leads/l1/view`]: { status: 500, body: { error: 'View is down' } },
      [`GET ${CRM}/calls/active`]: { call: null },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    expect(await screen.findByText('Blue Cafe')).toBeInTheDocument();
    expect(screen.getByText('mystery')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();

    api.set(`POST ${CRM}/email-statuses`, { statuses: {} });
    await userEvent.click(await screen.findByRole('button', { name: 'Check a@b.in' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/tools/verify`)).toHaveLength(1));
    expect(api.to(`POST ${CRM}/tools/verify`)[0]!.body).toEqual({ emails: ['a@b.in'], origin: 'single' });

    await userEvent.click(screen.getAllByRole('button', { name: 'View' })[0]!);
    expect(await screen.findByText('View is down')).toBeInTheDocument();
  });

  it('goes to the edit form and a new lead from the table', async () => {
    mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      [`GET ${CRM}/leads`]: page(rows),
      [`GET ${CRM}/leads/meta`]: { status: 500, body: { error: 'Meta is down' } },
      [`GET ${CRM}/leads/l1/form`]: { status: 500, body: { error: 'Form is down' } },
      [`GET ${CRM}/leads/l2/view`]: { status: 500, body: { error: 'View is down' } },
      [`GET ${CRM}/calls/active`]: { call: null },
    });
    const first = renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]!);
    expect(await screen.findByRole('heading', { name: 'Edit lead' })).toBeInTheDocument();
    expect(await screen.findByText('Form is down')).toBeInTheDocument();
    first.unmount();

    const second = renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await screen.findByText('Blue Cafe');
    await userEvent.click(screen.getByRole('button', { name: 'New lead' }));
    expect(await screen.findByRole('heading', { name: 'New lead' })).toBeInTheDocument();
    second.unmount();

    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click(await screen.findByText('Red Cafe'));
    expect(await screen.findByText('View is down')).toBeInTheDocument();
  });

  it('opens the quality tab from the score quick view', async () => {
    mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      [`GET ${CRM}/leads`]: page(rows),
      [`GET ${CRM}/leads/l1/view`]: { status: 500, body: { error: 'View is down' } },
      [`GET ${CRM}/calls/active`]: { call: null },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click(await screen.findByRole('button', { name: 'Quality of Blue Cafe details' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open quality tab' }));
    expect(await screen.findByText('View is down')).toBeInTheDocument();
  });

  it('keeps leads when delete or recalculate is cancelled, and shows why they failed', async () => {
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      [`GET ${CRM}/leads`]: page(rows),
      [`DELETE ${CRM}/leads/l1/form`]: { status: 409, body: { error: 'Someone else changed this lead.' } },
      [`POST ${CRM}/leads/rescore`]: { status: 409, body: { error: 'A recalculation is already running.' } },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    const answer = async (button: string, choice: string) => {
      fireEvent.click(await screen.findByRole('button', { name: button }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: choice }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await answer('Delete Blue Cafe', 'Cancel');
    await answer('Recalculate scores', 'Cancel');
    expect(api.to(`DELETE ${CRM}/leads/l1/form`)).toHaveLength(0);
    expect(api.to(`POST ${CRM}/leads/rescore`)).toHaveLength(0);

    // Toasts queue: read each one and close it so the next shows.
    const toast = async (text: string) => {
      const alert = (await screen.findByText(text)).closest('[role="alert"]') as HTMLElement;
      fireEvent.click(within(alert).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByText(text)).not.toBeInTheDocument());
    };
    await answer('Delete Blue Cafe', 'Delete');
    await toast('Someone else changed this lead.');
    await answer('Recalculate scores', 'Recalculate');
    await toast('A recalculation is already running.');

    api.set(`DELETE ${CRM}/leads/l1/form`, () => { throw 'offline'; });
    api.set(`POST ${CRM}/leads/rescore`, () => { throw 'offline'; });
    await answer('Delete Blue Cafe', 'Delete');
    await toast('Deleting failed');
    await answer('Recalculate scores', 'Recalculate');
    expect(await screen.findByText('The job could not start')).toBeInTheDocument();
  });

  it('exports every column, distance included, after a nearby search', async () => {
    let blob: Blob | null = null;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x'; }, revokeObjectURL: () => undefined }));
    mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`GET ${CRM}/places`]: { items: [{ name: 'Lucknow', lat: 26.85, lng: 80.95 }] },
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      [`GET ${CRM}/leads`]: (c: { query: URLSearchParams }) => (c.query.get('city') || c.query.get('lat') ? page(rows) : page([])),
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click(await screen.findByRole('button', { name: 'Nearby' }));
    const dialog = screen.getByRole('dialog', { name: 'Nearby leads' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Near a place' }));
    await pick('City', 'Lucknow', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('1.2 km · PIN', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText('30 km · AREA')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    for (const name of ['Platform', 'Category', 'Qualification', 'Verification', 'Followers', 'Members']) {
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name }));
    }
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /CSV: this page/ }));
    await waitFor(() => expect(blob).not.toBeNull());
    const csv = await blob!.text();
    const lines = csv.trim().split(/\r?\n/);
    expect(lines[0]).toContain('Distance');
    expect(lines[0]).toContain('Followers');
    expect(lines[1]).toContain('Blue Cafe');
    expect(lines[1]).toContain('Old Owner');
    expect(lines[1]).toContain('Instagram');
    expect(lines[1]).toContain('Cafe');
    expect(lines[1]).toContain('1.24');
    expect(lines[2]).toContain('Sam');
    expect(lines[3]).toContain('Green Cafe');
  });

  it('reads type, priority and platform options without the leads module in the definition', async () => {
    mockApi({ ...views, [`GET ${CRM}/settings/stages/all`]: stagesAnswer, [`POST ${CRM}/email-statuses`]: { statuses: {} }, [`GET ${CRM}/leads`]: page([rows[0]!]) });
    const bare = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') } as PortalDefinition;
    renderPage(<LeadsPage title="Leads" />, { session: member, definition: bare, path: BASE });
    expect(await screen.findByText('Blue Cafe')).toBeInTheDocument();
    expect(screen.getByText('high')).toBeInTheDocument();
  });
});

describe('Leads section routes, more', () => {
  it('shows the list for a path outside the section', async () => {
    mockApi({ ...views, [`GET ${CRM}/settings/stages/all`]: stagesAnswer, [`GET ${CRM}/leads`]: page([]) });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: '/o/acme/elsewhere' });
    expect(await screen.findByText('No leads yet.')).toBeInTheDocument();
  });

  it('cancels a new lead back to the list, and saves and continues into the edit form', async () => {
    const meta = {
      lead: null, stages: stages.map((s) => ({ ...s, allowed: true })), stagesByType: {}, groups: everyGroup, fields: [],
      options: { leadTypes: [{ value: 'business', label: 'Business' }], priorities: [{ value: 'medium', label: 'Medium' }], sources: [], platforms: [], lostReasons: [], collaborationTypes: [], communityTypes: [], meetupFrequencies: [] },
      cities: [], canManage: false,
    };
    const created = record({ name: 'Blue Cafe', category: 'Cafe', pipelineStage: 'new', priority: 'medium' }, { id: 'l5', version: 1 });
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`GET ${CRM}/leads`]: page([]),
      [`GET ${CRM}/leads/meta`]: meta,
      [`POST ${CRM}/leads`]: { status: 201, body: { lead: created } },
      [`GET ${CRM}/leads/l5/form`]: { ...meta, lead: created },
      [`PUT ${CRM}/leads/l5/form`]: { lead: { ...created, version: 2 } },
      [`GET ${CRM}/leads/l5/view`]: { status: 500, body: { error: 'View is down' } },
      [`GET ${CRM}/calls/active`]: { call: null },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/new` });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('No leads yet.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'New lead' })[0]!);
    fireEvent.change(await screen.findByLabelText(/Lead name/), { target: { value: 'Blue Cafe' } });
    await userEvent.type(screen.getByRole('combobox', { name: /Category/ }), 'Cafe');
    await userEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    expect(await screen.findByRole('heading', { name: 'Edit lead' })).toBeInTheDocument();
    await waitFor(() => expect(api.to(`GET ${CRM}/leads/l5/form`)).toHaveLength(1), { timeout: 5000 });
    // The saved form is swapped for the loaded one, so look again each time instead of keeping the first input found.
    await waitFor(() => expect(screen.getByDisplayValue('Blue Cafe')).toBeInTheDocument(), { timeout: 5000 });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('View is down')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/leads`)).toHaveLength(1);
  }, 15_000);

  it('saves an edited lead and opens its page, and the page edits again', async () => {
    const lead = record({ name: 'Blue Cafe', category: 'Cafe', pipelineStage: 'new', priority: 'medium' }, { id: 'l1', version: 3 });
    const meta = {
      lead, stages: stages.map((s) => ({ ...s, allowed: true })), stagesByType: {}, groups: everyGroup, fields: [],
      options: { leadTypes: [{ value: 'business', label: 'Business' }], priorities: [{ value: 'medium', label: 'Medium' }], sources: [], platforms: [], lostReasons: [], collaborationTypes: [], communityTypes: [], meetupFrequencies: [] },
      cities: [], canManage: false,
    };
    const view = {
      lead, contacts: [], profile: { handle: '', followers: null, engagementRate: null, niches: [], profileLinks: [], collaborationTypes: [], rateCard: '', communityType: '', members: null, meetupFrequency: '', communityLink: '', interests: [], partnershipInterests: [], socialLinks: [], services: [] },
      customValues: {}, groups: everyGroup, fields: [], stages: stages.map((s) => ({ ...s, allowed: true })), assignee: { email: 'sam@acme.com', name: 'Sam' },
      labels: { leadType: 'Business', priority: 'Medium', leadSource: '', platform: '', lostReason: '' }, photoUrl: null, quality: null, emailStatuses: {},
      history: [], variables: {}, counts: { contacts: 0, social: 0, services: 0, notes: 0, communications: 0 },
    };
    const api = mockApi({
      [`GET ${CRM}/leads/l1/form`]: meta,
      [`PUT ${CRM}/leads/l1/form`]: { lead: { ...lead, version: 4 } },
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
      [`GET ${CRM}/leads/l1/view`]: view,
      [`GET ${CRM}/calls/active`]: { call: null },
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/l1/edit` });
    expect(await screen.findByDisplayValue('Blue Cafe')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/leads/l1/form`)).toHaveLength(1));
    const edit = await screen.findByRole('button', { name: 'Edit' });
    await userEvent.click(edit);
    expect(await screen.findByRole('heading', { name: 'Edit lead' })).toBeInTheDocument();
  });
});
