import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, verify } from 'node:crypto';
import test from 'node:test';
import { appUrl, catalog, portalIds } from './catalog.ts';
import { envelope } from './events.ts';
import { safeReturn, setSsoKey, signToken, SSO_TTL_SECONDS } from './sso.ts';
import { isPlatformAdmin } from './tenants.ts';

// The same throwaway test key as core/platform/engine/src/auth.rs, so both sides agree on one token.
const PRIVATE = '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIAMX1HJTrm16I7I3LRxumyR4tRs9rv8kjp+PY1FZQF58\n-----END PRIVATE KEY-----\n';
const USER = { id: 'u1', email: 'asha@acme.com', name: 'Asha', admin: false };
const FIXED_NOW = 4_102_444_800 - SSO_TTL_SECONDS; // expires 2100-01-01
/** Pinned in core/platform/engine/src/auth.rs (accepts_the_super_admins_token): Ed25519 signatures are deterministic. */
const PINNED = 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJhcHAuZGFzaGFwcC5jbG91ZCIsImF1ZCI6ImRhc2hhcHAtcG9ydGFscyIsInN1YiI6InUxIiwiZW1haWwiOiJhc2hhQGFjbWUuY29tIiwibmFtZSI6IkFzaGEiLCJhZG0iOmZhbHNlLCJpYXQiOjQxMDI0MDE2MDAsImV4cCI6NDEwMjQ0NDgwMH0.oOodW9b5v-E-2HMEh-1VI8sph56asrmn-oTOcBW0iQXcJqgcI5sIwNZ4zmqTbluiDVLdWrp7P8ArxSdP_EQECw';

test('signs portal tokens the engine can verify', () => {
  const key = createPrivateKey(PRIVATE);
  setSsoKey(key);
  const token = signToken(USER, FIXED_NOW);
  assert.ok(token);
  const [header, payload, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header ?? '', 'base64url').toString()), { alg: 'EdDSA', typ: 'JWT' });
  const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString());
  assert.equal(claims.iss, 'app.dashapp.cloud');
  assert.equal(claims.aud, 'dashapp-portals');
  assert.equal(claims.exp - claims.iat, SSO_TTL_SECONDS);
  assert.ok(verify(null, Buffer.from(`${header}.${payload}`), createPublicKey(key), Buffer.from(signature ?? '', 'base64url')));
  assert.equal(token, PINNED, 'update the pinned token in both places if the claims change');
  setSsoKey(null);
  assert.equal(signToken(USER), null, 'no key, no token');
});

test('sends people back only to platform portals', () => {
  assert.equal(safeReturn('https://crm.dashapp.cloud/o/acme', true), 'https://crm.dashapp.cloud/o/acme');
  assert.equal(safeReturn('https://dashapp.cloud/', true), 'https://dashapp.cloud/');
  assert.equal(safeReturn('https://evil.example/?x=crm.dashapp.cloud', true), null);
  assert.equal(safeReturn('https://dashapp.cloud.evil.example/', true), null);
  assert.equal(safeReturn('http://crm.dashapp.cloud/', true), null);
  assert.equal(safeReturn('https://user:pw@crm.dashapp.cloud/', true), null);
  assert.equal(safeReturn('javascript:alert(1)', true), null);
  assert.equal(safeReturn('http://localhost:9105/o/demo', true), null);
  assert.equal(safeReturn('http://localhost:9105/o/demo', false), 'http://localhost:9105/o/demo');
  assert.equal(safeReturn(null, false), null);
});

test('reads the catalog and builds portal addresses', () => {
  const { apps } = catalog();
  assert.ok(apps.length >= 25);
  for (const key of ['id', 'port'] as const) assert.equal(new Set(apps.map((app) => app[key])).size, apps.length, `every ${key} once`);
  assert.ok(portalIds().includes('integrations'));
  assert.ok(portalIds().includes('hr'));
  assert.equal(appUrl('hr'), 'https://hr.dashapp.cloud');
  process.env.PORTAL_APP_URL_PATTERN = 'http://localhost:{port}';
  assert.equal(appUrl('hr'), 'http://localhost:9114');
  delete process.env.PORTAL_APP_URL_PATTERN;
});

test('platform admins and event envelopes', () => {
  assert.equal(isPlatformAdmin('anyone@example.com'), true, 'a local super-admin trusts everyone on this machine');
  const e = envelope('superadmin.org.deleted', 'acme', 'root@dashapp.cloud', { slug: 'acme' });
  assert.equal(e.source, 'superadmin');
  assert.equal(e.hops, 0);
  assert.match(e.id, /^[0-9a-f-]{36}$/);
});
