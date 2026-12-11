import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cookieSecurity, parsePublicMode, requestIp, signupAllowed, trustedHostsAndOrigins } from './publicMode.ts';

const local = parsePublicMode({});
const hosted = parsePublicMode({
  PORTAL_PUBLIC_ORIGIN: 'https://app.example.com',
  PORTAL_ALLOWED_EMAILS: ' Owner@Example.com , second@example.com,,',
  PORTAL_TRUST_PROXY: '1',
});

test('without a public origin the portal stays local-only', () => {
  assert.deepEqual(local, { origin: null, host: null, trustProxy: false, allowedEmails: new Set() });
  assert.equal(signupAllowed(local, 'anyone@example.com'), true);
  assert.equal(cookieSecurity(local), '');
  const { hosts, origins } = trustedHostsAndOrigins(local, [4800]);
  assert.deepEqual([...hosts], ['127.0.0.1:4800', 'localhost:4800']);
  assert.deepEqual([...origins], ['http://127.0.0.1:4800', 'http://localhost:4800']);
});

test('a public origin adds its host and origin, a Secure cookie and the sign-up allowlist', () => {
  assert.equal(hosted.origin, 'https://app.example.com');
  assert.equal(hosted.host, 'app.example.com');
  assert.deepEqual([...hosted.allowedEmails], ['owner@example.com', 'second@example.com']);
  assert.equal(cookieSecurity(hosted), '; Secure');
  const { hosts, origins } = trustedHostsAndOrigins(hosted, [4800, 5173]);
  assert.ok(hosts.has('app.example.com') && hosts.has('localhost:5173'));
  assert.ok(origins.has('https://app.example.com'));
  assert.ok(!hosts.has('evil.example.com') && !origins.has('http://app.example.com'));
});

test('a public portal lets only allowed emails sign up', () => {
  assert.equal(signupAllowed(hosted, 'OWNER@example.com '), true);
  assert.equal(signupAllowed(hosted, 'stranger@example.com'), false);
  assert.equal(signupAllowed(parsePublicMode({ PORTAL_PUBLIC_ORIGIN: 'https://app.example.com' }), 'owner@example.com'), false);
});

test('the client IP comes from X-Real-IP only behind a trusted proxy', () => {
  assert.equal(requestIp(hosted, ' 203.0.113.7 ', '172.18.0.1'), '203.0.113.7');
  assert.equal(requestIp(hosted, ['203.0.113.7', '198.51.100.1'], '172.18.0.1'), '172.18.0.1');
  assert.equal(requestIp(hosted, '  ', '172.18.0.1'), '172.18.0.1');
  assert.equal(requestIp(local, '203.0.113.7', '127.0.0.1'), '127.0.0.1');
  assert.equal(requestIp(local, undefined, undefined), 'unknown');
});

test('a public origin must be a bare https origin', () => {
  for (const bad of ['http://app.example.com', 'https://app.example.com/portal', 'https://u:p@app.example.com', 'https://app.example.com/?x=1', 'not a url']) {
    assert.throws(() => parsePublicMode({ PORTAL_PUBLIC_ORIGIN: bad }), /PORTAL_PUBLIC_ORIGIN/, bad);
  }
  assert.equal(parsePublicMode({ PORTAL_PUBLIC_ORIGIN: 'https://app.example.com:8443' }).host, 'app.example.com:8443');
});
