/**
 * The forms' rules: the same limits and messages the Tech server checks, so a request it would refuse is caught here
 * first.
 */
import { y, z } from '@dashapp/platform-ui';

const tooLong = (max: number) => `Use at most ${max} characters.`;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emails = (v: string) => v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
const firstBadEmail = (v: string) => emails(v).find((e) => !EMAIL.test(e));

export const ENVIRONMENTS = ['development', 'staging', 'production'] as const;
export const ENVIRONMENT_LABELS: Record<string, string> = { development: 'Development', staging: 'Staging', production: 'Production' };

// ---- Feature flags ----

const emailList = z.string().superRefine((v, ctx) => {
  const bad = firstBadEmail(v);
  if (bad) ctx.addIssue({ code: 'custom', message: `"${bad}" is not an email address.` });
});

export const flagSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Key is required')
    .max(60, 'Key must be 60 characters or fewer')
    .regex(/^[a-z0-9]+([-_][a-z0-9]+)*$/, 'Key may contain lowercase letters, digits, dashes and underscores'),
  name: z.string().trim().min(1, 'Name is required').max(120, 'Name must be 120 characters or fewer'),
  description: z.string().trim().max(500, tooLong(500)),
  enabled: z.boolean(),
  group: z.string().nullable(),
  rolloutPercent: z.number({ message: 'Use a share from 0 to 100.' }).min(0, 'Use a share from 0 to 100.').max(100, 'Use a share from 0 to 100.'),
  environments: z.array(z.enum(ENVIRONMENTS)),
  includeEmails: emailList,
  includeDomains: z.array(z.string().trim().toLowerCase().refine((d) => d.replace(/^@/, '').includes('.') && !d.includes(' '), 'Use email domains such as example.com.')),
  excludeEmails: emailList,
  owner: z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter an email address.'),
  removeBy: z.string().trim().refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date.'),
  protected: z.boolean(),
});
export type FlagDraft = z.input<typeof flagSchema>;

export const evaluateSchema = z.object({
  email: z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter an email address like name@example.com.'),
  environment: z.string(),
});

// ---- Rate-limit rules ----

export const SURFACES = ['native', 'mweb', 'portal', 'admin-portal', 'website', 'api', 'server', 'unknown'] as const;
export const CHANNELS = ['graphql', 'rest', 'socket'] as const;
export const KEYS = ['ip', 'user', 'device', 'ip-user', 'api-key', 'system', 'global'] as const;
export const ALGORITHMS = ['fixed-window', 'sliding-window', 'token-bucket'] as const;
export const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const;

const whole = (min: number, max: number, minMessage: string) =>
  z.number({ message: 'Use whole numbers.' }).int('Use whole numbers.').min(min, minMessage).max(max, `Use at most ${max}.`);

export const ruleSchema = z
  .object({
    name: z.string().trim().min(3, 'Give the rule a name of at least 3 characters.').max(80, tooLong(80)),
    description: z.string().trim().max(400, tooLong(400)),
    enabled: z.boolean(),
    mode: z.enum(['enforce', 'monitor']),
    priority: whole(0, 10_000, 'Use 0 or more.'),
    surface: z.enum(['all', ...SURFACES]),
    app: z.string().trim().min(1, 'Name the app, or * for every app.').max(40, tooLong(40)),
    channel: z.enum(['all', ...CHANNELS]),
    audience: z.enum(['all', 'anonymous', 'authenticated']),
    operations: z.string().max(600, tooLong(600)),
    operationType: z.enum(['all', 'query', 'mutation', 'subscription']),
    paths: z.string().max(600, tooLong(600)),
    methods: z.array(z.enum(METHODS)),
    keyBy: z.enum(KEYS),
    algorithm: z.enum(ALGORITHMS),
    limit: whole(1, 1_000_000, 'Allow at least 1.'),
    windowSeconds: whole(1, 86_400, 'Allow at least 1.'),
    burst: whole(0, 1_000_000, 'Use 0 or more.'),
    blockSeconds: whole(0, 86_400, 'Use 0 or more.'),
    exemptRoles: z.array(z.string().trim().min(1)),
    exemptIps: z.string().max(600, tooLong(600)),
    message: z.string().trim().max(300, tooLong(300)),
    notifyTeam: z.boolean(),
  })
  // "60 a minute with a burst of 20" must not quietly enforce 60.
  .refine((v) => v.algorithm === 'token-bucket' || v.burst === 0, { message: 'A burst only applies to the token bucket.', path: ['burst'] });
