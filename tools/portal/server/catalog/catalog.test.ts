import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG, catalogFor, getDef, isSecret } from './index.ts';
import { buildSchema, buildTestInputSchema } from './schema.ts';

test('catalog ids are unique kebab-case and every definition is complete', () => {
  const ids = CATALOG.map((def) => def.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const def of CATALOG) {
    assert.match(def.id, /^[a-z0-9-]{2,40}$/, def.id);
    assert.ok(def.scopes.length > 0, `${def.id} has no scope`);
    assert.ok(def.fields.length > 0, `${def.id} has no fields`);
    assert.match(def.docsUrl, /^https:\/\//, `${def.id} docs`);
    for (const field of [...def.fields, ...(def.testInputs ?? [])]) {
      if (field.pattern) assert.doesNotThrow(() => new RegExp(field.pattern ?? ''), `${def.id}.${field.key} pattern`);
    }
  }
});

test('environment variable names are unique and upper snake case', () => {
  const names = CATALOG.flatMap((def) => def.fields.flatMap((field) => (field.envVar ? [field.envVar] : [])));
  assert.equal(new Set(names).size, names.length, 'duplicate envVar');
  for (const name of names) assert.match(name, /^[A-Z][A-Z0-9_]*$/);
});

test('store accounts are global only and shared across environments', () => {
  for (const id of ['apple', 'google', 'expo', 'github', 'slack']) {
    const def = getDef(id);
    assert.deepEqual(def?.scopes, ['global'], id);
    assert.equal(def?.envScoped, false, id);
  }
  assert.ok(catalogFor('app').some((def) => def.id === 'postal' && def.requiredBy));
});

test('public fields carry an envVar, and secrets without public never become variables', () => {
  for (const def of CATALOG) {
    for (const field of def.fields.filter((f) => f.public)) assert.ok(field.envVar, `${def.id}.${field.key}`);
  }
  assert.ok(getDef('postal')?.fields.filter(isSecret).every((field) => !field.public));
});

test('global schemas require required fields; app overrides may leave everything blank', () => {
  const msg91 = getDef('msg91');
  assert.ok(msg91);
  const global = buildSchema(msg91, 'global', { blankSecretsAllowed: false, override: false });
  assert.equal(global.safeParse({ authKey: '', senderId: '', otpTemplateId: '', dltEntityId: '' }).success, false);
  assert.equal(global.safeParse({ authKey: 'abcdef0123456789', senderId: 'DUNCIT', otpTemplateId: '', dltEntityId: '' }).success, true);
  assert.equal(global.safeParse({ authKey: 'abcdef0123456789', senderId: 'toolong1', otpTemplateId: '', dltEntityId: '' }).success, false);
  const override = buildSchema(msg91, 'app', { blankSecretsAllowed: true, override: true });
  assert.equal(override.safeParse({ authKey: '', senderId: '', otpTemplateId: '', dltEntityId: '' }).success, true);
});

test('DNS records are validated, including proxy rules', () => {
  const dns = getDef('dns');
  assert.ok(dns);
  const schema = buildSchema(dns, 'app', { blankSecretsAllowed: true, override: true });
  const base = { appDomain: 'pet.example.com', apiDomain: 'pet-api.example.com', target: '203.0.113.10', proxied: 'true' };
  assert.equal(schema.safeParse({ ...base, records: JSON.stringify([{ type: 'TXT', name: '_dmarc.example.com', content: 'v=DMARC1; p=none', proxied: false }]) }).success, true);
  assert.equal(schema.safeParse({ ...base, records: JSON.stringify([{ type: 'TXT', name: 'x.example.com', content: 'v', proxied: true }]) }).success, false);
  assert.equal(schema.safeParse({ ...base, records: JSON.stringify([{ type: 'A', name: 'x.example.com', content: 'not-an-ip', proxied: false }]) }).success, false);
  assert.equal(schema.safeParse({ ...base, records: 'not json' }).success, false);
  assert.equal(schema.safeParse({ ...base, target: 'bad target!', records: '[]' }).success, false);
  assert.equal(Object.keys(buildSchema(dns, 'global', { blankSecretsAllowed: true, override: false }).shape).includes('appDomain'), false);
});

test('test inputs validate phone numbers and emails', () => {
  const aisensy = getDef('aisensy');
  assert.ok(aisensy);
  const schema = buildTestInputSchema(aisensy);
  assert.equal(schema.safeParse({ destination: '+919876543210' }).success, true);
  assert.equal(schema.safeParse({ destination: '12' }).success, false);
});
