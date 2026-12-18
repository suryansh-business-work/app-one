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

/** The whole list: 2 to 20 stages and unique names (the outcome rules are `listIssues` in LeadStages). */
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
  });

export const fieldSchema = z
  .object({
    label: z.string().trim().min(1, 'Label is required').max(80, tooLong('label', 80)).refine((v) => /[\p{L}\p{N}]/u.test(v), 'Label must contain letters or numbers.'),
    kind: z.enum(['text', 'textarea', 'number', 'boolean', 'date', 'select']),
    options: z.array(z.object({ value: z.string(), label: z.string() })),
    optionList: z.string(),
    hint: z.string().max(200, tooLong('hint', 200)),
    placeholder: z.string().max(200, tooLong('placeholder', 200)),
  })
  .refine((f) => f.kind !== 'select' || f.optionList !== '' || f.options.some((o) => o.label.trim()), { message: 'Add at least one option for a Select field.', path: ['options'] });

export const emailSettingsSchema = z.object({
  fromName: z.string().trim().max(80, 'Keep the sender name under 80 characters'),
  replyTo: z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter a valid email'),
  signature: z.string().max(2000, 'Keep the signature under 2000 characters'),
  footer: z.string().max(1000, 'Keep the footer under 1000 characters'),
});