export type RuleDraft = z.input<typeof ruleSchema>;

export const simulateSchema = z.object({
  offsets: z
    .string()
    .transform((v) => v.split(/[\s,]+/).filter(Boolean).map(Number))
    .pipe(
      z
        .array(z.number().int('Use whole milliseconds.').min(0, 'Times run from 0 ms.').max(86_400_000, 'Times run up to 86400000 ms.'))
        .min(1, 'Give at least one request time.')
        .max(500, 'Give at most 500 request times.'),
    ),
});

// ---- Settings ----

const IP = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-fA-F:.]*:[0-9a-fA-F:.]*)(\/\d{1,3})?$/;
const ipList = z.string().superRefine((v, ctx) => {
  const bad = v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).find((s) => !IP.test(s));
  if (bad) ctx.addIssue({ code: 'custom', message: `"${bad}" is not an IP address or range.` });
});

const days = (min: number, max: number, unit = 'days') => {
  const say = `Use a whole number of ${unit} from ${min} to ${max}.`;
  return z.coerce.number().int(say).min(min, say).max(max, say);
};
export const rateLimitSettingsSchema = z.object({
  enabled: z.boolean(),
  monitorOnly: z.boolean(),
  exemptRoles: z.array(z.string()),
  allowIps: ipList,
  blockIps: ipList,
  defaultMessage: z.string().trim().min(1, 'Write what a blocked caller is told.').max(300, tooLong(300)),
  headers: z.boolean(),
  logBlocks: z.boolean(),
  logDays: days(1, 365),
  alertAfter: days(1, 100_000, 'refusals'),
});

export const authSettingsSchema = z
  .object({ jwtNoExpiry: z.boolean(), value: z.number().int('Use a whole number.').min(1, 'Use 1 or more.'), unit: z.enum(['m', 'h', 'd']) })
  .transform((v) => ({ jwtNoExpiry: v.jwtNoExpiry, jwtExpiresIn: v.jwtNoExpiry ? null : `${v.value}${v.unit}` }));

export const RETENTION_MIN = 1;
export const RETENTION_MAX = 365;
export const deletionSettingsSchema = z
  .object({
    retentionDays: days(RETENTION_MIN, RETENTION_MAX),
    places: z
      .string()
      .transform((v) => v.split('\n').map((p) => p.trim()).filter(Boolean))
      .refine((v) => v.length <= 20 && v.every((p) => p.length <= 60), 'Use at most 20 places, each of at most 60 characters.'),
    autoComplete: z.boolean(),
  })
  .refine((v) => !v.autoComplete || v.places.length > 0, { message: 'Name the places customers are kept in first, so nobody is forgotten in one.', path: ['places'] });

export const signInSettingsSchema = z.object({ keepDays: days(7, 730), logDays: days(30, 1825), exceptionHours: days(1, 720, 'hours') });

export const backupSettingsSchema = z.object({
  enabled: z.boolean(),
  frequency: z.enum(['daily', 'weekly'], { message: 'Pick daily or weekly.' }),
  timeOfDay: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time such as 03:00.'),
  weekday: z.number().int().min(0, 'Pick a day of the week.').max(6, 'Pick a day of the week.'),
  keepLast: z.coerce.number().int('Keep from 1 to 90 scheduled backups.').min(1, 'Keep from 1 to 90 scheduled backups.').max(90, 'Keep from 1 to 90 scheduled backups.'),
  utcOffset: z.string().regex(/^([+-](0\d|1[0-4]):[0-5]\d|Z)$/i, 'Use an offset such as +05:30 or -04:00.'),
});

// ---- Account deletions and verification requests ----

