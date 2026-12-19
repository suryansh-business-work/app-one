/** The forms of the AI pages, checked the way the server checks them. */
import { z } from '@dashapp/platform-ui';

const MAX_USD = 100000;
const NOTE = z.string().trim().max(300, 'Use 300 characters at most.');

/** A text box holding a number: blank is "not set", anything else must be a number. */
const amount = (min: number, required: boolean) =>
  z.string().trim().superRefine((s, ctx) => {
    if (!s) {
      if (required) ctx.addIssue({ code: 'custom', message: 'Enter an amount.' });
      return;
    }
    const n = Number(s);
    if (!Number.isFinite(n)) ctx.addIssue({ code: 'custom', message: 'Enter a number.' });
    else if (n < min) ctx.addIssue({ code: 'custom', message: `Enter ${min} or more.` });
    else if (n > MAX_USD) ctx.addIssue({ code: 'custom', message: `Enter ${MAX_USD} or less.` });
  });

export const toNumber = (s: string): number | null => (s.trim() ? Number(s) : null);

export const limitSchema = z.object({
  limitUsd: amount(0, false),
  limitTokens: z.string().trim().refine((s) => !s || (Number.isInteger(Number(s)) && Number(s) >= 1), 'Enter a whole number of 1 or more.'),
  unlimited: z.boolean(),
  note: NOTE,
});
export type LimitForm = z.input<typeof limitSchema>;

export const extraSchema = z.object({ amountUsd: amount(0.01, true), note: NOTE });
export type ExtraForm = z.input<typeof extraSchema>;

export const requestSchema = z.object({
  amountUsd: z.string().trim().superRefine((s, ctx) => {
    const n = Number(s);
    if (!s || !Number.isFinite(n)) ctx.addIssue({ code: 'custom', message: 'Enter an amount in USD' });
    else if (n < 0.01) ctx.addIssue({ code: 'custom', message: 'Enter at least 0.01 USD' });
    else if (n > MAX_USD) ctx.addIssue({ code: 'custom', message: `The most you can ask for is ${MAX_USD} USD` });
  }),
  reason: z.string().trim()
    .min(10, 'Say what you need it for in at least 10 characters')
    .max(500, 'The reason can be 500 characters at most'),
});
export type RequestForm = z.input<typeof requestSchema>;

export const decisionSchema = z.object({
  approve: z.boolean(),
  amountUsd: z.string(),
  mode: z.enum(['this-period', 'always']),
  note: NOTE,
}).superRefine((v, ctx) => {
  if (v.approve) {
    const n = Number(v.amountUsd);
    if (!v.amountUsd.trim() || !Number.isFinite(n)) ctx.addIssue({ code: 'custom', path: ['amountUsd'], message: 'Enter a number.' });
    else if (n < 0.01) ctx.addIssue({ code: 'custom', path: ['amountUsd'], message: 'Enter 0.01 or more.' });
    else if (n > MAX_USD) ctx.addIssue({ code: 'custom', path: ['amountUsd'], message: `Enter ${MAX_USD} or less.` });
  } else if (!v.note.trim()) {
    ctx.addIssue({ code: 'custom', path: ['note'], message: 'Say why you decline.' });
  }
});
export type DecisionForm = z.input<typeof decisionSchema>;

export const targetSchema = z.object({
  scope: z.enum(['person', 'channel', 'app']),
  target: z.string().trim().min(1, 'Enter who or what the limit is for.'),
}).superRefine((v, ctx) => {
  if (v.scope === 'person' && !/^[^@\s]+@[^@\s]+$/.test(v.target)) ctx.addIssue({ code: 'custom', path: ['target'], message: "Enter the person's email." });
  if (v.scope === 'app' && v.target.length > 60) ctx.addIssue({ code: 'custom', path: ['target'], message: 'Enter the app or portal id, e.g. crm.' });
});

export const settingsSchema = z.object({
  enabled: z.boolean(),
  period: z.enum(['day', 'week', 'month']),
  defaultPersonUsd: amount(0, true),
  defaultPersonTokens: z.string().trim().refine((s) => !s || (Number.isInteger(Number(s)) && Number(s) >= 1), 'Enter a whole number of 1 or more.'),
  defaultChannelUsd: amount(0, true),
  exemptFeatures: z.string(),
  emailAdmins: z.boolean(),
  emailPeople: z.boolean(),
  alertEmails: z.string().refine(
    (s) => s.split(/[\s,]+/).filter(Boolean).every((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)),
    'Enter email addresses separated by commas.',
  ),
  utcOffsetMinutes: z.string().trim().refine((s) => /^-?\d+$/.test(s) && Number(s) >= -720 && Number(s) <= 840, 'Enter minutes from UTC between -720 and 840, e.g. 330 for India.'),
  keepCallsDays: z.string().trim().refine((s) => /^\d+$/.test(s) && Number(s) >= 35 && Number(s) <= 730, 'Enter a whole number of days from 35 to 730.'),
  keepTexts: z.boolean(),
});
export type SettingsForm = z.input<typeof settingsSchema>;

