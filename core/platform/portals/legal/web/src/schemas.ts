/**
 * The forms' rules: the same limits and messages the Legal server checks, so a request it would refuse is caught
 * here first.
 */
import { dates, z } from '@dashapp/platform-ui';

const optionalDay = z.string().trim().refine((v) => !v || dates.isDay(v), 'Invalid date');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MESSAGE = 'Use lowercase letters, numbers and single hyphens (e.g. privacy-policy)';

/** "Privacy Policy!" → "privacy-policy". */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 7 to 15 digits, written with spaces, dashes, dots, brackets or a leading plus. */
export function phoneOk(value: string): boolean {
  if (!/^\+?[0-9 ()\-.]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15;
}

export const newDocumentSchema = z.object({
  title: z.string().trim().min(1, 'Document name is required').max(200, 'Document name is too long'),
  documentType: z.string().trim().min(1, 'Document type is required'),
  category: z.string(),
  description: z.string().trim().max(1000, 'Description is too long'),
  content: z.string(),
});

export const editDocumentSchema = newDocumentSchema.extend({
  title: z.string().trim().min(1, 'Title is required').max(200, 'Document name is too long'),
});

export const contractSchema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(200, 'Title is too long'),
    counterparty: z.string().trim().max(200, 'Counterparty is too long'),
    type: z.string().min(1, 'Pick a type'),
    status: z.string().min(1, 'Pick a status'),
    value: z.string().trim().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), 'Value cannot be negative'),
    startDate: optionalDay,
    endDate: optionalDay,
    autoRenews: z.boolean(),
    owner: z.string().trim(),
    ownerEmail: z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter a valid email address'),
    description: z.string().trim().max(2000, 'Description is too long'),
    content: z.string(),
    documentUrl: z.string().trim().refine((v) => !v || /^https?:\/\//.test(v), 'Enter a link starting with https://'),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: 'Effective to cannot be before effective from', path: ['endDate'] });

export const signatureSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(160, 'Full name is too long'),
  designation: z.string().trim().min(1, 'Designation is required').max(160, 'Designation is too long'),
  initials: z.string().trim().min(1, 'Initials are required').max(12, 'Initials are at most 12 characters'),
});

export const policySchema = z.object({
  title: z.string().trim().min(1, 'Title is required'),
  slug: z.string().trim().refine((v) => SLUG.test(v), SLUG_MESSAGE),
  category: z.string().min(1, 'Pick a category'),
  policyType: z.string().trim(),
  revision: z.string().trim(),
  status: z.string().min(1, 'Pick a status'),
  requiresAcceptance: z.boolean(),
  sortOrder: z.string().trim().refine((v) => !v || Number.isFinite(Number(v)), 'Enter a number'),
  effectiveDate: optionalDay,
  nextReview: optionalDay,
  owner: z.string().trim(),
  url: z.string().trim().refine((v) => !v || /^https?:\/\//.test(v), 'Enter a link starting with https://'),
  content: z.string(),
});

/** A consent form: a title of at most 160 characters and at least 20 characters of text. */
export const consentSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160, 'Title must be 160 characters or fewer'),
  content: z.string().trim().min(1, 'Consent text is required').min(20, 'Consent text must be at least 20 characters'),
});

export const acceptanceSchema = z
  .object({
    email: z.string().trim().min(1, 'Email is required').refine((v) => EMAIL.test(v), 'Enter a valid email address'),
    name: z.string().trim(),
    policyIds: z.array(z.string()).min(1, 'Select at least one policy to accept'),
    method: z.string(),
    surface: z.string(),
    signedName: z.string().trim(),
    organization: z.string().trim(),
  })
  .refine((v) => v.method !== 'consent' || v.signedName, { message: 'Type the name the consent is signed with', path: ['signedName'] });

