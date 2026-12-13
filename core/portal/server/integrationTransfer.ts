import { createCipheriv, createDecipheriv, randomBytes, scrypt, type ScryptOptions } from 'node:crypto';
import { z } from 'zod';
import { buildSchema } from './catalog/schema.ts';
import { envKeysFor, fieldsFor, getDef, isSecret, type IntegrationDef, type Scope, type SlotId } from './catalog/index.ts';
import { HttpError } from './validate.ts';

/**
 * The download/upload file of integration settings. Pure functions only (no database), so they can be tested alone.
 *
 * Without a passphrase a file never holds secrets: it lists which secrets were saved, and importing it keeps the
 * secrets already saved. With a passphrase (12+ characters) each environment's secrets are sealed with AES-256-GCM
 * under a key derived with scrypt, bound to the integration and environment (AAD), so a sealed block cannot be moved.
 */

export const FORMAT = 'dashapp.superadmin.integrations';
export const MIN_PASSPHRASE = 12;
export const KDF = { alg: 'scrypt' as const, N: 2 ** 15, r: 8, p: 1 };
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const WRONG_PASSPHRASE = 'The passphrase is wrong, or the file was changed after it was downloaded.';

const envSchema = z.object({
  values: z.record(z.string(), z.string().max(20_000)),
  secretKeys: z.array(z.string().max(80)).max(50),
  sealed: z.string().max(200_000).optional(),
});

export const transferFileSchema = z.object({
  format: z.literal(FORMAT, { error: `Not an integrations file (format must be ${FORMAT})` }),
  version: z.literal(1, { error: 'Unsupported file version; download the file again' }),
  scope: z.enum(['global', 'app']),
  exportedAt: z.string().max(40),
  exportedBy: z.string().max(254),
  secrets: z.enum(['none', 'sealed']),
  kdf: z.object({
    alg: z.literal('scrypt'), salt: z.string().min(16).max(200),
    // Bounded so a crafted file cannot make the server spend minutes or gigabytes deriving a key.
    N: z.number().int().min(2 ** 14).max(2 ** 17), r: z.number().int().min(8).max(16), p: z.number().int().min(1).max(4),
  }).optional(),
  integrations: z.array(z.object({
    id: z.string().min(1).max(40),
    enabled: z.boolean(),
    isDefault: z.boolean(),
    mode: z.enum(['inherit', 'override']).optional(),
    envs: z.record(z.string(), envSchema),
  })).max(500),
});

export type TransferFile = z.infer<typeof transferFileSchema>;
export type TransferEntry = TransferFile['integrations'][number];
export type Kdf = NonNullable<TransferFile['kdf']>;

export const aadFor = (id: string, env: string) => `${FORMAT}|${id}|${env}`;

export async function deriveKey(passphrase: string, kdf: Pick<Kdf, 'salt' | 'N' | 'r' | 'p'>): Promise<Buffer> {
  const options: ScryptOptions = { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * kdf.N * kdf.r + 1024 * 1024 };
  return new Promise((resolve, reject) => {
    scrypt(passphrase, Buffer.from(kdf.salt, 'base64'), KEY_BYTES, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export function newKdf(): Kdf {
  return { ...KDF, salt: randomBytes(16).toString('base64') };
}

/** AES-256-GCM: base64 of iv ‖ ciphertext ‖ tag. */
export function seal(key: Buffer, aad: string, plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64');
}

/** Opens a sealed block; throws a 400 with WRONG_PASSPHRASE when the key, the AAD or the bytes do not match. */
export function open(key: Buffer, aad: string, sealed: string): string {
  const raw = Buffer.from(sealed, 'base64');
  if (raw.length < IV_BYTES + TAG_BYTES) throw new HttpError(400, WRONG_PASSPHRASE);
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    return Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    throw new HttpError(400, WRONG_PASSPHRASE);
  }
}

/** Opens and checks one environment's sealed secrets: a JSON object of strings. */
export function openSecrets(key: Buffer, id: string, env: string, sealed: string): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(open(key, aadFor(id, env), sealed));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, WRONG_PASSPHRASE);
  }
  const result = z.record(z.string(), z.string().max(20_000)).safeParse(parsed);
  if (!result.success) throw new HttpError(400, WRONG_PASSPHRASE);
  return result.data;
}

/** A validated entry, ready to apply: per environment the full form input (values and any unsealed secrets). */
export type PlannedEntry = { def: IntegrationDef; entry: TransferEntry; inputs: Record<string, Record<string, string>> };

