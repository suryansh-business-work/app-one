/**
 * The forms' rules: the same limits and messages the Admin server and the module definitions check, so a save they
 * would refuse is caught here first.
 */
import { z } from '@dashapp/platform-ui';

const tooLong = (max: number) => `At most ${max} characters`;
export const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
export const isHttpUrl = (v: string) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && Boolean(u.hostname);
  } catch {
    return false;
  }
};
export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
const colour = z.string().trim().refine((v) => !v || HEX.test(v), 'Use a hex colour like #5B3DF5');
const link = z.string().trim().refine((v) => !v || isHttpUrl(v), 'Use a web address that starts with https://');
const whole = (min: number, max: number, message: string) => z.number({ error: message }).int(message).min(min, message).max(max, message);

// ---- Roles ----

export const roleSchema = z.object({
  name: z.string().trim().min(2, 'Name the role').max(80, tooLong(80)),
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9_-]{0,59}$/, 'Use lower-case letters, digits, - and _ (start with a letter or digit)'),
  description: z.string().trim().max(500, tooLong(500)),
});

/** "Finance approver" → "finance-approver". */
export const keyOf = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

// ---- Approvals ----

export const NOTES_MAX = 2000;
export const decisionSchema = z
  .object({ decision: z.enum(['approve', 'deny']), notes: z.string().trim().max(NOTES_MAX, 'Keep the notes under 2000 characters') })
  .refine((v) => v.decision === 'approve' || v.notes.length > 0, { message: 'Say why the request is denied', path: ['notes'] });

/** A request someone makes; the server checks the rest of it. */
export const requestSchema = z.object({ title: z.string().trim().min(3, 'Say what you ask for').max(200, tooLong(200)) });

// ---- People ----

export const reason = z.string().trim().min(3, 'Say why, in a few words').max(500, tooLong(500));
export const reasonSchema = z.object({ reason });
const someone = z.string().trim().toLowerCase().refine(isEmail, 'Enter an email address like name@example.com');

/** Inviting someone, or giving a member other access: a plain member needs at least one portal. */
export const accessSchema = z
  .object({ email: someone, name: z.string().trim().max(120, tooLong(120)), role: z.enum(['owner', 'admin', 'member']), portals: z.array(z.string()), reason })
  .refine((v) => v.role !== 'member' || v.portals.length > 0, { message: 'Choose at least one portal', path: ['portals'] });
export const askPortalsSchema = z.object({ portals: z.array(z.string()).min(1, 'Choose at least one portal'), reason });

const phone = z.string().trim().refine((v) => !v || /^\+?\d[\d ()-]{6,19}$/.test(v), 'Enter a phone number like +91 98765 43210');
/** The details form; the job title is only in it for owners and admins. */
export const profileSchema = z.object({
  name: z.string().trim().max(120, tooLong(120)),
  phone,
  whatsapp: phone,
  city: z.string().trim().max(120, tooLong(120)),
  bio: z.string().trim().max(1000, tooLong(1000)),
  jobTitle: z.string().trim().max(120, tooLong(120)).optional(),
});

// ---- Categories ----

/** A name of the icon list, or the address of an image. */
const icon = z
  .string()
  .trim()
  .max(1000, 'Icon must be 1000 characters or fewer')
  .refine((v) => !v.includes(':') || isHttpUrl(v), 'Choose an icon, or use a web address that starts with https://');

export const categorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be 80 characters or fewer')
    .refine((v) => /[\p{L}\p{N}]/u.test(v), 'Use at least one letter or digit'),
  description: z.string().trim().max(2000, 'Description must be 2000 characters or fewer'),
  icon,
  iconDark: icon,
  sortOrder: whole(0, 9999, 'Use a whole number from 0 to 9999'),
  active: z.boolean(),
});

// ---- Membership ----

export const planSchema = z.object({
  name: z.string().trim().min(2, 'Name the plan').max(60, tooLong(60)),
  key: z.string().trim().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, 'Use lower-case letters, digits, - and _ (up to 40)'),
  tagline: z.string().trim().max(120, tooLong(120)),
  priceLabel: z.string().trim().max(40, tooLong(40)),
  priceNote: z.string().trim().max(80, tooLong(80)),
  price: z.number({ error: 'Enter a price of 0 or more' }).min(0, 'Enter a price of 0 or more').nullable(),
  billing: z.enum(['free', 'monthly', 'quarterly', 'yearly', 'one-time']),
  badgeLabel: z.string().trim().max(30, tooLong(30)),
  accentColor: colour,
  ctaLabel: z.string().trim().max(30, tooLong(30)),
  sortOrder: whole(0, 9999, 'Use a whole number from 0 to 9999'),
  active: z.boolean(),
});

