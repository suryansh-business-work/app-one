import { checkForm, record } from '@dashapp/platform-ui/testing';
import { describe, expect, it } from 'vitest';
import type { CustomField } from '../api.ts';
import type { LeadValues } from './api.ts';
import { blankContact, blankLead, carryOver, cleanTags, contactsOf, distanceText, errorLabel, formOf, isWebUrl, leadSchema, newLead, profileOf, toPayload, valuesOf } from './model.ts';

const field = (over: Partial<CustomField>): CustomField => ({
  key: 'seats', label: 'Seats', kind: 'number', options: [], optionList: '', multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true, ...over,
});

const leadErrors = (v: LeadValues, fields: CustomField[] = []) => checkForm(leadSchema(fields), formOf(v)).errors;
/** The messages of the dynamic fields only. */
const customErrors = (fields: CustomField[], customValues: Record<string, unknown>) => Object.fromEntries(Object.entries(leadErrors({ ...blankLead('new'), customValues }, fields)).filter(([key]) => key.startsWith('custom.')));

describe('Lead form rules', () => {
  it('starts a new lead with the first stage, Medium priority and one empty contact', () => {
    const v = blankLead('new');
    expect(v.pipelineStage).toBe('new');
    expect(v.priority).toBe('medium');
    expect(v.contacts).toEqual([blankContact()]);
    expect(leadErrors(v).name).toBe('Lead name is required');
  });

  it('checks the name, contacts, links and reach like the server', () => {
    const v = blankLead('new');
    v.name = 'A';
    v.contacts = [{ ...blankContact(), phone: '12', email: 'nope' }, { ...blankContact(), phone: '+91 98765 43210' }, { ...blankContact(), phone: '98765 43210', email: 'a@b.co' }];
    v.website = 'not a site';
    v.socialProfile = 'instagram.com/x';
    v.profile = { ...v.profile, followers: 1.5, members: -1, engagementRate: 120, socialLinks: [{ name: 'Blog', url: '' }, { name: '', url: 'ftp://x' }], services: [{ service: '', customName: '', description: '' }, { service: 'Other', customName: '', description: '' }] };
    v.priority = '';
    v.pipelineStage = '';
    v.value = -5;
    const e = leadErrors(v);
    expect(e.name).toBe('Lead name is too short');
    expect(e['contacts.0.phone']).toBe('Enter a valid number');
    expect(e['contacts.0.email']).toBe('Enter a valid email');
    expect(e['contacts.2.phone']).toBe('This number is already on another contact of this lead');
    expect(e.website).toBe('Enter a valid website');
    expect(e.socialProfile).toBe('Enter a full link starting with https://');
    expect(e['profile.followers']).toBe('Followers must be a whole number');
    expect(e['profile.members']).toBe('Members must be a whole number');
    expect(e['profile.engagementRate']).toBe('Engagement rate must be a number from 0 to 100');
    expect(e['profile.socialLinks.0.url']).toBe('Add the link for this name');
    expect(e['profile.socialLinks.1.url']).toBe('Enter a full link starting with https://');
    expect(e['profile.services.0.service']).toBe('Pick a service');
    expect(e['profile.services.1.customName']).toBe('Enter a custom service name');
    expect(e.priority).toBe('Priority is required');
    expect(e.pipelineStage).toBe('Lead status is required');
    expect(e.value).toBe('Value cannot be negative');
    v.contacts = [];
    expect(leadErrors(v).contacts).toBe('Add at least one contact');
  });

  it('checks dynamic fields of the lead type only', () => {
    const fields = [field({ required: true }), field({ key: 'vibe', label: 'Vibe', kind: 'select', options: [{ value: 'calm', label: 'Calm' }] }), field({ key: 'only', label: 'Only creators', required: true, leadTypes: ['creator'] }), field({ key: 'off', label: 'Off', required: true, active: false })];
    expect(customErrors(fields, { vibe: 'loud' })).toEqual({ 'custom.seats': 'Seats is required', 'custom.vibe': 'Pick one of the options' });
    expect(customErrors(fields, { seats: 'many', vibe: ['calm'] })).toEqual({ 'custom.seats': 'Enter a number' });
  });

  it('reads a saved lead, with the old single contact and broken JSON', () => {
    const lead = record({ name: 'Blue', email: 'a@b.co', phone: '+91 98765 43210', profile: '{"handle":"blue"}', customFields: '{"seats":4}', tags: ['x'], value: 3, nextFollowUp: '2026-12-20T00:00:00Z' }, { id: 'l1' });
    const v = valuesOf(lead);
    expect(v.contacts).toEqual([{ ...blankContact(), email: 'a@b.co', phone: '+91 98765 43210' }]);
    expect(v.profile.handle).toBe('blue');
    expect(v.customValues).toEqual({ seats: 4 });
    expect(v.nextFollowUp).toBe('2026-12-20');
    expect(contactsOf({ contacts: '[{"name":"Asha"}]' })[0]?.name).toBe('Asha');
    expect(contactsOf({ contacts: '{bad' })).toEqual([]);
    expect(profileOf({ profile: 'null' }).handle).toBe('');
    expect(valuesOf(record({}, { id: 'x' })).contacts).toEqual([blankContact()]);
  });

  it('tidies tags and shows distances and error names', () => {
    expect(cleanTags([' Cafe', 'cafe', '', 'Music'])).toEqual(['cafe', 'music']);
    expect(toPayload(formOf({ ...blankLead(), tags: ['A', 'a'], customValues: { seats: 4 } }))).toMatchObject({ tags: ['a'], customValues: { seats: 4 } });
    expect(isWebUrl('www.blue.in')).toBe(true);
    expect(isWebUrl('blue')).toBe(false);
    expect(distanceText(2.345)).toBe('2.3 km');
    expect(distanceText(12.6)).toBe('13 km');
    expect(distanceText(null)).toBe('');
    expect(errorLabel('contacts.1.phone')).toBe('Contact 2 · Mobile');
    expect(errorLabel('profile.socialLinks.0.url')).toBe('Social link 1 · Link');
    expect(errorLabel('profile.services.2.customName')).toBe('Service 3 · Custom service name');
    expect(errorLabel('custom.seats')).toBe('seats');
    expect(errorLabel('pipelineStage')).toBe('Status');
    expect(errorLabel('mystery')).toBe('mystery');
  });
});

