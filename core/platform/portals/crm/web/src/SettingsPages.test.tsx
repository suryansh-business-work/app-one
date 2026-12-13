import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, record, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CustomField, Model, ModelsAnswer, QualityConfig, Stage } from './api.ts';
import { CustomFields } from './CustomFields.tsx';
import { EmailSettings } from './EmailSettings.tsx';
import { config, CRM, definition, M, member, owner, pick, stages } from './fixtures.ts';
import { LeadStages } from './LeadStages.tsx';
import { QualitySettings } from './QualitySettings.tsx';

// The editors are long forms; typing into them takes a few seconds with coverage on.
vi.setConfig({ testTimeout: 30_000 });

const offline = () => {
  throw 'offline';
};
const failed = { status: 500, body: { error: 'Something went wrong on our side. Try again.' } };

/** Picks `option` in the `index`-th select labelled `label`. */
async function pickNth(label: string, index: number, option: string, scope: HTMLElement = document.body) {
  await userEvent.click(within(scope).getAllByRole('combobox', { name: label })[index]!);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

/** The card whose title is `title`. */
const cardOf = (title: string) => screen.getByRole('heading', { name: title }).closest('.MuiPaper-root') as HTMLElement;

describe('Lead stages editor', () => {
  const answer = { stages, revision: 4, counts: { new: 2 }, canManage: true };

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/settings/stages`]: failed });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('orders, edits and adds stages, then saves them', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/stages`]: answer, [`PUT ${CRM}/settings/stages`]: { ...answer, moved: 0 } });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    expect(await screen.findByRole('button', { name: 'Move New up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move Lost down' })).toBeDisabled();
    expect(screen.getByText('2 leads')).toBeInTheDocument();
    expect(screen.getAllByText('0 leads')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Move New down' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Qualified up' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move Qualified down' }));
    await userEvent.type(screen.getAllByLabelText('Win probability %')[0]!, '30');
    await userEvent.clear(screen.getAllByLabelText('Win probability %')[0]!);
    await userEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    expect(screen.getByText('New stage')).toBeInTheDocument();
    expect(screen.getAllByText('New')).toHaveLength(2);
    await userEvent.type(screen.getAllByLabelText('Name')[5]!, 'Demo');
    await pickNth('Phase', 5, 'Marketing');
    await pickNth('Colour', 5, 'success');
    await userEvent.type(screen.getAllByLabelText('Win probability %')[5]!, '50');
    await userEvent.type(screen.getAllByLabelText('Target days')[5]!, '7');
    await userEvent.type(screen.getAllByLabelText('Description')[5]!, 'Shown the product');
    await userEvent.type(screen.getAllByLabelText('To move on (exit criteria)')[5]!, 'Booked a call');
    await pickNth('Outcome', 5, 'Won');
    expect(screen.getAllByLabelText('Win probability %')[5]).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${CRM}/settings/stages`)[0]?.body as { stages: Stage[]; reassign: Record<string, string> };
    expect(body.stages.map((s) => s.key)).toEqual(['contacted', 'new', 'qualified', 'converted', 'lost', '']);
    expect(body.stages[0]?.probability).toBeNull();
    expect(body.stages[5]).toEqual({
      key: '', name: 'Demo', description: 'Shown the product', exitCriteria: 'Booked a call', tone: 'success', phase: 'marketing', outcome: 'won', probability: 50, targetDays: 7,
    });
    expect(body.reassign).toEqual({});
  });

  it('points at a stage without a name', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/stages`]: answer });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    await userEvent.clear((await screen.findAllByLabelText('Name'))[0]!);
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Check the highlighted stages.')).toBeInTheDocument();
    expect(screen.getByText('Give the stage a name')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/settings/stages`)).toHaveLength(0);
  });

  it('shows why saving failed', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/stages`]: answer, [`PUT ${CRM}/settings/stages`]: { status: 409, body: { error: 'Someone else changed the stages.' } } });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Someone else changed the stages.')).toBeInTheDocument();
    api.set(`PUT ${CRM}/settings/stages`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Saving failed')).not.toBeInTheDocument();
  });
});