export const grievanceSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(120, 'Name is too long'),
    email: z.string().trim().min(1, 'Email is required').refine((v) => EMAIL.test(v), 'Enter a valid email address'),
    phone: z.string().trim(),
    address: z.string().trim().max(500, 'Address is too long'),
    supportTicketRef: z.string().trim().max(60, 'Support ticket reference is too long'),
    subject: z.string().trim().min(1, 'Subject is required').max(200, 'Subject is too long'),
    description: z.string().trim().min(1, 'Please describe your grievance').max(5000, 'Description is too long'),
    raisedVia: z.string(),
  })
  .superRefine((v, ctx) => {
    if (!v.phone && v.raisedVia !== 'email') ctx.addIssue({ code: 'custom', message: 'Phone is required', path: ['phone'] });
    else if (v.phone && !phoneOk(v.phone)) ctx.addIssue({ code: 'custom', message: 'Enter a valid phone number', path: ['phone'] });
  });

export const officerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120, 'Name is too long'),
  email: z.string().trim().min(1, 'Email is required').max(200, 'Email is too long').refine((v) => EMAIL.test(v), 'Enter a valid email address'),
  phone: z.string().trim().min(1, 'Phone is required').max(30, 'Phone is too long').refine(phoneOk, 'Enter a valid phone number'),
  address: z.string().trim().max(500, 'Address is too long'),
});

export const appealSchema = z.object({
  subject: z.string().trim().min(1, 'Say what is being appealed').max(200, 'Keep it under 200 characters'),
  account: z.string().trim(),
  accountType: z.string(),
  appellantName: z.string().trim(),
  appellantEmail: z.string().trim().min(1, 'Email is required').refine((v) => EMAIL.test(v), 'Enter a valid email address'),
  action: z.string(),
  points: z.string().trim().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) > 0), 'Enter the points taken away, more than 0'),
  remark: z.string().trim(),
  actionDate: optionalDay,
  reason: z.string().min(1, 'Pick a reason for the appeal'),
  message: z.string().trim().min(1, 'Tell us why in a few words').max(1000, 'Please keep it under 1000 characters'),
});

export const decisionSchema = z
  .object({ decision: z.enum(['accept', 'deny']), note: z.string().trim().max(1000, 'Please keep the note under 1000 characters') })
  .refine((v) => v.decision === 'accept' || v.note, { message: 'Say why the appeal is denied', path: ['note'] });

const address = z.string().trim().refine((v) => !v || /^https?:\/\/\S+$/.test(v), 'Enter a web address (https://…)');
const emailIfAny = z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter a valid email address');

export const reportSchema = z
  .object({
    contentKind: z.string(),
    contentUrl: address,
    contentId: z.string().trim().max(200, 'Keep it under 200 characters'),
    contentText: z.string().trim(),
    contentImage: address,
    ownerId: z.string().trim(),
    ownerName: z.string().trim(),
    ownerEmail: emailIfAny,
    reporterName: z.string().trim(),
    reporterEmail: emailIfAny,
    reason: z.string().min(1, 'Pick a reason'),
    details: z.string().trim().max(2000, 'Keep it under 2000 characters'),
  })
  .refine((v) => v.contentUrl || v.contentId, { message: 'Say which content it is about', path: ['contentUrl'] });

const teamNote = z.string().trim().max(5000, 'Keep it under 5000 characters');
/** A note alone needs words; a report that is taken into review or put back does not. */
export const reportNoteSchema = z.object({ note: teamNote, move: z.boolean() }).refine((v) => v.move || v.note, { message: 'Write a note', path: ['note'] });

export const verdictSchema = z.object({
  verdict: z.string().min(1, 'Choose to take it down or to keep it'),
  note: teamNote,
  message: z.string().trim().max(1000, 'Keep it under 1000 characters'),
});

export const mailSchema = z.object({
  subject: z.string().trim().min(1, 'Write a subject').max(200, 'Keep it under 200 characters'),
  message: z.string().trim().min(1, 'Write a message').max(5000, 'Keep it under 5000 characters'),
});

export const keySchema = z.object({
  name: z.string().trim().min(1, 'Give the key a name').max(80, 'Keep it under 80 characters'),
  opens: z.array(z.string()).min(1, 'Pick what it opens'),
});

