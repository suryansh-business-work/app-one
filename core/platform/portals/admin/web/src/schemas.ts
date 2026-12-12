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

// ---- Categories ----

export const categorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be 80 characters or fewer')
    .refine((v) => /[\p{L}\p{N}]/u.test(v), 'Use at least one letter or digit'),
  description: z.string().trim().max(2000, 'Description must be 2000 characters or fewer'),
  icon: z.string().trim().max(1000, 'Icon must be 1000 characters or fewer'),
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

// ---- Settings ----

export const brandingSchema = z.object({
  appName: z.string().trim().min(1, 'App name is required').max(80, 'App name must be 80 characters or fewer'),
  tagline: z.string().trim().max(120, 'Tagline must be 120 characters or fewer'),
  primaryColor: colour,
  accentColor: colour,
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

export const uploadSchema = z
  .object({
    maxImageMb: whole(1, 100, 'Use 1 to 100 MB'),
    maxVideoMb: whole(1, 500, 'Use 1 to 500 MB'),
    imageFormats: z.array(z.string()).min(1, 'Allow at least one image format'),
    videoFormats: z.array(z.string()).min(1, 'Allow at least one video format'),
    imageCompression: z.boolean(),
    imageQuality: whole(1, 100, 'Use 1 to 100'),
    imageMaxDimension: whole(320, 8192, 'Use 320 to 8192 pixels'),
    videoCompression: z.boolean(),
    videoCrf: whole(18, 40, 'Use 18 to 40'),
    videoMaxHeight: whole(240, 4320, 'Use 240 to 4320 pixels'),
    imageReview: z.boolean(),
    defaultCrop: z.string(),
    cropPresets: z.array(z.object({ key: z.string(), label: z.string(), width: z.number(), height: z.number(), enabled: z.boolean() })),
  })
  .refine((v) => v.cropPresets.some((p) => p.key === v.defaultCrop), { message: 'The default crop must match a crop preset', path: ['defaultCrop'] });

// ---- Email ----

export const emailSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter an email address')
    .refine((v) => isEmail(v.toLowerCase()), 'Enter a valid email address'),
});