describe('Custom fields list', () => {
  const field = (over: Partial<CustomField>): CustomField => ({
    key: 'x', label: 'X', kind: 'text', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true, ...over,
  });
  const fields = [
    field({ key: 'seats', label: 'Seats', kind: 'number', required: true, leadTypes: ['business', 'gone'], active: false }),
    field({ key: 'vibe', label: 'Vibe', kind: 'select', options: [{ value: 'calm-1', label: 'Calm' }] }),
  ];
  const answer = { fields, revision: 2, leadTypes: [{ value: 'business', label: 'Business' }, { value: 'creator', label: 'Creator' }], canManage: true };

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/settings/fields`]: failed });
    renderPage(<CustomFields title="Custom fields" />, { session: owner, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('lists the fields, and edits one in place', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/fields`]: answer, [`PUT ${CRM}/settings/fields`]: { fields, revision: 3 } });
    renderPage(<CustomFields title="Custom fields" />, { session: owner, definition });
    const table = await screen.findByRole('table', { name: 'Custom fields' });
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Seats *');
    expect(rows[1]).toHaveTextContent('Business, gone');
    expect(within(rows[1]!).getByText('Off')).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('All');
    expect(within(rows[2]!).getByText('On')).toBeInTheDocument();
    await userEvent.click(within(rows[2]!).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Vibe' });
    expect(within(dialog).getByText('The kind cannot change once leads may hold values.')).toBeInTheDocument();
    const options = within(dialog).getByLabelText('Options, one per line');
    expect(options).toHaveValue('Calm');
    await userEvent.type(options, '{enter}Loud');
    await userEvent.type(within(dialog).getByLabelText('Hint (optional)'), 'How it feels');
    await userEvent.type(within(dialog).getByLabelText('Placeholder (optional)'), 'Pick one');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Business' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Creator' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Business' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Required' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'On' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${CRM}/settings/fields`)[0]?.body as { fields: CustomField[] };
    expect(body.fields[0]).toEqual(fields[0]);
    expect(body.fields[1]).toEqual({
      ...fields[1], options: [{ value: 'calm-1', label: 'Calm' }, { value: 'loud', label: 'Loud' }], hint: 'How it feels', placeholder: 'Pick one',
      leadTypes: ['creator'], required: true, active: false,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  it('closes the dialog without saving', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/fields`]: answer });
    renderPage(<CustomFields title="Custom fields" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add field' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`PUT ${CRM}/settings/fields`)).toHaveLength(0);
  });
});

