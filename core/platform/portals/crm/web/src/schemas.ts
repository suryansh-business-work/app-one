/**
 * The forms' rules: the same limits and messages the CRM server checks, so a request it would refuse is caught
 * here first.
 */
import { z } from '@dashapp/platform-ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tooLong = (what: string, max: number) => `Keep the ${what} under ${max} characters`;

export const stageSchema = z.object({
  key: z.string(),
  name: z.string().trim().min(1, 'Give the stage a name').max(40, tooLong('name', 40)),
  description: z.string().max(240, tooLong('description', 240)),
  exitCriteria: z.string().max(500, tooLong('exit criteria', 500)),
  tone: z.string(),
  phase: z.enum(['marketing', 'sales']),
  outcome: z.enum(['open', 'won', 'lost']),
  probability: z.number().min(0, 'Between 0 and 100').max(100, 'Between 0 and 100').nullable(),
  targetDays: z.number().int('Whole days').min(1, 'At least 1 day').max(365, 'At most 365 days').nullable(),
});

/** The whole list: 2 to 20 stages, unique names, at least one open, one won and one lost stage. */
export const stagesSchema = z
  .array(stageSchema)
  .min(2, 'Keep at least 2 stages')
  .max(20, 'Use at most 20 stages')
  .superRefine((stages, ctx) => {
    const seen = new Map<string, number>();
    stages.forEach((s, i) => {
      const k = s.name.trim().toLowerCase();
      if (k && seen.has(k)) ctx.addIssue({ code: 'custom', path: [i, 'name'], message: 'Two stages cannot share a name' });
      seen.set(k, i);
    });
    for (const outcome of ['open', 'won', 'lost'] as const) {
      if (!stages.some((s) => s.outcome === outcome)) ctx.addIssue({ code: 'custom', path: [], message: `Add at least one ${outcome} stage` });
    }
  });

export const fieldSchema = z
  .object({
    label: z.string().trim().min(1, 'Label is required').max(80, tooLong('label', 80)).refine((v) => /[\p{L}\p{N}]/u.test(v), 'Label must contain letters or numbers.'),
    kind: z.enum(['text', 'textarea', 'number', 'boolean', 'date', 'select']),
    options: z.array(z.object({ value: z.string(), label: z.string() })),
    hint: z.string().max(200, tooLong('hint', 200)),
    placeholder: z.string().max(200, tooLong('placeholder', 200)),
  })
  .refine((f) => f.kind !== 'select' || f.options.some((o) => o.label.trim()), { message: 'Add at least one option for a Select field.', path: ['options'] });

export const emailSettingsSchema = z.object({
  fromName: z.string().trim().max(80, 'Keep the sender name under 80 characters'),
  replyTo: z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter a valid email'),
  signature: z.string().max(2000, 'Keep the signature under 2000 characters'),
  footer: z.string().max(1000, 'Keep the footer under 1000 characters'),
});

export const evidenceSchema = z.object({
  status: z.enum(['verified', 'pending', 'failed']),
  note: z.string().max(500, 'Keep the note under 500 characters'),
  source: z.string().trim().refine((v) => !v || /^https?:\/\//.test(v), 'Enter a full link starting with https://'),
});

export const emailSchema = z.string().trim().min(1, 'Enter an email address').refine((v) => EMAIL.test(v), 'Enter a valid email address');

export const moveSchema = z.object({
  ids: z.array(z.string()).min(1, 'Pick at least one lead to move.').max(100, 'Move at most 100 leads at a time.'),
  from: z.string(),
  to: z.string().min(1, 'Pick the lead type to move them to.'),
  reason: z.string().max(300, 'Keep the reason under 300 characters.'),
}).refine((v) => v.from !== v.to, { message: 'Pick a different lead type to move the leads to.', path: ['to'] });

export const rejectSchema = z.object({ note: z.string().max(300, 'Keep the reason under 300 characters.') });

export const reminderSchema = z.object({
  title: z.string().trim().min(1, 'Say what to do').max(200, tooLong('title', 200)),
  dueAt: z.string().min(1, 'Pick when it is due'),
  notes: z.string().max(2000, tooLong('notes', 2000)),
});

export const broadcastSchema = z
  .object({
    name: z.string().trim().min(1, 'Name the broadcast').max(120, tooLong('name', 120)),
    channel: z.enum(['email', 'sms', 'whatsapp']),
    template: z.string(),
    subject: z.string().max(300, tooLong('subject', 300)),
    message: z.string().max(5000, tooLong('message', 5000)),
    audienceType: z.string(),
    audienceStage: z.string(),
  })
  .refine((b) => b.template || b.message.trim(), { message: 'Write a message first.', path: ['message'] })
  .refine((b) => b.channel !== 'email' || b.template || b.subject.trim(), { message: 'Add a subject for an email broadcast.', path: ['subject'] });

/** Criterion and sub-criterion names and limits; the totals are checked by the server's validator. */
export const criterionSchema = z.object({
  name: z.string().trim().min(1, 'Give the criterion a name').max(80, tooLong('name', 80)),
  weightage: z.number().min(0, 'Weightage cannot be negative').max(100, 'Weightage is at most 100'),
  guidance: z.string().max(300, tooLong('guidance', 300)),
});