/** A prompt of the library. */
export const promptSchema = z.object({
  title: z.string().trim().min(1, 'Give it a title.').max(200, 'Use 200 characters at most.'),
  kind: z.enum(['feature', 'library']),
  key: z.string().trim().refine((s) => !s || /^[a-z][a-z0-9_.-]{1,63}$/.test(s), 'Use lowercase letters, digits, dots, dashes or underscores.'),
  role: z.enum(['system', 'user']),
  category: z.string(),
  description: z.string().trim().max(2000, 'Use 2000 characters at most.'),
  model: z.string().trim().max(120, 'Use 120 characters at most.'),
  status: z.enum(['draft', 'approved']),
  tags: z.string(),
  prompt: z.string().trim().min(1, 'Write the prompt.').max(20000, 'Use 20000 characters at most.'),
});
export type PromptForm = z.input<typeof promptSchema>;
/** A new one: an AI feature finds its prompt by the key. */
export const newPromptSchema = promptSchema.refine((p) => p.kind === 'library' || p.key, { path: ['key'], message: 'Give the key the AI feature reads it by.' });

/** A rate card: USD per million tokens. */
export const rateSchema = z.object({
  model: z.string().trim().min(1, 'Model is required').max(120, 'Use 120 characters at most.'),
  provider: z.string(),
  inputPer1m: z.string().trim().superRefine((s, ctx) => {
    if (!s || !Number.isFinite(Number(s))) ctx.addIssue({ code: 'custom', message: 'Enter a number' });
    else if (Number(s) < 0) ctx.addIssue({ code: 'custom', message: 'Cannot be negative' });
  }),
  outputPer1m: z.string().trim().superRefine((s, ctx) => {
    if (!s || !Number.isFinite(Number(s))) ctx.addIssue({ code: 'custom', message: 'Enter a number' });
    else if (Number(s) < 0) ctx.addIssue({ code: 'custom', message: 'Cannot be negative' });
  }),
});
export type RateForm = z.input<typeof rateSchema>;

/** The upload notice people see, and the prompt the image check uses. */
export const monitoringSchema = z.object({
  chipEnabled: z.boolean(),
  chipLabel: z.string().trim().max(80, 'Use 80 characters at most.'),
  dialogTitle: z.string().trim().max(160, 'Use 160 characters at most.'),
  dialogIntro: z.string().trim().max(1000, 'Use 1000 characters at most.'),
  dialogPoints: z.string().superRefine((s, ctx) => {
    const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length > 12) ctx.addIssue({ code: 'custom', message: 'Use 12 points at most.' });
    else if (lines.some((l) => l.length > 300)) ctx.addIssue({ code: 'custom', message: 'Keep each point to 300 characters.' });
  }),
  dialogFootnote: z.string().trim().max(500, 'Use 500 characters at most.'),
  dismissLabel: z.string().trim().max(60, 'Use 60 characters at most.'),
  scanModel: z.string().trim().max(120, 'Use 120 characters at most.'),
  imagePromptText: z.string().trim()
    .min(1, 'Write the prompt the image check uses.')
    .min(20, 'Use at least 20 characters.')
    .max(20000, 'Use 20000 characters at most.'),
});
export type MonitoringForm = z.input<typeof monitoringSchema>;

export const newFlowSchema = z.object({
  name: z.string().trim().min(1, 'Name the flow').max(120, 'Use 120 characters at most.'),
  channel: z.enum(['whatsapp', 'email']),
  description: z.string().trim().max(1000, 'Use 1000 characters at most.'),
});
export type NewFlowForm = z.input<typeof newFlowSchema>;

export const testSchema = z.object({
  contactName: z.string().trim().max(120, 'Use 120 characters at most.'),
  contactEmail: z.string().trim().refine((s) => !s || /^[^@\s]+@[^@\s]+$/.test(s), 'Enter an email address.'),
  contactPhone: z.string().trim(),
  subject: z.string().trim(),
  text: z.string().trim().min(1, 'Write the test message.').max(4000, 'Use 4000 characters at most.'),
  replies: z.string(),
});
export type TestForm = z.input<typeof testSchema>;

export const runSchema = testSchema.pick({ contactName: true }).extend({
  contactEmail: z.string().trim().regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter an email address.'),
  text: z.string().trim().max(4000, 'Use 4000 characters at most.'),
});
export type RunForm = z.input<typeof runSchema>;

export const testContactsSchema = z.object({ testContacts: z.array(z.string()).max(50, 'List 50 contacts at most.') });
