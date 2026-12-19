/**
 * The lead form's rules in the browser: the same limits and messages the CRM server checks (`leads::model::check`),
 * so the form shows a mistake as it is typed and the server refuses only what changed meanwhile (duplicates).
 */
import { duplicateRowErrors, phoneKey, y, type PortalRecord } from '@dashapp/platform-ui';
import { stagesFor, type CustomField, type Option, type GroupId, type Shown } from '../api.ts';
import { each, leadPhone } from '../schemas.ts';
import type { Contact, FormMeta, LeadValues, Profile } from './api.ts';

export const LIMITS = {
  nameMin: 2, nameMax: 120, contactText: 80, phone: 20, link: 2048, handle: 80, rateCard: 500, socialLinks: 20, socialName: 60,
  serviceName: 80, serviceDescription: 500, category: 120, tags: 30, tag: 40, notes: 10_000,
} as const;
export const OTHER_SERVICE = 'Other';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ENGAGEMENT = 'Engagement rate must be a number from 0 to 100';

/** The fields that show on a lead of `leadType` (active, and for every type or this one). */
export const fieldsFor = (fields: readonly CustomField[], leadType: string) =>
  fields.filter((f) => f.active && (f.leadTypes.length === 0 || f.leadTypes.includes(leadType)));

export const blankContact = (): Contact => ({ name: '', role: '', phone: '', whatsapp: '', email: '' });
export const blankProfile = (): Profile => ({
  handle: '', followers: null, engagementRate: null, niches: [], profileLinks: [], collaborationTypes: [], rateCard: '', communityType: '', members: null,
  meetupFrequency: '', communityLink: '', interests: [], partnershipInterests: [], socialLinks: [], services: [],
});

/** A new lead: status from the first stage, priority Medium, one empty contact row. */
export function blankLead(firstStage = ''): LeadValues {
  return {
    name: '', company: '', leadType: 'business', category: '', contacts: [blankContact()], website: '', socialProfile: '', city: '', area: '', mapLink: '',
    platform: '', profile: blankProfile(), photo: null, tags: [], customValues: {}, pipelineStage: firstStage, priority: 'medium', leadSource: '',
    assignee: '', owner: '', nextFollowUp: '', value: null, doNotContact: false, lostReason: '', notes: '',
  };
}

/** The new lead a form opens with: the organization's own first choices where it does not offer the usual ones. */
export function newLead(meta: Pick<FormMeta, 'options' | 'stages' | 'stagesByType'>): LeadValues {
  const first = (options: Option[], usual: string) => (options.find((o) => o.value === usual) ?? options[0])?.value ?? usual;
  const leadType = first(meta.options.leadTypes, 'business');
  return { ...blankLead(stagesFor(meta, leadType)[0]?.key), leadType, priority: first(meta.options.priorities, 'medium') };
}

/** The stage a lead gets in another pipeline (the server's `stages::carry_over`): its own, else the nearest earlier one, else the first. */
export function carryOver(from: ReadonlyArray<{ key: string }>, to: ReadonlyArray<{ key: string }>, current: string): string {
  const has = (key: string) => to.some((s) => s.key === key);
  if (has(current)) return current;
  const before = from.slice(0, Math.max(0, from.findIndex((s) => s.key === current))).reverse();
  return (before.find((s) => has(s.key)) ?? to[0])?.key ?? current;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
function parse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** The lead's contacts: the stored rows, or the old single email / phone / WhatsApp as one row. */
export function contactsOf(values: Record<string, unknown>): Contact[] {
  const rows = parse<Partial<Contact>[]>(values.contacts, []);
  if (Array.isArray(rows) && rows.length) return rows.map((r) => ({ ...blankContact(), ...r }));
  const one = { ...blankContact(), email: str(values.email), phone: str(values.phone), whatsapp: str(values.whatsapp) };
  return one.email || one.phone || one.whatsapp ? [one] : [];
}

export function profileOf(values: Record<string, unknown>): Profile {
  const p = parse<Partial<Profile>>(values.profile, {});
  return { ...blankProfile(), ...(p && typeof p === 'object' ? p : {}) };
}

/** A saved lead as form values. */
export function valuesOf(lead: PortalRecord): LeadValues {
  const v = lead.values;
  const contacts = contactsOf(v);
  return {
    ...blankLead(),
    name: str(v.name), company: str(v.company), leadType: str(v.leadType) || 'business', category: str(v.category), contacts: contacts.length ? contacts : [blankContact()],
    website: str(v.website), socialProfile: str(v.socialProfile), city: str(v.city), area: str(v.area), mapLink: str(v.mapLink), platform: str(v.platform),
    profile: profileOf(v), photo: v.photo ?? null, tags: Array.isArray(v.tags) ? (v.tags as string[]) : [],
    customValues: parse<Record<string, unknown>>(v.customFields, {}), pipelineStage: str(v.pipelineStage), priority: str(v.priority) || 'medium',
    leadSource: str(v.leadSource), assignee: str(v.assignee), owner: str(v.owner), nextFollowUp: str(v.nextFollowUp).slice(0, 10), value: numOrNull(v.value),
    doNotContact: v.doNotContact === true, lostReason: str(v.lostReason), notes: str(v.notes),
  };
}

/** Is this an http(s) or www link? */
export const isWebUrl = (raw: string) => /^(https?:\/\/|www\.)[^\s]+\.[^\s]+/i.test(raw.trim());
const isFullUrl = (raw: string) => /^https?:\/\/[^\s]+\.[^\s]+/i.test(raw.trim());

/** Lowercased, trimmed, without repeats; at most 30. */
export function cleanTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    const v = t.trim().toLowerCase();
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, LIMITS.tags);
}

