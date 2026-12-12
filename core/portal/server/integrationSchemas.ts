import { z } from 'zod';

/** Per-project release settings and the create-app wizard. Integration fields live in the catalog (server/catalog). */
const appIdentifier = z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/, 'Use reverse-domain form, for example com.example.petcare');
const channelId = z.string().trim().regex(/^([CG][A-Z0-9]{8,})?$/, 'Enter a channel ID such as C0123456789, or leave it blank to use the default');
const host = z.string().trim().toLowerCase().regex(/^(([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})?$/, 'Enter a host name such as api.example.com');

export const releaseConfigSchema = z.object({
  iosBundleId: appIdentifier,
  androidPackage: appIdentifier.refine((value) => !value.includes('-'), 'Android package names cannot contain hyphens'),
  githubRepo: z.string().trim().regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/, 'Enter owner/repository'),
  branch: z.string().trim().min(1).max(100).regex(/^[\w./-]+$/, 'Enter a branch name'),
  slackChannelId: channelId,
});

export const releaseTriggerSchema = z.object({
  platform: z.enum(['android', 'ios', 'all']),
  track: z.enum(['test', 'production']),
  rolloutPercent: z.number().int().min(1).max(100),
  confirmName: z.string().max(80).optional(),
});

const domainsSchema = z.object({ appDomain: host, apiDomain: host });

/** What the user asks the agent to build or change. Saved as a brief file, never passed on the command line. */
export const promptSchema = z
  .string()
  .trim()
  .min(10, 'Describe it in at least 10 characters')
  .max(8000, 'Use 8,000 characters or fewer')
  .refine((value) => !value.includes('\0'), 'Remove control characters');

/** Extra create-app inputs from the wizard. */
export const createAppExtrasSchema = z.object({
  slackChannelId: channelId,
  integrations: z.array(z.string().regex(/^[a-z0-9-]{2,40}$/)).max(40).default([]),
  domains: z.object({ staging: domainsSchema, production: domainsSchema }).optional(),
});

export type ReleaseConfigInput = z.infer<typeof releaseConfigSchema>;
export type ReleaseTriggerInput = z.infer<typeof releaseTriggerSchema>;
export type CreateAppExtras = z.infer<typeof createAppExtrasSchema>;