/** Policy types offered when a policy is made (any other may be typed). */
export const POLICY_TYPES = [
  'Privacy policy', 'Terms of use', 'Cookie policy', 'Refund and cancellation', 'Shipping and delivery', 'Acceptable use', 'Community guidelines',
  'Data retention', 'Security', 'Code of conduct', 'Anti-harassment', 'Whistleblower', 'Conflict of interest', 'Vendor code',
];

/** Document types, grouped, offered when a document is made (any other type may be typed). */
export const DOCUMENT_TYPE_GROUPS: ReadonlyArray<{ group: string; category: string; options: string[] }> = [
  {
    group: 'Business & Company Documents',
    category: 'business',
    options: [
      'Memorandum of Understanding (MOU)', 'Memorandum of Association (MOA)', 'Articles of Association (AOA)', 'Partnership Deed',
      'Founders Agreement', 'Shareholders Agreement (SHA)', 'LLP Agreement', 'Joint Venture Agreement (JVA)', 'Service Level Agreement (SLA)',
      'Master Service Agreement (MSA)', 'Vendor Agreement', 'Franchise Agreement', 'Distribution Agreement', 'Agency Agreement',
    ],
  },
  {
    group: 'Website / App Legal Documents',
    category: 'website',
    options: [
      'Terms of Use', 'Terms & Conditions', 'Terms of Service (TOS)', 'Privacy Policy', 'Cookie Policy', 'Refund & Cancellation Policy',
      'Shipping & Delivery Policy', 'Community Guidelines', 'Acceptable Use Policy (AUP)', 'Content Policy', 'User Agreement',
      'End User License Agreement (EULA)', 'Copyright Policy', 'DMCA Policy', 'Disclaimer', 'Consent Policy',
    ],
  },
  {
    group: 'Employment & HR Documents',
    category: 'employment',
    options: [
      'Employment Agreement', 'Offer Letter', 'Appointment Letter', 'Internship Agreement', 'Freelancer Agreement', 'Consultant Agreement',
      'Non-Disclosure Agreement (NDA)', 'Non-Compete Agreement', 'Employee Handbook', 'HR Policy', 'POSH Policy', 'Code of Conduct',
    ],
  },
  {
    group: 'Finance & Investment Documents',
    category: 'finance',
    options: ['Investment Agreement', 'SAFE Agreement', 'Convertible Note Agreement', 'Loan Agreement', 'Escrow Agreement', 'Revenue Sharing Agreement', 'Subscription Agreement'],
  },
  {
    group: 'Intellectual Property (IP) Documents',
    category: 'ip',
    options: ['Trademark Assignment', 'Copyright Agreement', 'IP Assignment Agreement', 'Licensing Agreement', 'Patent Agreement'],
  },
  {
    group: 'Community / Event Documents',
    category: 'community',
    options: ['Community Rules', 'Partner Agreement', 'Creator Agreement', 'Influencer Agreement', 'Affiliate Agreement', 'Sponsorship Agreement', 'Event Participation Waiver', 'Volunteer Agreement'],
  },
  {
    group: 'Compliance & Governance',
    category: 'compliance',
    options: ['Board Resolution', 'Compliance Policy', 'Risk Management Policy', 'Data Processing Agreement (DPA)', 'GDPR Compliance Document', 'Information Security Policy'],
  },
  {
    group: 'Minutes & Internal Docs',
    category: 'internal',
    options: ['MOM (Minutes of Meeting)', 'Meeting Resolution', 'Internal Circular', 'SOP (Standard Operating Procedure)'],
  },
];

export const DOCUMENT_TYPES = DOCUMENT_TYPE_GROUPS.flatMap((g) => g.options.map((label) => ({ group: g.group, category: g.category, label })));

/** The category a known document type files under; unknown types keep what was chosen. */
export const categoryOfType = (type: string): string | undefined => DOCUMENT_TYPES.find((t) => t.label === type)?.category;
