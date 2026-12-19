import assert from 'node:assert/strict';
import test from 'node:test';
import { codeAt, fromBase32, matchingStep, newSecret, otpauthUri, stepAt, toBase32 } from './totp.ts';

/** The key of RFC 6238, appendix B. */
const SECRET = toBase32(Buffer.from('12345678901234567890'));

test('the codes are the ones of RFC 6238', () => {
  assert.equal(SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [seconds, code] of [[59, '287082'], [1_111_111_109, '081804'], [1_111_111_111, '050471'], [1_234_567_890, '005924'], [2_000_000_000, '279037'], [20_000_000_000, '353130']] as const) {
    assert.equal(codeAt(SECRET, stepAt(seconds * 1000)), code);
  }
});

test('base32 goes both ways and forgives spaces, case and padding', () => {
  assert.equal(fromBase32('gezd gnbv gy3t qojq=').toString(), '1234567890');
  assert.throws(() => fromBase32('GEZ1'));
  const secret = newSecret();
  assert.equal(secret.length, 32);
  assert.equal(toBase32(fromBase32(secret)), secret);
  assert.notEqual(secret, newSecret());
});

test('a code counts one step early or late, and nothing else does', () => {
  const now = 1_700_000_000_000;
  const step = stepAt(now);
  for (const drift of [-1, 0, 1]) assert.equal(matchingStep(SECRET, codeAt(SECRET, step + drift), now), step + drift);
  for (const drift of [-2, 2]) assert.equal(matchingStep(SECRET, codeAt(SECRET, step + drift), now), null);
  for (const typed of ['', '12345', '1234567', 'abcdef', '１２３４５６']) assert.equal(matchingStep(SECRET, typed, now), null);
  assert.equal(matchingStep('', codeAt('', step), now), null, 'no secret is no match, although an empty key makes codes too');
});

test('the address names the app and the account, and always fits the QR code', () => {
  assert.equal(otpauthUri('ABC', 'asha@acme.com'), 'otpauth://totp/DashApp:asha@acme.com?secret=ABC&issuer=DashApp');
  for (const name of [`${'a'.repeat(64)}@${'long.'.repeat(30)}com`, `${'+'.repeat(60)}@acme.com`]) assert.ok(otpauthUri(newSecret(), name).length <= 134);
  assert.ok(otpauthUri('ABC', 'a&secret=x@acme.com').includes('a%26secret%3Dx@acme.com'), 'nothing in the name adds to the address');
});