export const benefitSchema = z.object({
  label: z.string().trim().min(2, 'Say what the benefit is').max(120, tooLong(120)),
  group: z.string().trim().min(2, 'Name the group it belongs to').max(60, tooLong(60)),
  sortOrder: whole(0, 9999, 'Use a whole number from 0 to 9999'),
  active: z.boolean(),
  cells: z.record(z.string(), z.string().trim().max(60, tooLong(60))),
});

/** Badge conditions: what earns the badge, and what each one needs. */
export const CONDITIONS: Record<string, { label: string; threshold?: string; needs?: 'role' | 'category' }> = {
  manual: { label: 'Given by an admin' },
  'profile-complete': { label: 'Completes their profile' },
  'tenure-days': { label: 'Days as a member', threshold: 'Days' },
  'records-created': { label: 'Records created', threshold: 'Records' },
  'role-granted': { label: 'Is given a role', needs: 'role' },
  'category-activity': { label: 'Activity in a category', threshold: 'Times', needs: 'category' },
};

export const badgeSchema = z
  .object({
    title: z.string().trim().min(2, 'Name the badge').max(60, tooLong(60)),
    description: z.string().trim().max(500, tooLong(500)),
    condition: z.enum(['manual', 'profile-complete', 'tenure-days', 'records-created', 'role-granted', 'category-activity']),
    threshold: z.number().nullable(),
    role: z.string().nullable(),
    category: z.string().nullable(),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const c = CONDITIONS[v.condition];
    if (c?.threshold && (v.threshold === null || !Number.isInteger(v.threshold) || v.threshold < 1 || v.threshold > 100000)) {
      ctx.addIssue({ code: 'custom', path: ['threshold'], message: 'Enter a whole number from 1 to 100000' });
    }
    if (c?.needs === 'role' && !v.role) ctx.addIssue({ code: 'custom', path: ['role'], message: 'Choose the role that earns it' });
    if (c?.needs === 'category' && !v.category) ctx.addIssue({ code: 'custom', path: ['category'], message: 'Choose the category' });
  });

/** A badge someone gives by hand. */
export const giveSchema = z.object({ badge: z.string().min(1, 'Choose a badge'), email: z.string().min(1, 'Choose who gets it'), reason });

// ---- Settings ----

export const brandingSchema = z.object({
  appName: z.string().trim().min(1, 'App name is required').max(80, 'App name must be 80 characters or fewer'),
  tagline: z.string().trim().max(120, 'Tagline must be 120 characters or fewer'),
  primaryColor: colour,
  accentColor: colour,
  primaryColorDark: colour,
  accentColorDark: colour,
  colorMode: z.enum(['light', 'dark', 'system']),
  fontFamily: z.string(),
  supportEmail: z.string().trim().refine((v) => !v || isEmail(v), 'Enter a valid email address'),
  supportPhone: z.string().trim().max(40, tooLong(40)),
  website: link,
  termsUrl: link,
  privacyUrl: link,
  emailFooter: z.string().trim().max(2000, tooLong(2000)),
});

const format = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter a ${what} format`)
    .refine((v) => v.length <= 40 && /^[A-Za-z /.,:'-]+$/.test(v), `Use a ${what} pattern of letters and separators, up to 40 characters`);

export const appSettingsSchema = z.object({
  dateFormat: format('date'),
  timeFormat: format('time'),
  timeZone: z.string().trim().min(1, 'Choose a time zone'),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code like INR'),
  weekStart: z.enum(['monday', 'sunday', 'saturday']),
  minSignupAge: whole(1, 120, 'Enter a whole number between 1 and 120'),
  chatPortals: z.array(z.string()),
  appsPortals: z.array(z.string()),
});

// ---- Email ----

export const emailSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter an email address')
    .refine((v) => isEmail(v.toLowerCase()), 'Enter a valid email address'),
});