describe('Lead quality score editor', () => {
  const published: Model = {
    id: 'q1', leadType: 'business', version: 1, status: 'published', changeNote: null, revision: 1, config,
    createdBy: null, publishedBy: 'owner@acme.com', publishedAt: '2026-12-01T10:00:00Z', updatedAt: null,
  };
  const draft: Model = { ...published, id: 'q2', version: 2, status: 'draft', revision: 5, changeNote: 'Tuning', publishedAt: null, publishedBy: null };
  const answer = (over: Partial<ModelsAnswer> = {}): ModelsAnswer => ({
    published, draft, versions: [published, { ...draft, id: 'q0', version: 0, status: 'archived', changeNote: 'First try' }],
    autoChecks: ['none', 'crm-uniqueness', 'has-phone', 'reverse-lookup'], canManage: true, ...over,
  });
  const valid = { issues: [], total: 100, config };

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/quality/business`]: failed });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('edits every part of the model and saves the draft', async () => {
    const api = mockApi({
      [`GET ${CRM}/quality/business`]: answer(),
      [`POST ${CRM}/quality/validate`]: valid,
      [`PUT ${CRM}/quality/business/draft`]: { draft },
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    expect(await screen.findByLabelText('What changed (optional)')).toHaveValue('Tuning');
    expect(within(screen.getByRole('list', { name: 'Versions' })).getByText('v0 · archived — First try')).toBeInTheDocument();

    const first = cardOf('Not already in the CRM');
    await userEvent.clear(within(first).getByLabelText('Name'));
    await userEvent.type(within(first).getByLabelText('Name'), 'Unique');
    await userEvent.clear(within(first).getByLabelText('Weightage'));
    await userEvent.type(within(first).getByLabelText('Guidance'), 'Search the CRM');
    await pick('Checked', 'reverse-lookup', first);
    await userEvent.click(within(first).getByRole('checkbox', { name: 'On' }));
    await userEvent.click(within(first).getByRole('checkbox', { name: 'Required to qualify' }));

    const contact = cardOf('Reachable contact');
    expect(within(contact).getAllByRole('combobox', { name: 'Checked' })[0]).toHaveAttribute('aria-disabled', 'true');
    await userEvent.type(within(contact).getByLabelText('Sub-criterion'), ' number');
    await userEvent.clear(within(contact).getByLabelText('Points'));
    await userEvent.type(within(contact).getByLabelText('Points'), '50');
    await pickNth('Checked', 1, 'Checked by hand', contact);
    await userEvent.click(within(contact).getByRole('checkbox', { name: 'Required' }));
    await userEvent.click(within(contact).getByRole('button', { name: 'Add sub-criterion' }));
    await userEvent.type(within(contact).getAllByLabelText('Sub-criterion')[1]!, 'Email');
    await userEvent.type(within(contact).getAllByLabelText('Points')[1]!, '10');
    await userEvent.click(within(contact).getAllByRole('button', { name: 'Remove' })[1]!);

    await userEvent.click(screen.getByRole('button', { name: 'Add criterion' }));
    const added = cardOf('New criterion');
    await userEvent.click(within(added).getByRole('button', { name: 'Remove' }));
    expect(screen.queryByRole('heading', { name: 'New criterion' })).not.toBeInTheDocument();

    const bands = cardOf('Bands and qualification');
    const min = within(bands).getByLabelText('Minimum score to qualify');
    await userEvent.clear(min);
    expect(min).toHaveValue(null);
    await userEvent.type(min, '55');
    await userEvent.clear(within(bands).getAllByLabelText('Label')[0]!);
    await userEvent.type(within(bands).getAllByLabelText('Label')[0]!, 'Fire');
    await userEvent.clear(within(bands).getAllByLabelText('From score')[0]!);
    await userEvent.type(within(bands).getAllByLabelText('From score')[0]!, '80');
    await pickNth('Colour', 1, 'Red', bands);
    await userEvent.click(within(bands).getAllByRole('button', { name: 'Remove' })[2]!);
    await userEvent.click(within(bands).getByRole('button', { name: 'Add band' }));
    expect(within(bands).getByText('Band')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${CRM}/quality/business/draft`)[0]?.body as { config: QualityConfig; revision: number; changeNote: string };
    expect(body.revision).toBe(5);
    expect(body.changeNote).toBe('Tuning');
    expect(body.config.criteria).toHaveLength(2);
    expect(body.config.criteria[0]).toMatchObject({ name: 'Unique', weightage: 0, guidance: 'Search the CRM', autoCheck: 'reverse-lookup', enabled: false, mandatory: false });
    expect(body.config.criteria[1]?.subCriteria).toEqual([{ key: '', name: 'Email', points: 10, mandatory: false, autoCheck: 'none', threshold: null, guidance: '' }]);
    expect(body.config.criteria[1]?.autoCheck).toBe('none');
    expect(body.config.minQualificationScore).toBe(55);
    expect(body.config.bands).toEqual([
      { key: 'hot', label: 'Fire', min: 80, tone: 'success' },
      { key: 'warm', label: 'Warm', min: 50, tone: 'error' },
      { key: '', label: '', min: 0, tone: 'warning' },
    ]);
  });

  it('edits a sub-criterion before it is saved', async () => {
    const api = mockApi({ [`GET ${CRM}/quality/business`]: answer(), [`POST ${CRM}/quality/validate`]: valid, [`PUT ${CRM}/quality/business/draft`]: { draft } });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    const contact = await waitFor(() => cardOf('Reachable contact'));
    await userEvent.clear(within(contact).getByLabelText('Sub-criterion'));
    await userEvent.type(within(contact).getByLabelText('Sub-criterion'), 'Mobile');
    await userEvent.clear(within(contact).getByLabelText('Points'));
    await userEvent.click(within(contact).getByRole('checkbox', { name: 'Required' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${CRM}/quality/business/draft`)[0]?.body as { config: QualityConfig };
    expect(body.config.criteria[1]?.subCriteria[0]).toMatchObject({ name: 'Mobile', points: 0, mandatory: true, autoCheck: 'has-phone' });
  });

  it('shows each validator issue next to its field', async () => {
    mockApi({
      [`GET ${CRM}/quality/business`]: answer({ draft: null }),
      [`POST ${CRM}/quality/validate`]: { total: 100, config, issues: [
        { path: 'criteria.0.name', code: 'name', message: 'Name the criterion.', amount: null },
        { path: 'criteria.1.subCriteria.0.points', code: 'points', message: 'Points are too high.', amount: 70 },
        { path: 'criteria.1.subCriteria', code: 'sub_total', message: 'Sub-criteria points must add up to the weightage.', amount: 60 },
        { path: 'minQualificationScore', code: 'min', message: 'At most 100.', amount: 120 },
        { path: 'bands', code: 'bands', message: 'Bands must start at 0.', amount: null },
      ] },
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    expect(await screen.findByText('Before publishing:')).toBeInTheDocument();
    expect(screen.getAllByText('Name the criterion.')).toHaveLength(2);
    expect(screen.getAllByText('Points are too high.')).toHaveLength(2);
    expect(screen.getAllByText('Sub-criteria points must add up to the weightage.')).toHaveLength(2);
    expect(screen.getAllByText('At most 100.')).toHaveLength(2);
    expect(screen.getAllByText('Bands must start at 0.')).toHaveLength(2);
    expect(screen.getByText('Save a draft first, then publish it. Publishing saves your latest edits too.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish draft' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Discard draft' })).not.toBeInTheDocument();
  });

  it('discards the draft, and shows why an action failed', async () => {
    const api = mockApi({
      [`GET ${CRM}/quality/business`]: answer(),
      [`POST ${CRM}/quality/validate`]: valid,
      [`DELETE ${CRM}/quality/business/draft`]: { status: 204 },
      [`PUT ${CRM}/quality/business/draft`]: { status: 409, body: { error: 'The draft changed since you opened it.' } },
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Discard draft' }));
    expect(await screen.findByText('Draft discarded.')).toBeInTheDocument();
    expect(api.to(`DELETE ${CRM}/quality/business/draft`)).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('The draft changed since you opened it.')).toBeInTheDocument();
    api.set(`PUT ${CRM}/quality/business/draft`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('closes the publish dialog without publishing', async () => {
    const api = mockApi({ [`GET ${CRM}/quality/business`]: answer(), [`POST ${CRM}/quality/validate`]: valid });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish draft' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Publish draft' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${CRM}/quality/business/publish`)).toHaveLength(0);
  });

  it('loads the model of another lead type, and shows no issues when the check cannot run', async () => {
    const api = mockApi({
      [`GET ${CRM}/quality/business`]: answer(),
      [`GET ${CRM}/quality/creator`]: answer({ draft: null, published: { ...published, leadType: 'creator', version: 3 } }),
      [`POST ${CRM}/quality/validate`]: failed,
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: member, definition });
    expect(await screen.findByText('Published v1')).toBeInTheDocument();
    await pick('Lead type', 'Creator');
    expect(await screen.findByText('Published v3')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`POST ${CRM}/quality/validate`).length).toBeGreaterThan(0));
    expect(screen.queryByText('Before publishing:')).not.toBeInTheDocument();
  });

  it('scores business leads when the definition lists no lead types', async () => {
    const noTypes: PortalDefinition = { ...definition, modules: definition.modules.filter((m) => m.id !== 'leads') };
    const api = mockApi({ [`GET ${CRM}/quality/business`]: answer(), [`POST ${CRM}/quality/validate`]: valid });
    renderPage(<QualitySettings title="Lead quality score" />, { session: member, definition: noTypes });
    expect(await screen.findByText('Published v1')).toBeInTheDocument();
    expect(api.to(`GET ${CRM}/quality/business`)).toHaveLength(1);
  });

  it('keeps the latest check when an older one answers late', async () => {
    mockApi({
      [`GET ${CRM}/quality/business`]: answer({ canManage: true }),
      [`POST ${CRM}/quality/validate`]: ({ body }: ApiCall) => {
        const total = (body as { config: QualityConfig }).config.criteria.reduce((t, c) => t + c.weightage, 0);
        return { total, config, issues: total === 100 ? [] : [{ path: 'criteria', code: 'weightage_total', message: `Weightages add up to ${total}.`, amount: total }] };
      },
    });
    const answered = globalThis.fetch;
    const held: Array<() => void> = [];
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      if (input.endsWith('/quality/validate') && held.length === 0) {
        return new Promise((resolve) => { held.push(() => resolve(answered(input, init))); });
      }
      return answered(input, init);
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    await waitFor(() => expect(held).toHaveLength(1));
    const weights = screen.getAllByLabelText('Weightage');
    await userEvent.clear(weights[0]!);
    await userEvent.type(weights[0]!, '30');
    expect(await screen.findByText('Weightages add up to 90.')).toBeInTheDocument();
    held[0]!();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText('Weightages add up to 90.')).toBeInTheDocument();
  });
});

