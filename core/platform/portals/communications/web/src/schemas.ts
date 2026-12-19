/**
 * The forms' rules: the same patterns, limits and messages the portal definition and the Communications server
 * check, so a save they would refuse is caught here first.
 */
import { dates, rules, y } from '@dashapp/platform-ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The longest text a long field keeps. */
export const LONG_MAX = 10_000;

const templateName = rules.text(120).min(2, 'Give the template a name of at least 2 characters').matches(/^[a-z0-9_]+$/, 'Use lowercase letters, digits and underscores (e.g. welcome_email)');
const subject = rules.text(300).min(2, 'Write a subject of at least 2 characters');
/** Exactly one address: the server refuses lists and blanks with the same words. */
const oneEmail = (message: string) => y.string().trim().default('').test('one', message, (v) => !/[,;]/.test(v) && EMAIL.test(v));

export const whatsappTemplateSchema = y.object({ name: templateName, description: rules.text(300), category: rules.text().required('Choose a category') });
export const templateSchema = whatsappTemplateSchema.shape({ subject });

export const editorSchema = y.object({
  subject, body: rules.text(LONG_MAX).required('Write the email body'), footerNote: rules.text(500), fragment: rules.textOrNull(), active: y.boolean().defined(),
  // The JSON of its blocks; empty when the body is written in HTML.
  design: y.string().defined(), samples: y.mixed<Record<string, string>>().defined(),
});

export const testSchema = y.object({ to: oneEmail('Enter one valid email address to send the test to') });

export const newFragmentSchema = y.object({
  name: rules.text(120).min(2, 'Give the fragment a name of at least 2 characters'),
  key: y.string().trim().default('').matches(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, 'Use lowercase letters and digits, joined by - or _ (e.g. main-header)'),
});
export const fragmentSchema = newFragmentSchema.shape({ description: y.string().trim().default(''), header: y.string().default('').max(LONG_MAX), footer: y.string().default('').max(LONG_MAX), active: y.boolean().defined() });

/** Categories a person can see on their preferences; the last four go out whatever the preference says. */
export const OPTIONAL = ['marketing', 'service', 'notification', 'support'] as const;
export const REQUIRED = ['authentication', 'billing', 'legal', 'transactional'] as const;

export const lookupSchema = y.object({ email: oneEmail('Enter one valid email address').lowercase() });
export const preferenceSchema = y.object({
  email: oneEmail('Enter one valid email address'),
  channel: y.string<'email' | 'whatsapp'>().defined(),
  phone: y.string().trim().default('').when('channel', { is: 'whatsapp', then: (s) => s.test('phone', 'Enter the WhatsApp number this is about', (v) => /^0*[1-9]\d{6,14}$/.test(v.replace(/\D/g, ''))) }),
  name: rules.text(),
  category: y.string().required('Choose a category').when('subscribed', {
    is: false, then: (s) => s.oneOf(OPTIONAL, 'This kind of email is sent whatever the preference says, so it cannot be switched off'),
  }),
  subscribed: y.boolean().defined(),
  origin: y.string().defined(),
  reason: rules.text(),
  ref: rules.text(),
  note: rules.text(2000),
  confirm: y.boolean().defined(),
});

/** The widest OTP analytics window, in days after the first. */
export const OTP_MAX_DAYS = 31;

export const otpWindowSchema = (today: string) =>
  y.object({
    start: rules.day().required('Choose the first day').when('end', ([end], s) => (dates.isDay(end)
      ? s.test('order', 'The first day must be on or before the last', (v) => v <= end).test('width', `Choose a window of at most ${OTP_MAX_DAYS} days`, (v) => v > end || dates.calendarDays(v, end) - 1 <= OTP_MAX_DAYS)
      : s)),
    end: rules.day().required('Choose the last day').test('future', 'The last day cannot be in the future', (v) => v <= today),
  });

export const slackChannelSchema = y.object({
  name: y.string().transform((v: string) => v.replace(/^\s*#/, '')).trim().lowercase().default('').matches(/^[a-z0-9][a-z0-9_-]{0,79}$/, 'Slack channel names are lowercase letters, digits, - and _ (at most 80)'),
  channelId: rules.text(40),
  purpose: rules.text(250),
  private: y.boolean().defined(),
});

export const slackMessageSchema = y.object({ text: rules.text(4000).required('Write a message') });
