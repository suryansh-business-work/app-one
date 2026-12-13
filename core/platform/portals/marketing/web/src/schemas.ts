/**
 * The forms' rules: the same limits and messages the Marketing server checks, so a request it would refuse is caught
 * here first.
 */
import { z } from '@dashapp/platform-ui';

// ---- Links ----
export const SOURCES: Array<[string, string]> = [
  ['direct', 'Direct'], ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['threads', 'Threads'], ['whatsapp', 'WhatsApp'],
  ['x-twitter', 'X (Twitter)'], ['linkedin', 'LinkedIn'], ['youtube', 'YouTube'], ['telegram', 'Telegram'], ['email', 'Email'],
  ['sms', 'SMS'], ['google-search', 'Google Search'], ['google-ads', 'Google Ads'], ['qr-code', 'QR code'], ['reddit', 'Reddit'],
  ['discord', 'Discord'], ['influencer', 'Influencer'], ['affiliate', 'Affiliate'], ['referral-partner', 'Referral partner'], ['other', 'Other'],
];
export const MEDIUMS: Array<[string, string]> = [
  ['social', 'Social'], ['organic-social', 'Organic social'], ['paid-social', 'Paid social'], ['email', 'Email'], ['messaging', 'Messaging'],
  ['cpc', 'Cost per click'], ['display', 'Display'], ['search', 'Search'], ['organic-search', 'Organic search'], ['referral', 'Referral'],
  ['affiliate', 'Affiliate'], ['influencer', 'Influencer'], ['qr-code', 'QR code'], ['push-notification', 'Push notification'], ['sms', 'SMS'],
  ['banner', 'Banner'], ['video', 'Video'], ['display-ad', 'Display ad'], ['in-app', 'In-app'], ['direct', 'Direct'], ['other', 'Other'],
];
export const CUSTOM_CODE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const linkSchema = z
  .object({
    label: z.string().trim().min(3, 'Label must be at least 3 characters').max(120, 'Label must be 120 characters or fewer'),
    destination: z.string().trim().min(1, 'Destination is required').max(2048, 'Destination must be 2048 characters or fewer')
      .refine((v) => /^https?:\/\/\S+$/i.test(v), 'Enter a full link starting with https://'),
    channel: z.string().min(1, 'Pick where this link is going'),
    channelOther: z.string().trim().max(60, 'Keep it under 60 characters'),
    medium: z.string().min(1, 'Pick a medium'),
    mediumOther: z.string().trim().max(60, 'Keep it under 60 characters'),
    code: z.string().trim().refine((v) => v === '' || (v.length >= 3 && v.length <= 40 && CUSTOM_CODE.test(v)), 'Use 3 to 40 lowercase letters, digits and single hyphens for the link path'),
  })
  .refine((v) => v.channel !== 'other' || v.channelOther !== '', { message: 'Say what the channel is', path: ['channelOther'] })
  .refine((v) => v.medium !== 'other' || v.mediumOther !== '', { message: 'Say what the medium is', path: ['mediumOther'] });

export const RETENTION = { min: 30, max: 1095 };
export const policySchema = z.object({
  retentionDays: z.number({ error: 'Retention has to be a number of days' }).int('Retention has to be a whole number of days')
    .min(RETENTION.min, 'Keep clicks for at least 30 days').max(RETENTION.max, 'Keep clicks for at most 1095 days'),
  blockedDomains: z.string().refine((v) => v.split('\n').every((l) => !l.trim().includes(' ')), 'One domain per line, with no spaces'),
  ownDomains: z.string().refine((v) => v.split('\n').every((l) => !l.trim().includes(' ')), 'One domain per line, with no spaces'),
  honourConsent: z.boolean(),
});

// ---- Coupons ----
const whole = (label = 'Must be a whole number') => z.number({ error: 'Must be a number' }).int(label);
export const couponSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{2,29}$/, 'Code must be 3-30 chars: A-Z, 0-9, - or _'),
    description: z.string().trim().max(500, 'At most 500 characters'),
    discountPct: z.number({ error: 'Discount must be a number' }).min(1, 'Minimum 1%').max(100, 'Maximum 100%'),
    minOrder: z.number({ error: 'Must be a number' }).min(0, 'Must be 0 or greater').nullable(),
    maxUses: whole().min(1, 'Must be at least 1').nullable(),
    perUserLimit: whole().min(1, 'Must be at least 1').nullable(),
    validFrom: z.string(),
    validUntil: z.string(),
    active: z.boolean(),
  })
  .refine((v) => !v.validFrom || !v.validUntil || v.validUntil >= v.validFrom, { message: 'The coupon must end on or after the day it starts', path: ['validUntil'] });