const issueText = (error: z.ZodError) => error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`).slice(0, 5).join('; ');

/** Parses the uploaded JSON. Throws a 400 naming the first problems. */
export function parseTransferFile(file: unknown): TransferFile {
  const result = transferFileSchema.safeParse(file);
  if (!result.success) throw new HttpError(400, `The file is not a valid integrations file. ${issueText(result.error)}`);
  return result.data;
}

/**
 * Checks the whole file against the catalog for a scope and opens sealed secrets. Every problem is a 400 before
 * anything is written, so an invalid file never half-applies.
 */
export async function planImport(file: TransferFile, scope: Scope, passphrase: string | undefined): Promise<PlannedEntry[]> {
  if (file.scope !== scope) throw new HttpError(400, `This file holds ${file.scope === 'global' ? 'global' : 'app'} settings; upload it on the ${file.scope === 'global' ? 'global Integrations page' : 'app’s Integrations tab'}.`);
  let key: Buffer | null = null;
  if (file.secrets === 'sealed') {
    if (!file.kdf) throw new HttpError(400, 'The file says its secrets are sealed but has no key settings (kdf).');
    if (!passphrase) throw new HttpError(400, 'This file holds sealed secrets. Enter the passphrase it was downloaded with.');
    key = await deriveKey(passphrase, file.kdf);
  }
  const seen = new Set<string>();
  const defaults = new Map<SlotId, string>();
  const planned: PlannedEntry[] = [];
  for (const entry of file.integrations) {
    const def = getDef(entry.id);
    if (!def?.scopes.includes(scope)) throw new HttpError(400, `Unknown integration in the file: ${entry.id}`);
    if (seen.has(entry.id)) throw new HttpError(400, `${def.name} appears twice in the file`);
    seen.add(entry.id);
    if (entry.isDefault) {
      const other = defaults.get(def.slot);
      if (other) throw new HttpError(400, `${getDef(other)?.name ?? other} and ${def.name} are both marked as the default of the same slot`);
      defaults.set(def.slot, entry.id);
    }
    const fields = fieldsFor(def, scope);
    const valueKeys = new Set(fields.filter((field) => !isSecret(field)).map((field) => field.key));
    const secretKeys = new Set(fields.filter(isSecret).map((field) => field.key));
    const schema = buildSchema(def, scope, { blankSecretsAllowed: true, override: scope === 'app' });
    const inputs: Record<string, Record<string, string>> = {};
    for (const [env, block] of Object.entries(entry.envs)) {
      if (!(envKeysFor(def) as string[]).includes(env)) throw new HttpError(400, `${def.name} has no ${env} settings`);
      const unknown = [...Object.keys(block.values).filter((k) => !valueKeys.has(k)), ...block.secretKeys.filter((k) => !secretKeys.has(k))];
      if (unknown.length) throw new HttpError(400, `${def.name} (${env}): unknown fields ${unknown.join(', ')}`);
      let secrets: Record<string, string> = {};
      if (block.sealed) {
        if (!key) throw new HttpError(400, `${def.name} (${env}) has sealed secrets but the file says it has none`);
        secrets = openSecrets(key, entry.id, env, block.sealed);
        const extra = Object.keys(secrets).filter((k) => !secretKeys.has(k));
        if (extra.length) throw new HttpError(400, `${def.name} (${env}): unknown secrets ${extra.join(', ')}`);
      }
      const result = schema.safeParse({ ...block.values, ...secrets });
      if (!result.success) throw new HttpError(400, `${def.name} (${env}): ${issueText(result.error)}`);
      inputs[env] = result.data;
    }
    planned.push({ def, entry, inputs });
  }
  return planned;
}

/** One exported integration. `plain` holds decrypted secrets per environment, sealed only when a key is given. */
export function exportEntry(
  def: IntegrationDef, scope: Scope,
  saved: { enabled: boolean; isDefault: boolean; mode?: 'inherit' | 'override'; envs: Record<string, { values: Record<string, string>; secrets: Record<string, string> }> },
  key: Buffer | null,
): TransferEntry {
  const envs: TransferEntry['envs'] = {};
  const secretFields = new Set(fieldsFor(def, scope).filter(isSecret).map((field) => field.key));
  for (const [env, block] of Object.entries(saved.envs)) {
    const secrets = Object.fromEntries(Object.entries(block.secrets).filter(([k]) => secretFields.has(k)));
    envs[env] = { values: block.values, secretKeys: Object.keys(secrets), ...(key && Object.keys(secrets).length ? { sealed: seal(key, aadFor(def.id, env), JSON.stringify(secrets)) } : {}) };
  }
  return { id: def.id, enabled: saved.enabled, isDefault: saved.isDefault, ...(scope === 'app' && saved.mode ? { mode: saved.mode } : {}), envs };
}
