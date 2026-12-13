import { z } from 'zod';
import type { PublicUser } from './auth.ts';
import { catalogFor, type EnvKey, type Scope, type SlotId } from './catalog/index.ts';
import { buildEnvDoc, configs, docId, repairDefault, upsert, type EnvDoc } from './integrations.ts';
import { deriveKey, exportEntry, FORMAT, MIN_PASSPHRASE, newKdf, parseTransferFile, planImport, type TransferFile } from './integrationTransfer.ts';
import { decryptSecret } from './secrets.ts';
import { HttpError, parseInput } from './validate.ts';

/** Download and upload of a scope's integration settings (see integrationTransfer.ts for the file and its sealing). */

const passphrase = z.string().min(MIN_PASSPHRASE, `Use a passphrase of at least ${MIN_PASSPHRASE} characters`).max(200);
const exportInput = z.object({ ids: z.array(z.string().max(40)).max(500).optional(), passphrase: passphrase.optional().or(z.literal('').transform(() => undefined)) });
const importInput = z.object({ file: z.unknown(), passphrase: z.string().max(200).optional() });

export async function exportIntegrations(scope: Scope, scopeId: string, body: unknown, user: PublicUser): Promise<TransferFile> {
  const input = parseInput(exportInput, body ?? {});
  const wanted = input.ids ? new Set(input.ids) : null;
  const defs = catalogFor(scope).filter((def) => !wanted || wanted.has(def.id));
  const docs = await configs().find({ scope, scopeId, integrationId: { $in: defs.map((def) => def.id) } }).toArray();
  const kdf = input.passphrase ? newKdf() : null;
  const key = kdf && input.passphrase ? await deriveKey(input.passphrase, kdf) : null;
  const integrations = defs.flatMap((def) => {
    const doc = docs.find((item) => item.integrationId === def.id);
    if (!doc) return [];
    const envs: Record<string, { values: Record<string, string>; secrets: Record<string, string> }> = {};
    for (const [env, block] of Object.entries(doc.envs ?? {}) as Array<[EnvKey, EnvDoc | undefined]>) {
      if (!block) continue;
      // Secrets are decrypted only to be sealed; without a passphrase only their names leave the server.
      const secrets = Object.fromEntries(Object.entries(block.secrets).map(([k, s]) => [k, key ? decryptSecret(s.enc) : '']));
      envs[env] = { values: block.values, secrets };
    }
    return [exportEntry(def, scope, { enabled: doc.enabled, isDefault: doc.isDefault ?? false, mode: doc.mode, envs }, key)];
  });
  return {
    format: FORMAT, version: 1, scope, exportedAt: new Date().toISOString(), exportedBy: user.email,
    secrets: key ? 'sealed' : 'none', ...(kdf ? { kdf } : {}), integrations,
  };
}

export type ImportResult = { imported: string[]; skipped: Array<{ id: string; reason: string }> };

/**
 * Validates the whole file first (format, scope, known integrations, every field, the passphrase), then applies it
 * like saving each environment by hand: sealed secrets replace saved ones, otherwise saved secrets are kept.
 * Integrations that would lack a required secret are skipped and reported.
 */
export async function importIntegrations(scope: Scope, scopeId: string, body: unknown, user: PublicUser): Promise<ImportResult> {
  const input = parseInput(importInput, body ?? {});
  const file = parseTransferFile(input.file);
  const planned = await planImport(file, scope, input.passphrase || undefined);
  const docs = await configs().find({ scope, scopeId, integrationId: { $in: planned.map((item) => item.def.id) } }).toArray();
  const skipped: ImportResult['skipped'] = [];
  const ready: Array<{ id: string; slot: SlotId; update: Record<string, unknown> }> = [];
  for (const { def, entry, inputs } of planned) {
    const existing = docs.find((doc) => doc._id === docId(scope, scopeId, def.id));
    const update: Record<string, unknown> = { enabled: entry.enabled, isDefault: entry.isDefault, ...(scope === 'app' && entry.mode ? { mode: entry.mode } : {}) };
    try {
      for (const [env, values] of Object.entries(inputs)) update[`envs.${env}`] = buildEnvDoc(def, scope, values, existing?.envs?.[env as EnvKey], user.email);
    } catch (error) {
      skipped.push({ id: def.id, reason: error instanceof HttpError ? `Missing secrets: ${error.message}` : 'Could not be read' });
      continue;
    }
    ready.push({ id: def.id, slot: def.slot, update });
  }
  // A default in the file replaces the default of its slot, exactly as "Make default" does.
  const newDefaults = ready.filter((item) => item.update.isDefault === true);
  for (const item of newDefaults) {
    const others = catalogFor(scope).filter((def) => def.slot === item.slot && def.id !== item.id).map((def) => def.id);
    await configs().updateMany({ scope, scopeId, integrationId: { $in: others }, isDefault: true }, { $set: { isDefault: false } });
  }
  for (const item of ready) await upsert(scope, scopeId, item.id, item.update);
  for (const slot of new Set(ready.map((item) => item.slot))) await repairDefault(scope, scopeId, slot);
  return { imported: ready.map((item) => item.id), skipped };
}

