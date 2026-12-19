import { FormScope, useSchemaForm } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomField } from '../api.ts';
import { CRM, definition, member, pick, stages, everyGroup } from '../fixtures.ts';
import type { FormMeta, LeadPage, LeadRow } from './api.ts';
import { DynamicFieldsRenderer, DynamicValuesView, shownValue, valueText } from './DynamicFields.tsx';
import { blankLead, formOf, leadSchema } from './model.ts';
import { LeadsPage, routeOf } from './LeadsPage.tsx';
import { firstMobile } from './LeadList.tsx';
import { resultText } from './Nearby.tsx';

vi.setConfig({ testTimeout: 30_000 });

const BASE = '/o/acme/leads';
const views = { 'GET /api/o/acme/views/crm-leads': { items: [] }, 'GET /api/o/acme/jobs': { items: [], total: 0, page: 1, pageSize: 20 } };

const row = (over: Partial<LeadRow> & { values?: Record<string, unknown> } = {}): LeadRow => ({
  id: 'l1', version: 2, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', isDuplicate: false, assigneeName: 'Sam', quality: null, distanceKm: null, geoPrecision: null,
  ...over,
  values: { name: 'Blue Cafe', leadType: 'business', city: 'Lucknow', pipelineStage: 'new', priority: 'medium', email: 'hello@blue.in', contacts: JSON.stringify([{ phone: '+91 98765 43210' }]), ...over.values },
});
const page = (items: LeadRow[], extra: Partial<LeadPage> = {}): LeadPage => ({ items, total: items.length, page: 1, pageSize: 25, unlocated: null, lowQuality: 50, ...extra });
const stagesAnswer = { stages };

const seats: CustomField = { key: 'seats', label: 'Seats', kind: 'number', options: [], optionList: '', multi: false, placeholder: '', defaultValue: '20', hint: 'Indoor seats', leadTypes: [], required: false, active: true };
const meta = (over: Partial<FormMeta> = {}): FormMeta => ({
  lead: null,
  stages: stages.map((s, i) => ({ ...s, allowed: i >= 0 })),
  stagesByType: {},
  groups: everyGroup, fields: [seats],
  options: {
    leadTypes: [{ value: 'business', label: 'Business' }, { value: 'creator', label: 'Creator' }], priorities: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }],
    sources: [{ value: 'website', label: 'Website' }], platforms: [{ value: 'instagram', label: 'Instagram' }], lostReasons: [], collaborationTypes: [{ value: 'Paid', label: 'Paid' }],
    communityTypes: [{ value: 'Book club', label: 'Book club' }], meetupFrequencies: [{ value: 'Weekly', label: 'Weekly' }],
  },
  cities: ['Lucknow', 'Pune'],
  canManage: false,
  ...over,
});

afterEach(() => vi.useRealTimers());

