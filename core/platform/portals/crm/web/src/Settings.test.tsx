import { mockApi, record, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { ModelsAnswer, StagesAnswer } from './api.ts';
import { CustomFields, optionsOf } from './CustomFields.tsx';
import { EmailSettings } from './EmailSettings.tsx';
import { config, CRM, definition, M, member, owner, pick, stages } from './fixtures.ts';
import { LeadStages, removedWithLeads } from './LeadStages.tsx';
import { QualitySettings, weightTotal } from './QualitySettings.tsx';

const stagesAnswer = (canManage: boolean): StagesAnswer => ({ stages, revision: 4, counts: { new: 2, contacted: 3 }, canManage });

describe('Lead stages', () => {
  it('is read-only for members', async () => {
    mockApi({ [`GET ${CRM}/settings/stages`]: stagesAnswer(false) });
    renderPage(<LeadStages title="Lead stages" />, { session: member, definition });
    expect(await screen.findByText('Only owners and admins can change the stages.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save stages' })).not.toBeInTheDocument();
    expect(screen.getAllByLabelText('Name')[0]).toBeDisabled();
  });

  it('finds removed stages that still hold leads', () => {
    expect(removedWithLeads(stages, stages.filter((s) => s.key !== 'contacted'), { contacted: 3, qualified: 0 }).map((s) => s.key)).toEqual(['contacted']);
    expect(removedWithLeads(stages, stages.filter((s) => s.key !== 'qualified'), { contacted: 3 })).toEqual([]);
  });

  it('asks where the leads of a removed stage go, then saves with the move', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/stages`]: stagesAnswer(true), [`PUT ${CRM}/settings/stages`]: { ...stagesAnswer(true), moved: 3 } });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Remove' }))[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Pick where the 3 leads in “Contacted” go.')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/settings/stages`)).toHaveLength(0);
    await pick('3 leads in “Contacted” move to', 'Qualified');
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Saved. 3 leads moved.')).toBeInTheDocument();
    const body = api.to(`PUT ${CRM}/settings/stages`)[0]?.body as { stages: Array<{ key: string }>; revision: number; reassign: Record<string, string> };
    expect(body.stages.map((s) => s.key)).toEqual(['new', 'qualified', 'converted', 'lost']);
    expect(body.revision).toBe(4);
    expect(body.reassign).toEqual({ contacted: 'qualified' });
  });

  it('checks names and keeps a won and a lost stage', async () => {
    mockApi({ [`GET ${CRM}/settings/stages`]: { ...stagesAnswer(true), counts: {} } });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    const names = await screen.findAllByLabelText('Name');
    await userEvent.clear(names[1]!);
    await userEvent.type(names[1]!, 'new');
    await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[3]!);
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    expect(await screen.findByText('Two stages cannot share a name')).toBeInTheDocument();
    expect(screen.getByText('Add at least one won stage')).toBeInTheDocument();
  });
});

describe('Custom fields', () => {
  const answer = (canManage: boolean) => ({ fields: [], revision: 2, leadTypes: [{ value: 'business', label: 'Business' }, { value: 'creator', label: 'Creator' }], canManage });

  it('turns option lines into options, keeping existing values', () => {
    expect(optionsOf('Calm\n\n Loud Music ', [{ value: 'calm-1', label: 'Calm' }])).toEqual([{ value: 'calm-1', label: 'Calm' }, { value: 'loud-music', label: 'Loud Music' }]);
  });

  it('lets only owners add fields', async () => {
    mockApi({ [`GET ${CRM}/settings/fields`]: answer(false) });
    renderPage(<CustomFields title="Custom fields" />, { session: member, definition });
    expect(await screen.findByText('No custom fields yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add field' })).not.toBeInTheDocument();
  });

  it('checks a select field and saves the whole list', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/fields`]: answer(true), [`PUT ${CRM}/settings/fields`]: { fields: [], revision: 3 } });
    renderPage(<CustomFields title="Custom fields" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add field' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Label'), '!!');
    await pick('Kind', 'Select', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Label must contain letters or numbers.')).toBeInTheDocument();
    expect(within(dialog).getByText('Add at least one option for a Select field.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Label'));
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Vibe');
    await userEvent.type(within(dialog).getByLabelText('Options, one per line'), 'Calm{enter}Loud');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Creator' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/settings/fields`)[0]?.body).toEqual({ revision: 2, fields: [{
      key: '', label: 'Vibe', kind: 'select', options: [{ value: 'calm', label: 'Calm' }, { value: 'loud', label: 'Loud' }], multi: false,
      placeholder: '', defaultValue: '', hint: '', leadTypes: ['creator'], required: false, active: true,
    }] });
  });

  it('shows the server field errors on the form', async () => {
    mockApi({ [`GET ${CRM}/settings/fields`]: answer(true), [`PUT ${CRM}/settings/fields`]: { status: 422, body: { error: 'Field 1 already uses the key "vibe".', fields: { '0.label': 'Field 1 already uses the key "vibe".' } } } });
    renderPage(<CustomFields title="Custom fields" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add field' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Label'), 'Vibe');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findAllByText('Field 1 already uses the key "vibe".')).toHaveLength(2);
  });
});