// ---- Sequences ----
export const MAX_STEPS = 20;
const days = 'Enter a whole number of days from 1 to 60.';
export const stepSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('email'), subject: z.string().trim().min(1, 'Write the subject.').max(150, 'Keep the subject under 150 characters.'), body: z.string().trim().min(1, 'Write the message.').max(4000, 'Keep the message under 4000 characters.') }),
  z.object({ kind: z.literal('whatsapp'), template: z.string().trim().min(1, 'Pick a template.'), params: z.array(z.string().max(200, 'Keep each value under 200 characters.')).max(10, 'Use at most 10 values.') }),
  z.object({ kind: z.literal('task'), body: z.string().trim().min(1, 'Write the message.').max(4000, 'Keep the message under 4000 characters.') }),
  z.object({ kind: z.literal('wait'), waitDays: z.number({ error: days }).int(days).min(1, days).max(60, days) }),
]);
export const sequenceSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the sequence a name.').max(80, 'Keep the name under 80 characters.'),
    description: z.string().trim().max(500, 'At most 500 characters'),
    steps: z.array(stepSchema).min(1, 'Add at least one step.').max(MAX_STEPS, `Use at most ${MAX_STEPS} steps.`),
    dailyLimit: z.number({ error: 'Enter a whole number from 1 to 500.' }).int('Enter a whole number from 1 to 500.').min(1, 'Enter a whole number from 1 to 500.').max(500, 'Enter a whole number from 1 to 500.'),
    quietStart: z.number().int().min(0).max(23),
    quietEnd: z.number().int().min(0).max(23),
    stopOnReply: z.boolean(),
  })
  .refine((v) => v.steps.length === 0 || v.steps.at(-1)?.kind !== 'wait', { message: 'A sequence cannot end with a wait.', path: ['steps'] })
  .refine((v) => v.steps.some((s) => s.kind !== 'wait') || v.steps.length === 0, { message: 'Add at least one step that reaches the contact.', path: ['steps'] });

export const noteSchema = z.string().max(500, 'Keep the note under 500 characters.');

// ---- Audiences ----
export const audienceNameSchema = z.object({
  name: z.string().trim().min(1, 'Give the list a name').max(120, 'Keep the name under 120 characters'),
  owner: z.string().trim().min(1, 'Pick who owns this list'),
});

// ---- Social ----
export const REPLY_LIMITS: Record<string, [number, string]> = {
  instagram: [2200, 'Instagram'], facebook: [8000, 'Facebook'], threads: [500, 'Threads'], youtube: [10000, 'YouTube'], linkedin: [1250, 'LinkedIn'], x: [280, 'X'],
};
export function replySchema(network: string) {
  const [max, name] = REPLY_LIMITS[network] ?? [2200, 'this network'];
  return z.string().trim().min(1, 'Write the reply first.').max(max, `A reply on ${name} is at most ${max} characters.`);
}

const shift = 'Enter a whole number other than 0, within one year.';
export const moveSchema = z.discriminatedUnion('how', [
  z.object({ how: z.literal('time'), to: z.string().min(1, 'Pick a time in the future.') }),
  z.object({ how: z.literal('shift'), amount: z.number({ error: shift }).int(shift).refine((n) => n !== 0, shift), unit: z.enum(['days', 'hours', 'minutes']) }),
]).superRefine((v, ctx) => {
  if (v.how === 'time' && v.to && new Date(v.to).getTime() < Date.now() - 60_000) ctx.addIssue({ code: 'custom', message: 'Pick a time in the future.', path: ['to'] });
  if (v.how === 'shift') {
    const minutes = Math.abs(v.amount) * (v.unit === 'days' ? 1440 : v.unit === 'hours' ? 60 : 1);
    if (minutes > 365 * 1440) ctx.addIssue({ code: 'custom', message: shift, path: ['amount'] });
  }
});

export const decisionSchema = z
  .object({ decision: z.enum(['approved', 'changes-requested', 'rejected']), note: z.string().trim().max(1000, 'At most 1000 characters') })
  .refine((v) => v.decision === 'approved' || v.note !== '', { message: 'Add a note so the requester knows why.', path: ['note'] });

// ---- Studio ----
export const SIZES: Record<string, { label: string; width: number; height: number; hint: string }> = {
  portrait: { label: 'Portrait', width: 1080, height: 1350, hint: 'Instagram and Facebook feed, 4:5' },
  square: { label: 'Square', width: 1080, height: 1080, hint: 'Any feed, 1:1' },
  story: { label: 'Story', width: 1080, height: 1920, hint: 'Stories and reels covers, 9:16' },
  landscape: { label: 'Landscape', width: 1200, height: 628, hint: 'Link previews, LinkedIn and X' },
};
export const bannerSchema = z.object({
  name: z.string().trim().min(1, 'Give the banner a name.').max(80, 'Keep the name under 80 characters.'),
  headline: z.string().trim().min(1, 'Write the headline.').max(60, 'Keep the headline under 60 characters.'),
  ctaText: z.string().trim().max(18, 'Keep the button under 18 characters.'),
  size: z.enum(['portrait', 'square', 'story', 'landscape']),
  style: z.enum(['bold', 'elegant', 'night', 'playful', 'calm']),
});

// ---- Preferences ----
export const preferenceSchema = z.object({
  email: z.string().trim().min(1, 'Enter the email address.').refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address.'),
  category: z.enum(['marketing', 'service', 'notification', 'support']),
  enabled: z.boolean(),
  reason: z.string().trim().max(500, 'Keep the reason under 500 characters.'),
});
