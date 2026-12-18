/**
 * The forms' rules: the same patterns, limits and messages the portal definition and the Communications server
 * check, so a save they would refuse is caught here first.
 */
import { dates, z } from '@dashapp/platform-ui';

const tooLong = (max: number) => `At most ${max} characters`;
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The longest text a long field keeps. */
export const LONG_MAX = 10_000;

export const templateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Give the template a name of at least 2 characters')
    .max(120, tooLong(120))
    .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, digits and underscores (e.g. welcome_email)'),
  description: z.string().trim().max(300, tooLong(300)),
  category: z.string().min(1, 'Choose a category'),
  subject: z.string().trim().min(2, 'Write a subject of at least 2 characters').max(300, tooLong(300)),
});

export const editorSchema = z.object({
  subject: z.string().trim().min(2, 'Write a subject of at least 2 characters').max(300, tooLong(300)),
  body: z.string().trim().min(1, 'Write the email body').max(LONG_MAX, tooLong(LONG_MAX)),
  footerNote: z.string().trim().max(500, tooLong(500)),
});

/** A test goes to exactly one address (the server refuses lists and blanks with the same words). */
export const testSchema = z.object({
  to: z
    .string()
    .trim()
    .refine((v) => !/[,;]/.test(v) && EMAIL.test(v), 'Enter one valid email address to send the test to'),
});

export const fragmentSchema = z.object({
  name: z.string().trim().min(2, 'Give the fragment a name of at least 2 characters').max(120, tooLong(120)),
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, 'Use lowercase letters and digits, joined by - or _ (e.g. main-header)'),
  header: z.string().max(LONG_MAX, tooLong(LONG_MAX)),
  footer: z.string().max(LONG_MAX, tooLong(LONG_MAX)),
});

/** Categories a person can see on their preferences; the last four go out whatever the preference says. */
export const OPTIONAL = ['marketing', 'service', 'notification', 'support'] as const;
export const REQUIRED = ['authentication', 'billing', 'legal', 'transactional'] as const;

export const preferenceSchema = z
  .object({
    email: z.string().trim().refine((v) => !/[,;]/.test(v) && EMAIL.test(v), 'Enter one valid email address'),
    channel: z.enum(['email', 'whatsapp']),
    phone: z.string().trim(),
    category: z.string().min(1, 'Choose a category'),
    subscribed: z.boolean(),
    note: z.string().trim().max(2000, tooLong(2000)),
  })
  .refine((v) => v.subscribed || (OPTIONAL as readonly string[]).includes(v.category), {
    message: 'This kind of email is sent whatever the preference says, so it cannot be switched off',
    path: ['category'],
  })
  .refine((v) => v.channel === 'email' || /^0*[1-9]\d{6,14}$/.test(v.phone.replace(/\D/g, '')), { message: 'Enter the WhatsApp number this is about', path: ['phone'] });

/** The widest OTP analytics window, in days after the first. */
export const OTP_MAX_DAYS = 31;

export const otpWindowSchema = (today: string) =>
  z
    .object({ start: z.string(), end: z.string() })
    .superRefine((v, ctx) => {
      const s = dates.isDay(v.start);
      const e = dates.isDay(v.end);
      if (!s) ctx.addIssue({ code: 'custom', path: ['start'], message: 'Choose the first day' });
      if (!e) ctx.addIssue({ code: 'custom', path: ['end'], message: 'Choose the last day' });
      if (!s || !e) return;
      if (v.end < v.start) ctx.addIssue({ code: 'custom', path: ['start'], message: 'The first day must be on or before the last' });
      else if (dates.calendarDays(v.start, v.end) - 1 > OTP_MAX_DAYS) ctx.addIssue({ code: 'custom', path: ['start'], message: `Choose a window of at most ${OTP_MAX_DAYS} days` });
      if (v.end > today) ctx.addIssue({ code: 'custom', path: ['end'], message: 'The last day cannot be in the future' });
    });

export const slackChannelSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,79}$/, 'Slack channel names are lowercase letters, digits, - and _ (at most 80)'),
  channelId: z.string().trim().max(40, tooLong(40)),
  purpose: z.string().trim().max(250, tooLong(250)),
});

export const slackMessageSchema = z.object({
  text: z.string().trim().min(1, 'Write a message').max(4000, tooLong(4000)),
});
