import { checkForm, mockApi } from '@dashapp/platform-ui/testing';
import { describe, expect, it } from 'vitest';
import type { CustomField } from '../api.ts';
import { CRM } from '../fixtures.ts';
import {
  deleteField, deleteLead, leadStatus, reorderFields, saveField, setLeadStatus, suggestStages, tableQuery,
} from './api.ts';
import { blankContact, blankLead, errorLabel, formOf, leadSchema } from './model.ts';

const long = (n: number) => 'x'.repeat(n);

const leadErrors = (v: ReturnType<typeof blankLead>) => checkForm(leadSchema(), formOf(v)).errors;

describe('Lead form limits', () => {
  it('refuses text over the server limits', () => {
    const v = blankLead('new');
    v.name = long(121);
    v.category = long(121);
    v.contacts = [{ ...blankContact(), name: long(81), role: long(81) }];
    v.website = `https://site.in/${long(2048)}`;
    v.mapLink = long(2049);
    v.notes = long(10_001);
    v.profile = {
      ...v.profile,
      handle: long(81),
      followers: -3,
      rateCard: long(501),
      communityLink: 'not a link',
      socialLinks: [
        { name: long(61), url: `https://blue.in/${long(2048)}` },
        ...Array.from({ length: 20 }, () => ({ name: 'Blog', url: 'https://blue.in' })),
      ],
      services: [{ service: 'Pottery', customName: long(81), description: long(501) }],
    };
    const e = leadErrors(v);
    expect(e.name).toBe('Lead name is too long');
    expect(e.category).toBe('Category is too long');
    expect(e['contacts.0.name']).toBe('Name is too long');
    expect(e['contacts.0.role']).toBe('Role is too long');
    expect(e.website).toBe('This link is too long');
    expect(e.mapLink).toBe('Map link is too long');
    expect(e.notes).toBe('Notes are too long');
    expect(e['profile.handle']).toBe('Handle is too long');
    expect(e['profile.followers']).toBe('Followers must be a whole number');
    expect(e['profile.rateCard']).toBe('Rate card is too long');
    expect(e['profile.communityLink']).toBe('Enter a valid link');
    expect(e['profile.socialLinks']).toBe('Up to 20 social links');
    expect(e['profile.socialLinks.0.name']).toBe('Keep the name under 60 characters');
    expect(e['profile.socialLinks.0.url']).toBe('This link is too long');
    expect(e['profile.services.0.customName']).toBe('Name is too long');
    expect(e['profile.services.0.description']).toBe('Description is too long');
  });

  it('accepts a valid community link and no contacts errors on clean rows', () => {
    const v = blankLead('new');
    v.name = 'Blue Cafe';
    v.category = 'Cafe';
    v.profile = { ...v.profile, communityLink: 'www.club.in' };
    expect(leadErrors(v)).toEqual({});
  });

  it('names unknown parts of an error key by their key', () => {
    expect(errorLabel('contacts.0.fax')).toBe('Contact 1 · fax');
    expect(errorLabel('profile.socialLinks.1.icon')).toBe('Social link 2 · icon');
    expect(errorLabel('profile.services.2.price')).toBe('Service 3 · price');
    expect(errorLabel('custom')).toBe('custom');
  });
});

describe('Leads API calls', () => {
  const field: CustomField = { key: '', label: 'Seats', kind: 'number', options: [], optionList: '', multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true };

  it('builds the table query with search and filters', () => {
    const q = new URLSearchParams(tableQuery({ search: ' blue ', page: 2, pageSize: 25, sort: null, filters: [{ field: 'city', op: 'eq', value: 'Pune' } as never] }, null).slice(1));
    expect(q.get('q')).toBe('blue');
    expect(q.get('sort')).toBeNull();
    expect(JSON.parse(q.get('filters')!)).toEqual([{ field: 'city', op: 'eq', value: 'Pune' }]);
  });

  it('calls the lead status, stage suggestion and field endpoints', async () => {
    const api = mockApi({
      [`DELETE ${CRM}/leads/l1/form`]: { status: 204 },
      [`GET ${CRM}/leads/l%201/status`]: { id: 'l 1', version: 1, pipelineStage: 'new', stages: [] },
      [`POST ${CRM}/leads/l1/status`]: { lead: {}, status: {} },
      [`POST ${CRM}/settings/stages/suggest`]: { stages: [], reason: 'ok' },
      [`PUT ${CRM}/settings/fields/new`]: { field, revision: 1 },
      [`PUT ${CRM}/settings/fields/seats`]: { field, revision: 2 },
      [`DELETE ${CRM}/settings/fields/seats`]: { status: 204 },
      [`POST ${CRM}/settings/fields/reorder`]: { fields: [], revision: 3 },
    });
    await deleteLead('acme', 'l1');
    expect(api.to(`DELETE ${CRM}/leads/l1/form`)[0]!.query.has('version')).toBe(false);
    expect((await leadStatus('acme', 'l 1')).pipelineStage).toBe('new');
    await setLeadStatus('acme', 'l1', 'lost', 3, 'Too far');
    expect(api.to(`POST ${CRM}/leads/l1/status`)[0]!.body).toEqual({ stage: 'lost', version: 3, lostReason: 'Too far' });
    expect((await suggestStages('acme', '', 'More venues')).reason).toBe('ok');
    expect((await saveField('acme', field)).revision).toBe(1);
    expect((await saveField('acme', { ...field, key: 'seats' })).revision).toBe(2);
    await deleteField('acme', 'seats');
    expect(api.to(`DELETE ${CRM}/settings/fields/seats`)).toHaveLength(1);
    expect((await reorderFields('acme', ['b', 'a'])).revision).toBe(3);
    expect(api.to(`POST ${CRM}/settings/fields/reorder`)[0]!.body).toEqual({ keys: ['b', 'a'] });
  });
});
