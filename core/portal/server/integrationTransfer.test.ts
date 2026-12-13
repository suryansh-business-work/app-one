import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDef } from './catalog/index.ts';
import {
  aadFor, deriveKey, exportEntry, FORMAT, newKdf, open, parseTransferFile, planImport, seal, WRONG_PASSPHRASE, type TransferFile,
} from './integrationTransfer.ts';
import { HttpError } from './validate.ts';

const PASSPHRASE = 'correct horse battery staple';
function definition(id: string) {
  const def = getDef(id);
  if (!def) throw new Error(`${id} is not in the catalog`);
  return def;
}
const postal = definition('postal');

const postalValues = { apiUrl: 'https://postal.example.com', fromAddress: 'no-reply@example.com', fromName: 'Example', smtpHost: '', smtpPort: '587', smtpUsername: '' };

async function sealedFile(passphrase = PASSPHRASE): Promise<TransferFile> {
  const kdf = newKdf();
  const key = await deriveKey(passphrase, kdf);
  const entry = exportEntry(postal, 'global', {
    enabled: true, isDefault: true, envs: { staging: { values: postalValues, secrets: { apiKey: 'staging-key-0123456789' } } },
  }, key);
  return { format: FORMAT, version: 1, scope: 'global', exportedAt: new Date().toISOString(), exportedBy: 'admin@example.com', secrets: 'sealed', kdf, integrations: [entry] };
}

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof HttpError ? `${error.status} ${error.message}` : String(error);
  }
};

test('sealing round-trips and is bound to the integration and environment', async () => {
  const key = await deriveKey(PASSPHRASE, newKdf());
  const sealed = seal(key, aadFor('postal', 'staging'), '{"apiKey":"secret"}');
  assert.equal(open(key, aadFor('postal', 'staging'), sealed), '{"apiKey":"secret"}');
  assert.throws(() => open(key, aadFor('postal', 'production'), sealed), new RegExp(WRONG_PASSPHRASE.slice(0, 20)));
  const tampered = Buffer.from(sealed, 'base64');
  tampered[14] = (tampered[14] ?? 0) ^ 1;
  assert.throws(() => open(key, aadFor('postal', 'staging'), tampered.toString('base64')));
});

test('a file without a passphrase never holds secrets', () => {
  const entry = exportEntry(postal, 'global', {
    enabled: true, isDefault: false, envs: { production: { values: postalValues, secrets: { apiKey: '' } } },
  }, null);
  assert.deepEqual(entry.envs.production?.secretKeys, ['apiKey']);
  assert.equal(entry.envs.production?.sealed, undefined);
  assert.ok(!JSON.stringify(entry).includes('staging-key'));
});

test('import opens sealed secrets with the right passphrase only', async () => {
  const file = parseTransferFile(JSON.parse(JSON.stringify(await sealedFile())));
  const planned = await planImport(file, 'global', PASSPHRASE);
  assert.equal(planned[0]?.inputs.staging?.apiKey, 'staging-key-0123456789');
  assert.equal(planned[0]?.inputs.staging?.fromAddress, 'no-reply@example.com');
  assert.equal(await status(planImport(file, 'global', 'wrong passphrase!!')), `400 ${WRONG_PASSPHRASE}`);
  assert.match((await status(planImport(file, 'global', undefined))) ?? '', /^400 .*passphrase/);
});

test('import rejects the whole file on any invalid part', async () => {
  const base = await sealedFile();
  assert.match((await status(planImport({ ...base, scope: 'app' }, 'global', PASSPHRASE))) ?? '', /^400 This file holds app settings/);
  assert.match((await status(planImport({ ...base, integrations: [...base.integrations, { id: 'nope', enabled: true, isDefault: false, envs: {} }] }, 'global', PASSPHRASE))) ?? '', /Unknown integration in the file: nope/);
  const resend = { id: 'resend', enabled: true, isDefault: true, envs: {} };
  assert.match((await status(planImport({ ...base, integrations: [...base.integrations, resend] }, 'global', PASSPHRASE))) ?? '', /both marked as the default/);
  const badValue = structuredClone(base);
  const first = badValue.integrations[0];
  assert.ok(first?.envs.staging);
  first.envs.staging.values.fromAddress = 'not an email';
  assert.match((await status(planImport(badValue, 'global', PASSPHRASE))) ?? '', /fromAddress/);
  assert.throws(() => parseTransferFile({ format: 'something else', version: 1 }), /not a valid integrations file/);
  assert.throws(() => parseTransferFile({ ...base, kdf: { ...base.kdf, N: 2 ** 22 } }), /not a valid integrations file/);
});
