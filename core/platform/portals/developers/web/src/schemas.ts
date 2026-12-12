/** The new-key form's rules: the same as the server's (name required, at most 80 characters; known scopes; expiry from today). */
import { z } from '@dashapp/platform-ui';

export const MAX_NAME_LENGTH = 80;
export const SCOPES = ['read', 'write', 'delete', 'files', 'events', 'webhooks', 'admin'] as const;

export const keySchema = (today: string) =>
  z.object({
    name: z.string().trim().min(1, 'Key name is required').max(MAX_NAME_LENGTH, `Key name must be ${MAX_NAME_LENGTH} characters or less`),
    client: z.string().trim().transform((v) => v || null),
    scopes: z.array(z.enum(SCOPES)),
    expiresOn: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date like 2026-12-31.')
      .refine((v) => v === '' || v >= today, 'Pick today or a later day.')
      .transform((v) => v || null),
    notes: z.string().trim().max(10_000, 'Notes are at most 10,000 characters'),
  });

export type KeyDraft = { name: string; client: string; scopes: string[]; expiresOn: string; notes: string };