describe('Leads section routes', () => {
  it('maps paths to pages', () => {
    expect(routeOf('')).toEqual({ page: 'list' });
    expect(routeOf('/new')).toEqual({ page: 'new' });
    expect(routeOf('/l1')).toEqual({ page: 'view', id: 'l1' });
    expect(routeOf('/l1/edit')).toEqual({ page: 'edit', id: 'l1' });
    expect(routeOf('/l1/what/now')).toEqual({ page: 'missing' });
  });

  it('shows not found for an unknown address and goes back', async () => {
    mockApi({ ...views, [`GET ${CRM}/settings/stages/all`]: stagesAnswer, [`GET ${CRM}/leads`]: page([]) });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/l1/x/y` });
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to leads' }));
    expect(await screen.findByRole('heading', { name: 'Leads' })).toBeInTheDocument();
  });

  it('reads helpers for rows and nearby results', () => {
    expect(firstMobile(row())).toBe('+91 98765 43210');
    expect(firstMobile(row({ values: { contacts: '{bad', phone: '123' } }))).toBe('123');
    expect(resultText(0, null, 5)).toBe('No leads within 5 km.');
    expect(resultText(1, 1, 2)).toBe('1 lead within 2 km. 1 lead has no location.');
    expect(resultText(3, 4, 10)).toBe('3 leads within 10 km. 4 leads have no location.');
  });
});

describe('Leads table', () => {
  it('lists leads with duplicates, scores and low-quality rows, and searches on the server', async () => {
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`POST ${CRM}/email-statuses`]: { statuses: { 'hello@blue.in': { status: 'verified' } } },
      [`GET ${CRM}/leads`]: page([
        row({ isDuplicate: true, quality: { score: 30, maxScore: 100, classification: 'cold', classificationLabel: 'Cold', qualification: 'not-qualified', verification: 'unverified', failedGates: [], factors: [{ label: 'Contact', points: 10, max: 30 }] } }),
        row({ id: 'l2', values: { name: 'Red Cafe', email: '' } }),
      ]),
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    expect(await screen.findByText('Blue Cafe')).toBeInTheDocument();
    expect(screen.getByText('Duplicate')).toBeInTheDocument();
    expect(screen.getAllByText('+91 98765 43210').length).toBeGreaterThan(0);
    expect(screen.getByText('Not qualified')).toBeInTheDocument();
    expect(screen.getByText('Not scored')).toBeInTheDocument();
    const first = api.to(`GET ${CRM}/leads`)[0]!;
    expect(first.query.get('sort')).toBe('nextFollowUp');
    expect(first.query.get('dir')).toBe('asc');
    await userEvent.click(screen.getByRole('button', { name: 'Quality of Blue Cafe details' }));
    expect(await screen.findByText('Contact')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open quality tab' })).toBeInTheDocument();
  });

  it('deletes a lead after asking, then reloads', async () => {
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      [`GET ${CRM}/leads`]: page([row()]),
      [`DELETE ${CRM}/leads/l1/form`]: { status: 204 },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Blue Cafe' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Delete this lead?')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(`DELETE ${CRM}/leads/l1/form`)).toHaveLength(1));
    expect(api.to(`DELETE ${CRM}/leads/l1/form`)[0]!.query.get('version')).toBe('2');
    expect(await screen.findByText('Lead deleted')).toBeInTheDocument();
  });

  it('starts recalculating every score after asking', async () => {
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`GET ${CRM}/leads`]: page([]),
      [`POST ${CRM}/leads/rescore`]: { id: 'j1', kind: 'lead-rescore', status: 'running' },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    expect(await screen.findByText('No leads yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Recalculate scores' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Recalculate' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/leads/rescore`)).toHaveLength(1));
    expect(await screen.findByText('Recalculating scores. Follow it in Background jobs.')).toBeInTheDocument();
  });

  it('finds leads near a city and clears the search', async () => {
    const api = mockApi({
      ...views,
      [`GET ${CRM}/settings/stages/all`]: stagesAnswer,
      [`GET ${CRM}/places`]: { items: [{ name: 'Lucknow', lat: 26.85, lng: 80.95 }] },
      [`POST ${CRM}/email-statuses`]: { statuses: {} },
      [`GET ${CRM}/leads`]: (c: { query: URLSearchParams }) => (c.query.get('city') || c.query.get('lat') ? page([row({ distanceKm: 2.34, geoPrecision: 'city' })], { unlocated: 2 }) : page([])),
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click(await screen.findByRole('button', { name: 'Nearby' }));
    const dialog = screen.getByRole('dialog', { name: 'Nearby leads' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Near a place' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Search' }));
    expect(within(dialog).getByText('Pick a city')).toBeInTheDocument();
    await pick('City', 'Lucknow', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Looking for leads nearby…')).toBeInTheDocument();
    expect(await screen.findByText('Within 5 km of Lucknow', {}, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByText('1 lead within 5 km. 2 leads have no location.')).toBeInTheDocument();
    expect(screen.getByText(/2\.3 km/)).toBeInTheDocument();
    const near = api.to(`GET ${CRM}/leads`).at(-1)!;
    expect(near.query.get('radiusKm')).toBe('5');
    expect(near.query.get('city')).toBe('Lucknow');
    expect(near.query.get('sort')).toBe('distanceKm');
    fireEvent.click(within(screen.getByText('Within 5 km of Lucknow').closest('.MuiChip-root') as HTMLElement).getByTestId('CancelIcon'));
    await waitFor(() => expect(screen.queryByText('Within 5 km of Lucknow')).not.toBeInTheDocument());
  });

  it('says when the browser cannot share its location', async () => {
    mockApi({ ...views, [`GET ${CRM}/settings/stages/all`]: stagesAnswer, [`GET ${CRM}/places`]: { items: [] }, [`GET ${CRM}/leads`]: page([]) });
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (_ok: unknown, fail: (e: { code: number }) => void) => fail({ code: 1 }) } });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: BASE });
    await userEvent.click(await screen.findByRole('button', { name: 'Nearby' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Allow location access to find leads near you.', {}, { timeout: 4000 })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('Lead form', () => {
  it('creates a lead, checking fields as you type and showing an error summary', async () => {
    const api = mockApi({
      [`GET ${CRM}/leads/meta`]: meta(),
      [`POST ${CRM}/leads/duplicates`]: { items: [{ id: 'l9', name: 'Old Cafe', leadType: 'business', typeLabel: 'Business', matched: 'phone', value: '+91 98765 43210', field: 'contacts.0.phone' }] },
      [`POST ${CRM}/leads`]: { status: 201, body: { lead: record({ name: 'Blue Cafe' }, { id: 'l5' }) } },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/new` });
    expect(await screen.findByRole('heading', { name: 'New lead' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Lead name is required')).not.toHaveLength(0);
    expect(screen.getAllByText('Category is required')).not.toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/Lead name/), 'Blue Cafe');
    await userEvent.type(screen.getByRole('combobox', { name: /Category/ }), 'Cafe');
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText('Primary Contact')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Mobile' }), '98765 43210');
    expect(await screen.findByText('Possible duplicates', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Old Cafe' })).toHaveAttribute('href', `${BASE}/l9`);
    expect(screen.getByLabelText('Seats')).toHaveValue(20);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`POST ${CRM}/leads`)).toHaveLength(1));
    const sent = (api.to(`POST ${CRM}/leads`)[0]!.body as { values: { name: string; contacts: Array<{ phone: string }>; pipelineStage: string; priority: string } }).values;
    expect(sent.name).toBe('Blue Cafe');
    expect((sent as { category?: string }).category).toBe('Cafe');
    expect(sent.contacts[0]!.phone).toBe('+91 98765 43210');
    expect(sent.pipelineStage).toBe('new');
    expect(sent.priority).toBe('medium');
    expect(await screen.findByText('Lead created')).toBeInTheDocument();
  });

  it('adds contacts, links and services, and puts server errors on their fields', async () => {
    mockApi({
      [`GET ${CRM}/leads/meta`]: meta(),
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
      [`POST ${CRM}/leads`]: { status: 422, body: { error: 'This number is already on Old Cafe', fields: { 'contacts.0.phone': 'This number is already on Old Cafe' } } },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/new` });
    await userEvent.type(await screen.findByLabelText(/Lead name/), 'Blue Cafe');
    await userEvent.type(screen.getByRole('combobox', { name: /Category/ }), 'Cafe');
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add Another Contact' }));
    expect(screen.getByText('Contact 2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add link' }));
    await userEvent.type(screen.getAllByLabelText('Name').at(-1)!, 'Blog');
    expect(screen.queryByText('Add the link for this name')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Add the link for this name')).not.toHaveLength(0);
    await userEvent.type(screen.getByLabelText('URL'), 'https://blue.in/blog');
    await userEvent.click(screen.getByRole('button', { name: 'Add service' }));
    await pick('Service', 'Other');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Enter a custom service name')).not.toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Custom service name'), 'Pottery');
    await userEvent.type(screen.getAllByRole('textbox', { name: 'Mobile' })[0]!, '98765 43210');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('This number is already on Old Cafe')).not.toHaveLength(0);
  });

  it('edits a lead with earlier stages disabled and saves with its version', async () => {
    const lead = record({ name: 'Blue Cafe', leadType: 'business', category: 'Cafe', pipelineStage: 'qualified', priority: 'high', contacts: JSON.stringify([{ name: 'Asha', role: '', phone: '+91 98765 43210', whatsapp: '', email: '' }]), owner: 'Old Owner' }, { id: 'l1', version: 4 });
    const api = mockApi({
      [`GET ${CRM}/leads/l1/form`]: meta({ lead, stages: stages.map((s, i) => ({ ...s, allowed: i >= 2 })) }),
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
      [`PUT ${CRM}/leads/l1/form`]: { lead: { ...lead, version: 5 } },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/l1/edit` });
    expect(await screen.findByDisplayValue('Blue Cafe')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByText(/Old Owner/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /Status/ }));
    expect(await screen.findByRole('option', { name: 'New' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(screen.getByRole('option', { name: 'Won' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/leads/l1/form`)).toHaveLength(1));
    const body = api.to(`PUT ${CRM}/leads/l1/form`)[0]!.body as { version: number; values: { pipelineStage: string } };
    expect(body.version).toBe(4);
    expect(body.values.pipelineStage).toBe('converted');
    expect(await screen.findByText('Lead updated')).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/leads/meta`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/new` });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });
});