describe('Email settings page', () => {
  const settings = { settings: { fromName: 'Acme', replyTo: '', signature: '', footer: '' }, revision: 1, variables: ['first_name'], canManage: true };
  const templates = { items: [record({ name: 'Intro', subject: 'Hi', body: 'Hello' }, { id: 't1' })], total: 1 };

  it('shows a failed load', async () => {
    mockApi({ [`GET ${CRM}/settings/email`]: failed, [`GET ${M}/email-templates`]: templates });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });

  it('shows why saving failed', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/email`]: settings, [`GET ${M}/email-templates`]: templates, [`PUT ${CRM}/settings/email`]: { status: 409, body: { error: 'Someone else saved first.' } } });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await userEvent.type(await screen.findByLabelText('Footer'), 'Acme, Pune');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Someone else saved first.')).toBeInTheDocument();
    api.set(`PUT ${CRM}/settings/email`, offline);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Saving failed')).not.toBeInTheDocument();
  });

  it('previews a template, shows why a preview failed, and clears it', async () => {
    const api = mockApi({
      [`GET ${CRM}/settings/email`]: settings,
      [`GET ${M}/email-templates`]: templates,
      [`POST ${CRM}/templates/render`]: { status: 422, body: { error: 'The template has an unclosed placeholder.' } },
    });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await screen.findByLabelText('Sender name');
    await pick('Template', 'Intro');
    expect(await screen.findByText('The template has an unclosed placeholder.')).toBeInTheDocument();
    api.set(`POST ${CRM}/templates/render`, offline);
    await pick('Template', 'Pick a template');
    await pick('Template', 'Intro');
    expect(await screen.findByText('The preview failed')).toBeInTheDocument();
    api.set(`POST ${CRM}/templates/render`, { subject: 'Hi Asha', body: 'Hello', placeholders: [], unknown: [], variables: {} });
    await pick('Template', 'Pick a template');
    await pick('Template', 'Intro');
    const preview = await screen.findByLabelText('Email preview');
    expect(within(preview).getByText('Hi Asha')).toBeInTheDocument();
    expect(screen.queryByText(/Unknown placeholders/)).not.toBeInTheDocument();
    expect((api.to(`POST ${CRM}/templates/render`).at(-1)?.body as { values: Record<string, string> }).values.sender_name).toBe('Acme');
    await pick('Template', 'Pick a template');
    expect(screen.queryByLabelText('Email preview')).not.toBeInTheDocument();
  });

  it('offers no templates when they cannot load', async () => {
    mockApi({ [`GET ${CRM}/settings/email`]: settings, [`GET ${M}/email-templates`]: failed });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('combobox', { name: 'Template' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Pick a template']);
  });
});