export const deletionRequestSchema = z.object({
  email: z.string().trim().toLowerCase().regex(EMAIL, 'Enter an email address like name@example.com.'),
  name: z.string().trim().max(200, tooLong(200)),
  reason: z.string().trim().max(1000, tooLong(1000)),
  channel: z.enum(['app', 'website', 'email', 'support']),
});

export const rejectSchema = z.object({ note: z.string().trim().min(1, 'Say why the request is rejected.').max(500, tooLong(500)) });
export const completeSchema = z.object({ note: z.string().trim().max(500, tooLong(500)), purgeLog: z.string().trim().max(8000, tooLong(8000)) });
export const cancelSchema = z.object({ note: z.string().trim().max(500, tooLong(500)) });
export const moveSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a day from today to a year from now.'),
  reason: z.string().trim().min(1, 'Say why, in at most 500 characters.').max(500, 'Say why, in at most 500 characters.'),
});
export const decideSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(300, tooLong(300)) });

// ---- Status page, incidents and keys ----

export const statusPageSettingsSchema = z.object({
  title: z.string().trim().min(1, 'Use from 1 to 80 characters.').max(80, 'Use from 1 to 80 characters.'),
  intro: z.string().trim().max(400, tooLong(400)),
  acceptReports: z.boolean(),
});

const SUMMARY = 'Say what is wrong in one line, at most 150 characters.';
/** What a visitor of the status page reports. */
export const reportSchema = z.object({
  summary: z.string().trim().min(1, SUMMARY).max(150, SUMMARY),
  details: z.string().trim().max(4000, tooLong(4000)),
  email: z.string().trim().refine((v) => !v || EMAIL.test(v), 'Enter an email address like name@example.com.'),
  service: z.string(),
  website: z.string(),
});

export const REPORT_STATES = ['open', 'investigating', 'resolved', 'dismissed'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
/** A closed report says what helped, or why nothing was done. */
export const reportMoveSchema = z
  .object({ status: z.enum(REPORT_STATES), severity: z.enum(SEVERITIES), resolution: z.string().trim().max(4000, tooLong(4000)) })
  .refine((v) => v.resolution || v.status === 'open' || v.status === 'investigating', { message: 'Say what helped, or why nothing is done.', path: ['resolution'] });

export const INCIDENT_STEPS = ['investigating', 'identified', 'monitoring', 'resolved'] as const;
const NEWS = 'Say what is known, in at most 2000 characters.';
export const updateSchema = z.object({ status: z.string(), message: z.string().trim().min(1, NEWS).max(2000, NEWS) });

export const KEY_USES: Record<string, string> = { flags: 'Read feature flags', releases: 'Add releases', 'sign-ins': 'Report sign-ins and ask about exceptions', limits: 'Ask the rate limiter' };
const KEY_NAME = 'Say what it is for, in at most 80 characters.';
export const keySchema = z.object({ name: z.string().trim().min(1, KEY_NAME).max(80, KEY_NAME), use: z.string() });

// ---- Lists filled from what exists ----

const named = (what: string) => y.string().trim().required(`Name the ${what}.`).max(80, `Name the ${what}, in at most 80 characters.`);
const environment = y.string().oneOf(ENVIRONMENTS).required();
export const manifestSchema = y.object({ project: named('project'), text: y.string().trim().required('Paste the whole file.') });

/** The names in an example file (`NAME=value`, also after `export`), each once; what is behind the = is dropped. */
export const keyNamesIn = (text: string) => [...new Set([...text.matchAll(/^[ \t]*(?:export[ \t]+)?([A-Z][A-Z0-9_]*)[ \t]*=/gm)].map((m) => m[1]!))];
export const keyNamesSchema = y.object({
  service: named('service'),
  environment,
  text: y.string().defined().test('names', 'Paste lines such as DATABASE_URL=, at most 500 names.', (v) => {
    const { length } = keyNamesIn(v);
    return length > 0 && length <= 500;
  }),
  present: y.boolean().defined(),
});
export const compareKeysSchema = y.object({ environment });
