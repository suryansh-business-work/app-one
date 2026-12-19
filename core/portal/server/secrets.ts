import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.ts';

const KEY_FILE = path.join(DATA_DIR, 'secret.key');
let cachedKey: Buffer | null = null;

/** Loads the local 256-bit encryption key, creating it on first use. The key file lives in the Git-ignored data folder. */
function key(): Buffer {
  if (cachedKey) return cachedKey;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(KEY_FILE)) fs.writeFileSync(KEY_FILE, randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' });
  cachedKey = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'base64');
  if (cachedKey.length !== 32) throw new Error(`${KEY_FILE} is not a valid 256-bit key`);
  return cachedKey;
}

/** Encrypts a secret with AES-256-GCM. Output: v1.<iv>.<tag>.<ciphertext> in base64url. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), ciphertext].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.');
}

export function decryptSecret(encoded: string): string {
  const [version, iv, tag, ciphertext] = encoded.split('.');
  if (version !== 'v1' || !iv || !tag || !ciphertext) throw new Error('Unsupported secret format');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
}

/**
 * A hash for codes short enough to guess (six digits, recovery codes): without the key file, a copy of the database
 * does not help anyone to try them all. `purpose` keeps a hash made for one thing from counting for another.
 */
export function keyedHash(purpose: string, value: string): string {
  const hashKey = Buffer.from(hkdfSync('sha256', key(), '', 'portal code hashes', 32));
  return createHmac('sha256', hashKey).update(`${purpose}\n${value}`).digest('hex');
}
