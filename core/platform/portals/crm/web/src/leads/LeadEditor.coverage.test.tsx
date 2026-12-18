import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CustomField } from '../api.ts';
import { CRM, definition, member, pick, stages, everyGroup } from '../fixtures.ts';
import type { FormMeta, LeadValues } from './api.ts';
import { StoredPhone } from './LeadEditor.tsx';
import { LeadsPage } from './LeadsPage.tsx';

vi.setConfig({ testTimeout: 30_000 });

const BASE = '/o/acme/leads';
const code: CustomField = { key: 'code', label: 'Code', kind: 'text', options: [], optionList: '', multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true };
const meta = (over: Partial<FormMeta> = {}): FormMeta => ({
  lead: null,
  stages: stages.map((s) => ({ ...s, allowed: true })),
  stagesByType: {},
  groups: everyGroup, fields: [code],
  options: {
    leadTypes: [{ value: 'business', label: 'Business' }], priorities: [{ value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }],
    sources: [{ value: 'website', label: 'Website' }], platforms: [{ value: 'instagram', label: 'Instagram' }], lostReasons: [{ value: 'price', label: 'Price' }],
    collaborationTypes: [{ value: 'Paid', label: 'Paid' }, { value: 'Barter', label: 'Barter' }],
    communityTypes: [{ value: 'Book club', label: 'Book club' }], meetupFrequencies: [{ value: 'Weekly', label: 'Weekly' }],
  },
  cities: ['Lucknow', 'Pune'],
  canManage: true,
  ...over,
});
const byName = (name: string) => document.querySelector(`[name="${name}"]`) as HTMLInputElement;
const change = (name: string, value: string) => fireEvent.change(byName(name), { target: { value } });