describe('Lead quality score settings', () => {
  const published = { id: 'q1', leadType: 'business', version: 1, status: 'published' as const, changeNote: null, revision: 1, config, createdBy: null, publishedBy: 'owner@acme.com', publishedAt: '2026-12-01T10:00:00Z', updatedAt: null };
  const answer = (canManage: boolean, draft = false): ModelsAnswer => ({
    published, draft: draft ? { ...published, id: 'q2', version: 2, status: 'draft', revision: 5, publishedAt: null, publishedBy: null } : null,
    versions: [published], autoChecks: ['none', 'crm-uniqueness', 'has-phone'], canManage,
  });

  it('adds up the weightage of criteria that are on', () => {
    expect(weightTotal(config)).toBe(100);
    expect(weightTotal({ ...config, criteria: config.criteria.map((c, i) => ({ ...c, enabled: i === 0 })) })).toBe(40);
  });

  it('is read-only for members', async () => {
    mockApi({ [`GET ${CRM}/quality/business`]: answer(false), [`POST ${CRM}/quality/validate`]: { issues: [], total: 100, config } });
    renderPage(<QualitySettings title="Lead quality score" />, { session: member, definition });
    expect(await screen.findByText('Only owners and admins can change the scoring model.')).toBeInTheDocument();
    expect(screen.getByLabelText('Weightage total')).toHaveTextContent('Weightage 100 / 100');
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  });

  it('shows the validator issues and saves a draft', async () => {
    const api = mockApi({
      [`GET ${CRM}/quality/business`]: answer(true),
      [`POST ${CRM}/quality/validate`]: ({ body }: ApiCall) => {
        const c = (body as { config: typeof config }).config;
        const total = c.criteria.reduce((t, x) => t + x.weightage, 0);
        return { issues: total === 100 ? [] : [{ path: 'criteria', code: 'weightage_total', message: `Weightages add up to ${total}; they must add up to 100.`, amount: total }], total, config: c };
      },
      [`PUT ${CRM}/quality/business/draft`]: { draft: answer(true, true).draft },
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    const weights = await screen.findAllByLabelText('Weightage');
    await userEvent.clear(weights[0]!);
    await userEvent.type(weights[0]!, '30');
    expect(await screen.findByText('Weightages add up to 90; they must add up to 100.')).toBeInTheDocument();
    expect(screen.getByLabelText('Weightage total')).toHaveTextContent('Weightage 90 / 100');
    await userEvent.type(screen.getByLabelText('What changed (optional)'), 'Less on duplicates');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    const body = api.to(`PUT ${CRM}/quality/business/draft`)[0]?.body as { config: typeof config; changeNote: string };
    expect(body.config.criteria[0]?.weightage).toBe(30);
    expect(body.changeNote).toBe('Less on duplicates');
  });

  it('publishes the latest edits of the draft', async () => {
    const api = mockApi({
      [`GET ${CRM}/quality/business`]: answer(true, true),
      [`POST ${CRM}/quality/validate`]: { issues: [], total: 100, config },
      [`PUT ${CRM}/quality/business/draft`]: { draft: { ...answer(true, true).draft, revision: 6 } },
      [`POST ${CRM}/quality/business/publish`]: { published: { ...published, version: 2 }, rescored: 7 },
    });
    renderPage(<QualitySettings title="Lead quality score" />, { session: owner, definition });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish draft' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Publish draft' }));
    const dialog = screen.getByRole('dialog', { name: 'Publish version 2?' });
    expect(within(dialog).getByText(/Every business lead is scored again/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('Published. 7 leads scored again.')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/quality/business/draft`)[0]?.body).toMatchObject({ revision: 5 });
    expect(api.to(`POST ${CRM}/quality/business/publish`)[0]?.body).toEqual({ revision: 6 });
  });
});

describe('Email settings', () => {
  const answer = (canManage: boolean) => ({ settings: { fromName: 'Acme', replyTo: '', signature: '', footer: '' }, revision: 1, variables: ['first_name', 'company'], canManage });
  const templates = { items: [record({ name: 'Intro', subject: 'Hi {{first_name}}', body: 'From {{ company }} {{oops}}' }, { id: 't1' })], total: 1 };

  it('checks the reply-to address and saves', async () => {
    const api = mockApi({ [`GET ${CRM}/settings/email`]: answer(true), [`GET ${M}/email-templates`]: templates, [`PUT ${CRM}/settings/email`]: { settings: {}, revision: 2 } });
    renderPage(<EmailSettings title="Email" />, { session: owner, definition });
    await userEvent.type(await screen.findByLabelText('Reply-to email'), 'sales@');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Enter a valid email')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Reply-to email'), 'acme.com');
    await userEvent.type(screen.getByLabelText('Signature'), 'Team Acme');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${CRM}/settings/email`)[0]?.body).toEqual({ fromName: 'Acme', replyTo: 'sales@acme.com', signature: 'Team Acme', footer: '', revision: 1 });
  });

  it('previews a template with sample values and flags unknown placeholders', async () => {
    const api = mockApi({
      [`GET ${CRM}/settings/email`]: answer(false),
      [`GET ${M}/email-templates`]: templates,
      [`POST ${CRM}/templates/render`]: { subject: 'Hi Asha', body: 'From Blue Cafe', placeholders: ['first_name', 'company', 'oops'], unknown: ['oops'], variables: {} },
    });
    renderPage(<EmailSettings title="Email" />, { session: member, definition });
    expect(await screen.findByText('Only owners and admins can change email settings.')).toBeInTheDocument();
    expect(screen.getByLabelText('Sender name')).toBeDisabled();
    await pick('Template', 'Intro');
    expect(await screen.findByText('Unknown placeholders: oops')).toBeInTheDocument();
    expect((api.to(`POST ${CRM}/templates/render`)[0]?.body as { values: Record<string, string> }).values.first_name).toBe('Asha');
  });
});
