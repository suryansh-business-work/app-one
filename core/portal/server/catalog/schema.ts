import { z } from 'zod';
import { fieldsFor, isSecret, type FieldSpec, type IntegrationDef, type Scope } from './types.ts';

const recordSchema = z.object({
  type: z.enum(['A', 'AAAA', 'CNAME', 'TXT', 'MX']),
  name: z.string().trim().toLowerCase().min(1, 'Enter a name').max(253).regex(/^(\*\.)?([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)*[a-z0-9-]{1,63}$/, 'Enter a host name such as api.example.com'),
  content: z.string().trim().min(1, 'Enter a value').max(2048),
  proxied: z.boolean(),
  priority: z.number().int().min(0).max(65535).optional(),
}).superRefine((record, ctx) => {
  const ipv4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  if (record.type === 'A' && !ipv4.test(record.content)) ctx.addIssue({ code: 'custom', path: ['content'], message: 'Enter an IPv4 address' });
  if (record.type === 'AAAA' && !record.content.includes(':')) ctx.addIssue({ code: 'custom', path: ['content'], message: 'Enter an IPv6 address' });
  if ((record.type === 'TXT' || record.type === 'MX') && record.proxied) ctx.addIssue({ code: 'custom', path: ['proxied'], message: 'TXT and MX records cannot be proxied' });
});

export const recordsSchema = z.array(recordSchema).max(50);

/** Values arrive from forms as strings; booleans as "true"/"false" and records as a JSON string. */
function fieldSchema(field: FieldSpec, blankAllowed: boolean): z.ZodType<string> {
  const pattern = field.pattern ? new RegExp(field.pattern) : null;
  // A missing field counts as blank, so optional inputs can be omitted from requests.
  const base = z.preprocess((value) => value ?? '', z.string().trim().max(field.type === 'multiline-secret' ? 20_000 : 2000));
  return base.superRefine((value, ctx) => {
    if (value === '') {
      if (field.required && !blankAllowed) ctx.addIssue({ code: 'custom', message: `Enter ${field.label.toLowerCase()}` });
      return;
    }
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (pattern && !pattern.test(value)) return fail(field.patternMessage ?? `Check the format of ${field.label.toLowerCase()}`);
    if (field.type === 'url' && !z.url().safeParse(value).success) return fail('Enter a full URL starting with https://');
    if (field.type === 'email' && !z.email().safeParse(value).success) return fail('Enter a valid email address');
    if (field.type === 'number' && !/^\d+$/.test(value)) return fail('Enter a whole number');
    if (field.type === 'boolean' && value !== 'true' && value !== 'false') return fail('Choose yes or no');
    if (field.type === 'select' && !field.options?.some((option) => option.value === value)) return fail('Choose one of the options');
    if (field.type === 'records') {
      try {
        const parsed = recordsSchema.safeParse(JSON.parse(value));
        if (!parsed.success) fail(parsed.error.issues.map((issue) => `Record ${Number(issue.path[0]) + 1}: ${issue.message}`).join('; '));
      } catch {
        fail('Records are not valid JSON');
      }
    }
  });
}

/**
 * Builds the validation schema for one integration from its field specs.
 * `blankSecretsAllowed`: blank secret fields keep the saved value. `override`: app overrides may leave any field blank to inherit.
 */
export function buildSchema(def: IntegrationDef, scope: Scope, options: { blankSecretsAllowed: boolean; override: boolean }) {
  const shape: Record<string, z.ZodType<string>> = {};
  for (const field of fieldsFor(def, scope)) {
    shape[field.key] = fieldSchema(field, options.override || (options.blankSecretsAllowed && isSecret(field)));
  }
  return z.object(shape);
}

export function buildTestInputSchema(def: IntegrationDef) {
  const shape: Record<string, z.ZodType<string>> = {};
  for (const field of def.testInputs ?? []) shape[field.key] = fieldSchema(field, false);
  return z.object(shape);
}