describe('Lead form, every section', () => {
  it('fills every field of an existing lead and saves them all', async () => {
    const lead = record({
      name: 'Blue Cafe', leadType: 'business', category: 'Cafe', pipelineStage: 'new', priority: 'medium',
      contacts: JSON.stringify([{ name: '', role: '', phone: '', whatsapp: '', email: '' }]),
      photo: { id: 'f1', name: 'logo.png', mime: 'image/png', size: 2048 },
    }, { id: 'l1', version: 4 });
    const api = mockApi({
      [`GET ${CRM}/leads/l1/form`]: meta({ lead }),
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
      [`PUT ${CRM}/leads/l1/form`]: { lead: { ...lead, version: 5 } },
      [`GET ${CRM}/leads/l1/view`]: { status: 500, body: { error: 'View is down' } },
      [`GET ${CRM}/calls/active`]: { call: null },
      [`GET ${CRM}/leads/service-titles`]: { titles: ['Workshops', 'Live music'] },
      'GET /api/o/acme/staff': { items: [{ email: 'asha@acme.com', name: 'Asha', role: 'member' }] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/l1/edit` });
    expect(await screen.findByDisplayValue('Blue Cafe')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));

    // Profile
    change('profile.handle', '@blue');
    change('profile.communityLink', 'https://club.in');
    await pick('Community type', 'Book club');
    fireEvent.change(screen.getByRole('combobox', { name: 'City' }), { target: { value: 'Pune' } });

    // Contacts
    change('contacts.0.name', 'Asha');
    change('contacts.0.role', 'Owner');
    change('contacts.0.email', 'asha@blue.in');
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp' }), { target: { value: '98765 43210' } });

    // Reach and details
    change('profile.followers', '1200');
    change('profile.engagementRate', '4.5');
    change('profile.members', '12');
    change('profile.members', '');
    change('profile.rateCard', '5k a reel');
    change('value', '5000');
    for (const [name, text] of [['profile.niches', 'Food'], ['profile.profileLinks', 'https://blue.in/me'], ['profile.interests', 'Books'], ['profile.partnershipInterests', 'Events'], ['tags', 'Pune']] as const) {
      await userEvent.type(byName(name), `${text}{Enter}`);
    }
    await userEvent.type(byName('profile.niches'), 'Drinks{Enter}');
    const niches = byName('profile.niches').closest('.MuiAutocomplete-root') as HTMLElement;
    fireEvent.click(within(within(niches).getByText('Drinks').closest('.MuiChip-root') as HTMLElement).getByTestId('CancelIcon'));
    await pick('Collaboration types', 'Paid');
    await userEvent.keyboard('{Escape}');
    await pick('Meetup frequency', 'Weekly');

    // Services
    fireEvent.click(screen.getByRole('button', { name: 'Add service' }));
    await pick('Service', 'Workshops');
    change('profile.services.0.description', 'Weekend pottery');

    // Photo, tags and dynamic fields
    expect(screen.getByRole('img', { name: 'Profile photo' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByRole('img', { name: 'Profile photo' })).not.toBeInTheDocument();
    change('custom.code', 'X1');

    // Tracking
    await userEvent.click(screen.getByRole('combobox', { name: 'Assigned to' }));
    await userEvent.click(await screen.findByRole('option', { name: /Asha/ }));
    change('nextFollowUp', '2026-12-24');
    await userEvent.click(screen.getByRole('combobox', { name: /^Status/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Lost' }));
    await pick('Lost reason', 'Price');
    fireEvent.click(byName('doNotContact'));

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/leads/l1/form`)).toHaveLength(1));
    const sent = (api.to(`PUT ${CRM}/leads/l1/form`)[0]!.body as { values: LeadValues }).values;
    expect(sent.profile).toMatchObject({
      handle: '@blue', communityLink: 'https://club.in', communityType: 'Book club', followers: 1200, engagementRate: 4.5, members: null, rateCard: '5k a reel',
      niches: ['Food'], profileLinks: ['https://blue.in/me'], interests: ['Books'], partnershipInterests: ['Events'], collaborationTypes: ['Paid'], meetupFrequency: 'Weekly',
      services: [{ service: 'Workshops', customName: '', description: 'Weekend pottery' }],
    });
    expect(sent.contacts[0]).toMatchObject({ name: 'Asha', role: 'Owner', email: 'asha@blue.in', whatsapp: '+91 98765 43210' });
    expect(sent).toMatchObject({
      city: 'Pune', value: 5000, tags: ['pune'], photo: null, customValues: { code: 'X1' }, assignee: 'asha@acme.com', owner: 'Asha',
      nextFollowUp: '2026-12-24', pipelineStage: 'lost', lostReason: 'Price'.toLowerCase(), doNotContact: true,
    });
    expect(await screen.findByText('View is down')).toBeInTheDocument();
  });

  it('clears the assignee', async () => {
    const lead = record({ name: 'Blue Cafe', leadType: 'business', category: 'Cafe', pipelineStage: 'new', priority: 'medium', assignee: 'asha@acme.com', owner: 'Asha' }, { id: 'l1', version: 4 });
    const api = mockApi({
      [`GET ${CRM}/leads/l1/form`]: meta({ lead }),
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
      [`PUT ${CRM}/leads/l1/form`]: { status: 409, body: { error: 'Someone else changed this lead.' } },
      'GET /api/o/acme/staff': { items: [{ email: 'asha@acme.com', name: 'Asha', role: 'member' }] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/l1/edit` });
    expect(await screen.findByDisplayValue('Blue Cafe')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    expect(await screen.findAllByText('Someone else changed this lead.')).not.toHaveLength(0);
    api.set(`PUT ${CRM}/leads/l1/form`, { lead: { ...lead, version: 5 } });
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    const picker = screen.getByRole('combobox', { name: 'Assigned to' }).closest('.MuiAutocomplete-root') as HTMLElement;
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Assigned to' })).toHaveValue('Asha'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Assigned to' }));
    await userEvent.click(within(picker).getByRole('button', { name: 'Clear' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/leads/l1/form`)).toHaveLength(2));
    expect((api.to(`PUT ${CRM}/leads/l1/form`)[1]!.body as { values: LeadValues }).values).toMatchObject({ assignee: '', owner: '' });
    expect(await screen.findByText('Lead updated')).toBeInTheDocument();
  });

  it('needs a status when there are no stages, and warns about a website or WhatsApp already in the CRM', async () => {
    const api = mockApi({
      [`GET ${CRM}/leads/meta`]: meta({ stages: [] }),
      [`POST ${CRM}/leads/duplicates`]: { items: [{ id: 'l9', name: 'Old Cafe', leadType: 'business', typeLabel: 'Business', matched: 'website', value: 'https://blue.in', field: 'website' }] },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/new` });
    expect(await screen.findByRole('heading', { name: 'New lead' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp' }), { target: { value: '98765 43210' } });
    change('website', 'https://blue.in');
    expect(await screen.findByText(/has this website/, {}, { timeout: 3000 })).toBeInTheDocument();
    const looked = api.to(`POST ${CRM}/leads/duplicates`).at(-1)!.body as { contacts: Array<{ whatsapp: string }>; website: string };
    expect(looked.contacts[0]!.whatsapp).toBe('+91 98765 43210');
    expect(looked.website).toBe('https://blue.in');
    expect(screen.queryByRole('combobox', { name: 'Lost reason' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Lead status is required')).not.toHaveLength(0);

    api.set(`POST ${CRM}/leads/duplicates`, { status: 500, body: { error: 'down' } });
    change('website', 'https://red.in');
    await waitFor(() => expect(screen.queryByText(/has this website/)).not.toBeInTheDocument(), { timeout: 3000 });
  });
});

describe('Stored phone', () => {
  it('follows a number changed from outside', () => {
    function Harness() {
      const [value, setValue] = useState('+91 98765 43210');
      return (
        <>
          <StoredPhone label="Mobile" name="phone" value={value} onChange={setValue} />
          <button type="button" onClick={() => setValue('+91 91234 56789')}>Reset</button>
        </>
      );
    }
    renderPage(<Harness />);
    expect(screen.getByRole('textbox', { name: 'Mobile' })).toHaveValue('98765 43210');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('textbox', { name: 'Mobile' })).toHaveValue('91234 56789');
  });
});

describe('Lead form, stages by lead type', () => {
  const own = [stages[0]!, { ...stages[1]!, key: 'agreement', name: 'Agreement' }, stages[3]!].map((s) => ({ ...s, allowed: true }));
  const options = { ...meta().options, leadTypes: [{ value: 'business', label: 'Business' }, { value: 'partner', label: 'Partner' }] };
  /** Opens every section of the form, then the status field. */
  const ready = async () => fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
  const status = () => screen.getByRole('combobox', { name: /^Status/ });
  const editing = (leadType: string, pipelineStage: string) => {
    const at = stages.findIndex((s) => s.key === pipelineStage);
    mockApi({
      [`GET ${CRM}/leads/l1/form`]: meta({
        lead: record({ name: 'Blue Cafe', leadType, category: 'Cafe', pipelineStage, priority: 'medium' }, { id: 'l1', version: 4 }),
        options, stages: stages.map((s, i) => ({ ...s, allowed: i >= at })), stagesByType: { partner: own },
      }),
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/l1/edit` });
  };

  it('offers the stages of the picked type and keeps the nearest stage', async () => {
    editing('business', 'qualified');
    await ready();
    expect(status()).toHaveTextContent('Qualified');
    await pick('Lead type', 'Partner');
    // "Qualified" is not a partner stage: the nearest earlier one is New.
    expect(status()).toHaveTextContent('New');
    await userEvent.click(status());
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['New', 'Agreement', 'Won']);
    await userEvent.click(screen.getByRole('option', { name: 'Won' }));
    // A stage both lists have stays as picked.
    await pick('Lead type', 'Business');
    expect(status()).toHaveTextContent('Won');
  });

  it('goes back to the saved stage when the type is put back', async () => {
    editing('business', 'qualified');
    await ready();
    await pick('Lead type', 'Partner');
    await pick('Lead type', 'Business');
    expect(status()).toHaveTextContent('Qualified');
  });

  it('a new lead starts in the first stage of its type', async () => {
    mockApi({ [`GET ${CRM}/leads/meta`]: meta({ options, stagesByType: { partner: [{ ...own[1]!, key: 'agreement' }] } }) });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: `${BASE}/new` });
    await ready();
    expect(status()).toHaveTextContent('New');
    await pick('Lead type', 'Partner');
    expect(status()).toHaveTextContent('Agreement');
  });
});
