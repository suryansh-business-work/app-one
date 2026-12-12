import assert from 'node:assert/strict';
import { generateKeyPairSync, verify, type KeyObject } from 'node:crypto';
import { test } from 'node:test';
import { signJwt } from './jwt.ts';

function verifyJwt(token: string, publicKey: KeyObject, es256: boolean) {
  const [header, payload, signature] = token.split('.');
  const data = Buffer.from(`${header}.${payload}`);
  const sig = Buffer.from(signature ?? '', 'base64url');
  return es256 ? verify('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, sig) : verify('sha256', data, publicKey, sig);
}

test('signs App Store Connect style ES256 tokens with a 64-byte raw signature', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const token = signJwt('ES256', { kid: 'ABC123DEFG' }, { iss: 'issuer', aud: 'appstoreconnect-v1' }, pem);
  const [header, payload, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header ?? '', 'base64url').toString()), { alg: 'ES256', typ: 'JWT', kid: 'ABC123DEFG' });
  assert.equal(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()).aud, 'appstoreconnect-v1');
  assert.equal(Buffer.from(signature ?? '', 'base64url').length, 64);
  assert.equal(verifyJwt(token, publicKey, true), true);
});

test('signs Google service account style RS256 tokens', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const token = signJwt('RS256', {}, { iss: 'sa@example.iam.gserviceaccount.com' }, pem);
  assert.equal(verifyJwt(token, publicKey, false), true);
});