/** The fields inside a form; `seen` is what it holds. */
let seen: Record<string, unknown> = {};
function Fields({ fields, values, wrong }: Readonly<{ fields: CustomField[]; values: Record<string, unknown>; wrong?: string }>) {
  const form = useSchemaForm(leadSchema(), { defaultValues: formOf({ ...blankLead(), customValues: values }) });
  seen = form.watch('custom');
  return (
    <FormScope value={form}>
      <DynamicFieldsRenderer fields={fields} leadType="business" />
      {wrong && <button type="button" onClick={() => form.setError('custom.seats', { message: wrong })}>Refuse</button>}
    </FormScope>
  );
}

describe('Dynamic fields on a lead', () => {
  const fields: CustomField[] = [
    seats,
    { ...seats, key: 'vibe', label: 'Vibe', kind: 'select', multi: true, defaultValue: 'calm', options: [{ value: 'calm', label: 'Calm' }, { value: 'loud', label: 'Loud' }] },
    { ...seats, key: 'pets', label: 'Pets allowed', kind: 'boolean', defaultValue: '' },
    { ...seats, key: 'opened', label: 'Opened', kind: 'date', defaultValue: '' },
    { ...seats, key: 'about', label: 'About', kind: 'textarea', defaultValue: '' },
    { ...seats, key: 'code', label: 'Code', kind: 'text', defaultValue: '', leadTypes: ['creator'] },
  ];

  it('shows defaults until changed and sends the new values', async () => {
    renderPage(<Fields fields={fields} values={{}} wrong="Enter a number" />);
    await userEvent.click(screen.getByRole('button', { name: 'Refuse' }));
    expect(screen.getByLabelText('Seats')).toHaveValue(20);
    expect(screen.getByText('Enter a number')).toBeInTheDocument();
    expect(screen.getByText('Calm')).toBeInTheDocument();
    expect(screen.queryByLabelText('Code')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pets allowed' }));
    expect(seen).toMatchObject({ pets: true });
    fireEvent.change(screen.getByLabelText('Opened'), { target: { value: '2026-01-02' } });
    expect(seen).toMatchObject({ opened: '2026-01-02' });
    await userEvent.type(screen.getByLabelText('About'), 'x');
    expect(seen).toMatchObject({ about: 'x' });
    fireEvent.change(screen.getByLabelText('Seats'), { target: { value: '' } });
    expect(seen).toMatchObject({ seats: null });
  });

  it('says when a type has no fields, and reads values', () => {
    renderPage(<DynamicFieldsRenderer fields={[]} leadType="business" />);
    expect(screen.getByText('No dynamic fields for this lead type.')).toBeInTheDocument();
    expect(shownValue(fields[2]!)).toBe(false);
    expect(shownValue({ ...fields[2]!, defaultValue: 'true' })).toBe(true);
    expect(shownValue(fields[1]!)).toEqual(['calm']);
    expect(shownValue({ ...fields[1]!, defaultValue: '' })).toEqual([]);
    expect(valueText(fields[2]!, true)).toBe('Yes');
    expect(valueText(fields[2]!, false)).toBe('No');
    expect(valueText(fields[1]!, ['calm', 'odd'])).toBe('Calm, odd');
    expect(valueText(fields[0]!, null)).toBe('');
  });

  it('lists the values on the lead page, multi-selects as chips', () => {
    renderPage(<DynamicValuesView fields={fields} values={{ seats: 40, vibe: ['loud'], pets: false }} />);
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('Loud')).toBeInTheDocument();
    expect(screen.getByText('No')).toBeInTheDocument();
  });

  it('shows an empty state without values', () => {
    renderPage(<DynamicValuesView fields={fields} values={{}} />);
    expect(screen.getByText('No dynamic field values yet.')).toBeInTheDocument();
  });
});