const filled = (...xs: ReadonlyArray<string | number | null | readonly unknown[]>) => xs.some((x) => x !== null && x !== '' && !(Array.isArray(x) && x.length === 0));

/** Does the lead have something in a group of the form's built-in details? */
function hasDetails(id: GroupId, v: Pick<LeadValues, 'platform' | 'profile'>): boolean {
  const p = v.profile;
  switch (id) {
    case 'online': return filled(v.platform, p.handle);
    case 'creator': return filled(p.followers, p.engagementRate, p.niches, p.profileLinks, p.collaborationTypes, p.rateCard);
    case 'community': return filled(p.communityType, p.communityLink, p.members, p.meetupFrequency, p.interests, p.partnershipInterests);
    case 'services': return filled(p.services);
  }
}

/** Whether a group shows on this lead: for its type (Settings › Dynamic fields), or because it has something in it. */
export function groupOn(groups: Record<GroupId, Shown>, id: GroupId, v: Pick<LeadValues, 'leadType' | 'platform' | 'profile'>): boolean {
  const s = groups[id];
  return s.every || s.leadTypes.includes(v.leadType) || hasDetails(id, v);
}

/** The choices a lead holds in a select field (one value, or several). */
const picks = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : typeof v === 'string' && v ? [v] : []);

/** What is wrong with a dynamic field's value, or ''. A choice that is no longer offered may stay where the lead already has it. */
function fieldProblem(f: CustomField, v: unknown, saved: unknown): string {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) return f.required ? `${f.label} is required` : '';
  if (f.kind === 'number' && !Number.isFinite(Number(v))) return 'Enter a number';
  if (f.kind === 'select' && picks(v).some((p) => !f.options.some((o) => o.value === p) && !picks(saved).includes(p))) return 'Pick one of the options';
  return '';
}

const plain = (max: number, message: string) => y.string().trim().max(max, message).default('');
const kept = () => y.string().default('');
const words = () => y.array(y.string().defined()).default([]);
const tooLong = 'This link is too long';
const link = (message: string, isLink: (v: string) => boolean) => plain(LIMITS.link, tooLong).test('link', message, (v) => !v || isLink(v));
const wholeCount = (what: string) => {
  const say = `${what} must be a whole number`;
  return y.number().typeError(say).integer(say).min(0, say).nullable().default(null);
};
const digits = (v: string) => (v.replace(/\D/g, '').length >= 7 ? phoneKey(v) : '');