describe('A lead and the stages of its type', () => {
  const list = (...keys: string[]) => keys.map((key) => ({ key }));

  it('keeps the stage, or takes the nearest earlier one the other list has', () => {
    const from = list('new', 'contacted', 'meeting', 'won');
    expect(carryOver(from, list('new', 'won'), 'won')).toBe('won');
    expect(carryOver(from, list('new', 'contacted', 'won'), 'meeting')).toBe('contacted');
    expect(carryOver(from, list('intro', 'won'), 'meeting')).toBe('intro');
    expect(carryOver(from, list('new'), 'odd')).toBe('new');
    expect(carryOver(from, [], 'meeting')).toBe('meeting');
  });

  it('starts a new lead with what the organization offers', () => {
    const option = (value: string) => ({ value, label: value });
    const stage = (key: string) => ({ key }) as never;
    const meta = (leadTypes: string[], priorities: string[]) => ({
      options: { leadTypes: leadTypes.map(option), priorities: priorities.map(option) } as never, stages: [stage('new')], stagesByType: { venue: [stage('spotted')] },
    });
    expect(newLead(meta(['venue', 'business'], ['low', 'medium']))).toMatchObject({ leadType: 'business', priority: 'medium', pipelineStage: 'new' });
    expect(newLead(meta(['venue'], ['hot']))).toMatchObject({ leadType: 'venue', priority: 'hot', pipelineStage: 'spotted' });
    expect(newLead({ ...meta([], []), stages: [] })).toMatchObject({ leadType: 'business', priority: 'medium', pipelineStage: '' });
  });
});
