/** The forms' rules: the same as the server's, which checks everything again (scopes and events against its own lists). */
import { z } from '@dashapp/platform-ui';

export const MAX_NAME_LENGTH = 80;
export const MAX_PER_MINUTE = 6000;

const name = (what: string) => z.string().trim().min(1, `${what} is required`).max(MAX_NAME_LENGTH, `${what} must be ${MAX_NAME_LENGTH} characters or less`);
const notes = z.string().trim().max(10_000, 'Notes are at most 10,000 characters');
/** A day from today on, or nothing. */
const lastDay = (today: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date like 2026-12-31.')
    .refine((v) => v === '' || v >= today, 'Pick today or a later day.')
    .transform((v) => v || null);

export const keySchema = (today: string) =>
  z.object({ name: name('Key name'), client: z.string().trim().transform((v) => v || null), scopes: z.array(z.string()), expiresOn: lastDay(today), notes });
export type KeyDraft = { name: string; client: string; scopes: string[]; expiresOn: string; notes: string };

export const clientSchema = (today: string) =>
  z.object({
    name: name('Client name'),
    owner: z.string().trim().max(200, 'Use at most 200 characters'),
    contactEmail: z.string().trim().refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter an email address like name@example.com.'),
    environment: z.enum(['sandbox', 'production']),
    scopes: z.array(z.string()),
    rateLimit: z
      .string()
      .trim()
      .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= MAX_PER_MINUTE, `Use a whole number from 1 to ${MAX_PER_MINUTE}.`)
      .transform(Number),
    notes,
    expiresOn: lastDay(today),
  });
export type ClientDraft = { name: string; owner: string; contactEmail: string; environment: string; scopes: string[]; rateLimit: string; notes: string; expiresOn: string };

const isHttps = (v: string) => URL.canParse(v) && new URL(v).protocol === 'https:';

export const webhookSchema = z.object({
  name: name('Webhook name'),
  url: z.string().trim().min(1, 'The address is required').refine((v) => v === '' || isHttps(v), 'Use a full https address, such as https://api.example.com/hooks.'),
  events: z.array(z.string()).min(1, 'Choose at least one event.').max(30, 'Choose at most 30 events, or all events of a module.'),
});
export type WebhookDraft = { name: string; url: string; events: string[] };