/** The lead form: `fields` are the dynamic fields (its values are under `custom`), `saved` what the lead has in them. */
export const leadSchema = (fields: readonly CustomField[] = [], saved: Record<string, unknown> = {}) => y.object({
  name: y.string().trim().required('Lead name is required').min(LIMITS.nameMin, 'Lead name is too short').max(LIMITS.nameMax, 'Lead name is too long').default(''),
  company: kept(),
  leadType: kept(),
  category: plain(LIMITS.category, 'Category is too long').required('Category is required'),
  contacts: y.array(y.object({
    name: plain(LIMITS.contactText, 'Name is too long'),
    role: plain(LIMITS.contactText, 'Role is too long'),
    phone: leadPhone(),
    whatsapp: leadPhone(),
    email: y.string().trim().matches(EMAIL, { message: 'Enter a valid email', excludeEmptyString: true }).default(''),
  })).default([]).min(1, 'Add at least one contact').test('twice', (contacts, { createError }) => each(Object.entries({
    ...duplicateRowErrors(contacts, 'contacts', 'phone', (c) => digits(c.phone), 'This number is already on another contact of this lead'),
    ...duplicateRowErrors(contacts, 'contacts', 'email', (c) => c.email.toLowerCase(), 'This email is already on another contact of this lead'),
  }).map(([path, message]) => createError({ path, message })))),
  website: link('Enter a valid website', isWebUrl),
  socialProfile: link('Enter a full link starting with https://', isFullUrl),
  city: kept(),
  area: kept(),
  mapLink: kept().max(LIMITS.link, 'Map link is too long'),
  platform: kept(),
  profile: y.object({
    handle: plain(LIMITS.handle, 'Handle is too long'),
    followers: wholeCount('Followers'),
    engagementRate: y.number().typeError(ENGAGEMENT).min(0, ENGAGEMENT).max(100, ENGAGEMENT).nullable().default(null),
    niches: words(),
    profileLinks: words(),
    collaborationTypes: words(),
    rateCard: plain(LIMITS.rateCard, 'Rate card is too long'),
    communityType: kept(),
    members: wholeCount('Members'),
    meetupFrequency: kept(),
    communityLink: link('Enter a valid link', isWebUrl),
    interests: words(),
    partnershipInterests: words(),
    socialLinks: y.array(y.object({
      name: plain(LIMITS.socialName, 'Keep the name under 60 characters'),
      url: link('Enter a full link starting with https://', isFullUrl).test('named', 'Add the link for this name', (url, { parent }) => url !== '' || !parent.name),
    })).max(LIMITS.socialLinks, 'Up to 20 social links').default([]),
    services: y.array(y.object({
      service: y.string().trim().required('Pick a service').default(''),
      customName: plain(LIMITS.serviceName, 'Name is too long').when('service', { is: OTHER_SERVICE, then: (s) => s.required('Enter a custom service name') }),
      description: plain(LIMITS.serviceDescription, 'Description is too long'),
    })).default([]),
  }),
  photo: y.mixed().nullable().default(null),
  tags: words(),
  custom: y.mixed<Record<string, unknown>>().default({}).test('fields', (values, { parent, createError }) => each(
    fieldsFor(fields, parent.leadType)
      .map((f) => ({ path: `custom.${f.key}`, message: fieldProblem(f, values[f.key], saved[f.key]) }))
      .filter((e) => e.message).map((e) => createError(e)),
  )),
  pipelineStage: kept().required('Lead status is required'),
  priority: kept().required('Priority is required'),
  leadSource: kept(),
  assignee: kept(),
  owner: kept(),
  nextFollowUp: kept(),
  value: y.number().min(0, 'Value cannot be negative').nullable().default(null),
  doNotContact: y.boolean().default(false),
  lostReason: kept(),
  notes: kept().max(LIMITS.notes, 'Notes are too long'),
});

/** A lead as its form holds it: the dynamic fields under the name their errors have. */
export const formOf = ({ customValues, ...lead }: LeadValues) => ({ ...lead, custom: customValues });

/** Readable names for the error summary. */
export function errorLabel(key: string): string {
  const parts = key.split('.');
  const NAMES: Record<string, string> = {
    name: 'Name', role: 'Role', phone: 'Mobile', whatsapp: 'WhatsApp', email: 'Email', url: 'Link', service: 'Service', customName: 'Custom service name',
    description: 'Description', website: 'Website', socialProfile: 'Instagram', mapLink: 'Map link', category: 'Category', pipelineStage: 'Status',
    priority: 'Priority', handle: 'Handle', followers: 'Followers', members: 'Members', engagementRate: 'Engagement rate', rateCard: 'Rate card',
    communityLink: 'Community link', assignee: 'Assigned to', notes: 'Notes', value: 'Value', contacts: 'Contacts',
  };
  if (parts[0] === 'contacts' && parts.length === 3) return `Contact ${Number(parts[1]) + 1} · ${NAMES[parts[2]!] ?? parts[2]}`;
  if (parts[1] === 'socialLinks' && parts.length === 4) return `Social link ${Number(parts[2]) + 1} · ${NAMES[parts[3]!] ?? parts[3]}`;
  if (parts[1] === 'services' && parts.length === 4) return `Service ${Number(parts[2]) + 1} · ${NAMES[parts[3]!] ?? parts[3]}`;
  if (parts[0] === 'custom') return parts[1] ?? key;
  return NAMES[parts[parts.length - 1]!] ?? key;
}

/** The values to send: tags tidied, the primary contact first. */
export const toPayload = ({ custom, ...lead }: ReturnType<typeof formOf>): LeadValues => ({ ...lead, customValues: custom, tags: cleanTags(lead.tags) });

/** "26.85, 80.95" style distance text: one decimal under 10 km, whole above. */
export const distanceText = (km: number | null | undefined): string =>
  km === null || km === undefined ? '' : km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
