import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// Use a temporary data folder so the test never touches the real secret.key.
process.env.PORTAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-secrets-'));
const { decryptSecret, encryptSecret } = await import('./secrets.ts');

test('encryptSecret round-trips and uses a fresh IV each time', () => {
  const first = encryptSecret('postal-api-key-1234');
  const second = encryptSecret('postal-api-key-1234');
  assert.notEqual(first, second);
  assert.ok(!first.includes('postal-api-key'));
  assert.equal(decryptSecret(first), 'postal-api-key-1234');
});

test('decryptSecret rejects tampered ciphertext', () => {
  const parts = encryptSecret('secret').split('.');
  parts[3] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => decryptSecret(parts.join('.')));
  assert.throws(() => decryptSecret('v2.a.b.c'));
});
