/**
 * Authenticator app codes (RFC 6238) with what every app assumes: SHA-1, six digits, a new code every 30 seconds.
 * Pure functions; who may use them, and that a code works once, is decided in twoFactor.ts.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const PERIOD = 30;
/** Codes of the step before and after count too: phone clocks drift. */
const DRIFT = [-1, 0, 1];
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** Longer names do not fit the QR code (src/components/security/qr.ts); the name is only what the app shows. */
const LABEL_MAX = 56;

/** RFC 4648 base32 without padding: what people type when they cannot scan. */
export function toBase32(bytes: Buffer): string {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((part) => ALPHABET[Number.parseInt(part.padEnd(5, '0'), 2)]).join('');
}

export function fromBase32(text: string): Buffer {
  let bits = '';
  for (const char of text.replaceAll(/[\s=]/g, '').toUpperCase()) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) throw new Error('Not a base32 secret');
    bits += value.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}

/** 160 random bits, the length RFC 4226 recommends. */
export const newSecret = (): string => toBase32(randomBytes(20));

export const stepAt = (ms: number): number => Math.floor(ms / 1000 / PERIOD);

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The step a typed code belongs to, or null. Every candidate is compared, in constant time. */
export function matchingStep(secret: string, typed: string, now = Date.now()): number | null {
  if (!secret || !/^\d{6}$/.test(typed)) return null;
  let found: number | null = null;
  for (const drift of DRIFT) {
    const step = stepAt(now) + drift;
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(typed))) found = step;
  }
  return found;
}

/** The address an authenticator app reads from the QR code. */
export function otpauthUri(secret: string, account: string, issuer = 'DashApp'): string {
  let name = account;
  const label = () => encodeURIComponent(name).replace('%40', '@');
  while (label().length > LABEL_MAX) name = name.slice(0, -1);
  return `otpauth://totp/${issuer}:${label()}?secret=${secret}&issuer=${issuer}`;
}
