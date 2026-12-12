import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from './password.ts';

test('hashPassword produces a salted Argon2id PHC string that verifies', async () => {
  const first = await hashPassword('correct-horse-9');
  const second = await hashPassword('correct-horse-9');
  assert.match(first, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('correct-horse-9', first), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
});

test('verifyPassword rejects malformed hashes', async () => {
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.equal(await verifyPassword('anything', '$2b$10$bcrypt-style'), false);
});
