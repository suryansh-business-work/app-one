/**
 * The lead form's rules in the browser: the same limits and messages the CRM server checks (`leads::model::check`),
 * so the form shows a mistake as it is typed and the server refuses only what changed meanwhile (duplicates).
 */
import { duplicateRowErrors, phoneKey, type PortalRecord } from '@dashapp/platform-ui';
import { stagesFor, type CustomField, type Option, type GroupId, type Shown } from '../api.ts';
import type { Contact, FormMeta, LeadValues, Profile, Service, SocialLink } from './api.ts';

export const LIMITS = {
  nameMin: 2, nameMax: 120, contactText: 80, phone: 20, link: 2048, handle: 80, rateCard: 500, socialLinks: 20, socialName: 60,
  serviceName: 80, serviceDescription: 500, category: 120, tags: 30, tag: 40, notes: 10_000,
} as const;
export const OTHER_SERVICE = 'Other';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+\-\s()]{0,20}$/;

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

function contactErrors(contacts: readonly Contact[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (contacts.length === 0) out.contacts = 'Add at least one contact';
  contacts.forEach((c, i) => {
    const at = (f: string, m: string) => {
      out[`contacts.${i}.${f}`] = m;
    };
    if (c.name.trim().length > LIMITS.contactText) at('name', 'Name is too long');
    if (c.role.trim().length > LIMITS.contactText) at('role', 'Role is too long');
    for (const f of ['phone', 'whatsapp'] as const) {
      const v = c[f].trim();
      if (v && (!PHONE.test(v) || v.replace(/\D/g, '').length < 7)) at(f, 'Enter a valid number');
    }
    if (c.email.trim() && !EMAIL.test(c.email.trim())) at('email', 'Enter a valid email');
  });
  const digits = (v: string) => (v.replace(/\D/g, '').length >= 7 ? phoneKey(v) : '');
  Object.assign(out, duplicateRowErrors(contacts, 'contacts', 'phone', (c) => digits(c.phone), 'This number is already on another contact of this lead'));
  Object.assign(out, duplicateRowErrors(contacts, 'contacts', 'email', (c) => c.email.trim().toLowerCase(), 'This email is already on another contact of this lead'));
  return out;
}

function socialErrors(links: readonly SocialLink[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (links.length > LIMITS.socialLinks) out['profile.socialLinks'] = 'Up to 20 social links';
  links.forEach((l, i) => {
    if (l.name.trim().length > LIMITS.socialName) out[`profile.socialLinks.${i}.name`] = 'Keep the name under 60 characters';
    if (l.name.trim() && !l.url.trim()) out[`profile.socialLinks.${i}.url`] = 'Add the link for this name';
    else if (l.url.trim() && !isFullUrl(l.url)) out[`profile.socialLinks.${i}.url`] = 'Enter a full link starting with https://';
    else if (l.url.length > LIMITS.link) out[`profile.socialLinks.${i}.url`] = 'This link is too long';
  });
  return out;
}

function serviceErrors(services: readonly Service[]): Record<string, string> {
  const out: Record<string, string> = {};
  services.forEach((s, i) => {
    if (!s.service.trim()) out[`profile.services.${i}.service`] = 'Pick a service';
    if (s.service === OTHER_SERVICE && !s.customName.trim()) out[`profile.services.${i}.customName`] = 'Enter a custom service name';
    if (s.customName.trim().length > LIMITS.serviceName) out[`profile.services.${i}.customName`] = 'Name is too long';
    if (s.description.trim().length > LIMITS.serviceDescription) out[`profile.services.${i}.description`] = 'Description is too long';
  });
  return out;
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

/**
 * Required dynamic fields of this lead type, numbers and options. `saved` is what the lead already has: a choice that
 * is no longer offered may stay there.
 */
export function customErrors(fields: readonly CustomField[], leadType: string, values: Record<string, unknown>, saved: Record<string, unknown> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (!f.active || (f.leadTypes.length > 0 && !f.leadTypes.includes(leadType))) continue;
    const v = values[f.key];
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    if (empty) {
      if (f.required) out[`custom.${f.key}`] = `${f.label} is required`;
      continue;
    }
    if (f.kind === 'number' && !(typeof v === 'number' || (typeof v === 'string' && Number.isFinite(Number(v))))) out[`custom.${f.key}`] = 'Enter a number';
    if (f.kind === 'select') {
      const picked = Array.isArray(v) ? (v as string[]) : [String(v)];
      if (picked.some((p) => !f.options.some((o) => o.value === p) && !picks(saved[f.key]).includes(p))) out[`custom.${f.key}`] = 'Pick one of the options';
    }
  }
  return out;
}

/** Every error of the form, keyed by field path (`contacts.1.phone`, `profile.socialLinks.0.url`, `custom.seats`). */
export function leadErrors(v: LeadValues, fields: readonly CustomField[] = [], saved: Record<string, unknown> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const name = v.name.trim();
  if (!name) out.name = 'Lead name is required';
  else if (name.length < LIMITS.nameMin) out.name = 'Lead name is too short';
  else if (name.length > LIMITS.nameMax) out.name = 'Lead name is too long';
  if (!v.category.trim()) out.category = 'Category is required';
  else if (v.category.trim().length > LIMITS.category) out.category = 'Category is too long';
  Object.assign(out, contactErrors(v.contacts));
  if (v.website.trim() && !isWebUrl(v.website)) out.website = 'Enter a valid website';
  else if (v.website.length > LIMITS.link) out.website = 'This link is too long';
  if (v.socialProfile.trim() && !isFullUrl(v.socialProfile)) out.socialProfile = 'Enter a full link starting with https://';
  if (v.mapLink.length > LIMITS.link) out.mapLink = 'Map link is too long';
  const p = v.profile;
  if (p.handle.trim().length > LIMITS.handle) out['profile.handle'] = 'Handle is too long';
  if (p.followers !== null && (!Number.isInteger(p.followers) || p.followers < 0)) out['profile.followers'] = 'Followers must be a whole number';
  if (p.members !== null && (!Number.isInteger(p.members) || p.members < 0)) out['profile.members'] = 'Members must be a whole number';
  if (p.engagementRate !== null && (p.engagementRate < 0 || p.engagementRate > 100)) out['profile.engagementRate'] = 'Engagement rate must be a number from 0 to 100';
  if (p.rateCard.trim().length > LIMITS.rateCard) out['profile.rateCard'] = 'Rate card is too long';
  if (p.communityLink.trim() && !isWebUrl(p.communityLink)) out['profile.communityLink'] = 'Enter a valid link';
  Object.assign(out, socialErrors(p.socialLinks), serviceErrors(p.services));
  if (!v.pipelineStage) out.pipelineStage = 'Lead status is required';
  if (!v.priority) out.priority = 'Priority is required';
  if (v.value !== null && v.value < 0) out.value = 'Value cannot be negative';
  if (v.notes.length > LIMITS.notes) out.notes = 'Notes are too long';
  Object.assign(out, customErrors(fields, v.leadType, v.customValues, saved));
  return out;
}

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
export function toPayload(v: LeadValues): LeadValues {
  return { ...v, tags: cleanTags(v.tags), name: v.name.trim() };
}

/** "26.85, 80.95" style distance text: one decimal under 10 km, whole above. */
export const distanceText = (km: number | null | undefined): string =>
  km === null || km === undefined ? '' : km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
