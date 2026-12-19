import { checkForm, mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CRM, definition, member, pick, stages, usualGroups } from '../fixtures.ts';
import type { CustomField } from '../api.ts';
import type { FormMeta, LeadValues } from './api.ts';
import { LeadsPage } from './LeadsPage.tsx';
import { blankLead, blankProfile, formOf, groupOn, leadSchema } from './model.ts';

vi.setConfig({ testTimeout: 30_000 });

const amenity: CustomField = {
  key: 'amenity', label: 'Amenity', kind: 'select', options: [{ value: 'Parking', label: 'Parking' }], optionList: 'amenities', multi: false, placeholder: '', defaultValue: '',
  hint: '', leadTypes: [], required: false, active: true,
};
const meta = (over: Partial<FormMeta> = {}): FormMeta => ({
  lead: null, stages: stages.map((s) => ({ ...s, allowed: true })), stagesByType: {}, groups: usualGroups, fields: [amenity],
  options: {
    leadTypes: [{ value: 'business', label: 'Business' }, { value: 'creator', label: 'Creator' }, { value: 'community', label: 'Community' }],
    priorities: [{ value: 'medium', label: 'Medium' }], sources: [], platforms: [{ value: 'instagram', label: 'Instagram' }], lostReasons: [],
    collaborationTypes: [{ value: 'Barter', label: 'Barter' }], communityTypes: [{ value: 'Book Club', label: 'Book Club' }], meetupFrequencies: [{ value: 'Weekly', label: 'Weekly' }],
  },
  cities: [], canManage: true, ...over,
});
const field = (name: string) => document.querySelector(`[name="${name}"]`);

describe('Built-in details of the lead form', () => {
  it('shows a group for its lead types and wherever the lead has something in it', () => {
    const at = (leadType: string, over: object = {}, platform = '') => ({ leadType, platform, profile: { ...blankProfile(), ...over } });
    expect(groupOn(usualGroups, 'creator', at('creator'))).toBe(true);
    expect(groupOn(usualGroups, 'creator', at('business'))).toBe(false);
    expect(groupOn(usualGroups, 'creator', at('business', { followers: 0 }))).toBe(true);
    expect(groupOn(usualGroups, 'online', at('business', {}, 'instagram'))).toBe(true);
    expect(groupOn(usualGroups, 'community', at('business', { interests: ['Books'] }))).toBe(true);
    const off = { ...usualGroups, services: { every: false, leadTypes: [] } };
    expect(groupOn(off, 'services', at('business'))).toBe(false);
    expect(groupOn(off, 'services', at('business', { services: [{ service: 'Catering', customName: '', description: '' }] }))).toBe(true);
  });

  it('follows the lead type on a new lead', async () => {
    mockApi({ [`GET ${CRM}/leads/meta`]: meta({ groups: { ...usualGroups, services: { every: false, leadTypes: [] } } }), [`POST ${CRM}/leads/duplicates`]: { items: [] } });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: '/o/acme/leads/new' });
    fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
    expect(field('profile.handle')).toBeNull();
    expect(screen.queryByText('Reach and details')).not.toBeInTheDocument();
    expect(screen.queryByText('Services offered')).not.toBeInTheDocument();
    expect(field('value')).not.toBeNull();
    await pick('Lead type', 'Creator');
    expect(field('profile.handle')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(field('profile.followers')).not.toBeNull();
    expect(field('profile.members')).toBeNull();
    await pick('Lead type', 'Community');
    expect(field('profile.members')).not.toBeNull();
    expect(field('profile.followers')).toBeNull();
    expect(field('profile.communityLink')).not.toBeNull();
  });

  it('keeps showing and saving what the lead has, also choices that are no longer offered', async () => {
    const lead = record({
      name: 'Blue Cafe', leadType: 'business', category: 'Cafe', pipelineStage: 'new', priority: 'medium',
      profile: JSON.stringify({ followers: 1200, communityType: 'Pet Owners', collaborationTypes: ['Paid Post'] }), customFields: '{"amenity":"Stage"}',
    }, { id: 'l1', version: 4 });
    const api = mockApi({
      [`GET ${CRM}/leads/l1/form`]: meta({ lead }),
      [`POST ${CRM}/leads/duplicates`]: { items: [] },
      [`PUT ${CRM}/leads/l1/form`]: { lead: { ...lead, version: 5 } },
      [`GET ${CRM}/leads/service-titles`]: { titles: [] },
      'GET /api/o/acme/staff': { items: [] },
    });
    renderPage(<LeadsPage title="Leads" />, { session: member, definition, path: '/o/acme/leads/l1/edit' });
    fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
    // Emptied while typing: the field does not run away.
    fireEvent.change(field('profile.followers')!, { target: { value: '' } });
    expect(field('profile.followers')).not.toBeNull();
    expect(screen.getByRole('combobox', { name: 'Community type' })).toHaveTextContent('Pet Owners (no longer offered)');
    expect(screen.getByRole('combobox', { name: 'Amenity' })).toHaveTextContent('Stage (no longer offered)');
    await pick('Collaboration types', 'Barter');
    expect(screen.getByRole('option', { name: 'Paid Post (no longer offered)' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));
    await waitFor(() => expect(api.to(`PUT ${CRM}/leads/l1/form`)).toHaveLength(1));
    const sent = (api.to(`PUT ${CRM}/leads/l1/form`)[0]!.body as { values: LeadValues }).values;
    expect(sent.profile).toMatchObject({ followers: null, communityType: 'Pet Owners', collaborationTypes: ['Paid Post', 'Barter'] });
    expect(sent.customValues).toEqual({ amenity: 'Stage' });
  });

  it('refuses a choice that is neither offered nor on the lead', () => {
    const many = { ...amenity, multi: true };
    const problem = (amenity: unknown, saved: unknown) => checkForm(leadSchema([many], { amenity: saved }), formOf({ ...blankLead('new'), customValues: { amenity } })).errors['custom.amenity'];
    expect(problem(['Parking', 'Stage'], ['Stage'])).toBeUndefined();
    expect(problem(['Roof'], 'Stage')).toBe('Pick one of the options');
  });
});
