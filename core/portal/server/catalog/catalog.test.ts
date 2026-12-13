import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANTHROPIC_DEFAULT_MODEL, CATALOG, catalogFor, getDef, GROUPS, isSecret, PROVIDER_SLOTS, providerVariable, providerVariables, slotInfo, slotMembers } from './index.ts';
import { buildSchema, buildTestInputSchema } from './schema.ts';

test('catalog ids are unique kebab-case and every definition is complete', () => {
  const ids = CATALOG.map((def) => def.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const def of CATALOG) {
    assert.match(def.id, /^[a-z0-9-]{1,40}$/, def.id);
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
  for (const id of ['apple', 'google', 'expo', 'github', 'slack', 'gitlab', 'bitbucket', 'discord', 'telegram', 'hostinger', 'godaddy', 'digitalocean']) {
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

test('every integration sits in a slot of GROUPS, and the catalog is in tab order', () => {
  const slotIds = GROUPS.flatMap((group) => group.slots.map((slot) => slot.id));
  assert.equal(new Set(slotIds).size, slotIds.length, 'duplicate slot');
  assert.deepEqual(GROUPS.map((group) => group.id), ['storage', 'stores', 'code', 'communications', 'maps', 'social', 'domains', 'analytics', 'ai', 'infrastructure']);
  for (const def of CATALOG) assert.ok(slotIds.includes(def.slot), `${def.id} slot ${def.slot}`);
  const order = CATALOG.map((def) => slotIds.indexOf(def.slot));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'catalog not ordered by slot');
  assert.equal(slotInfo('dns-config').group.id, 'infrastructure');
  assert.throws(() => slotInfo('nope' as never));
});

test('the providers of the spec are all in the catalog', () => {
  const expected: Record<string, string[]> = {
    storage: ['bunny-storage', 'imagekit', 'cloudinary', 's3'], code: ['github', 'gitlab', 'bitbucket'], chat: ['slack', 'discord', 'telegram'],
    email: ['postal', 'smtp', 'gmail', 'sendgrid', 'resend', 'mailgun', 'brevo', 'postmark'], sms: ['msg91', 'twilio-sms', 'fast2sms'],
    whatsapp: ['aisensy', 'wapi', 'meta-whatsapp', 'wati'], voice: ['vobiz', 'twilio-voice', 'exotel'], maps: ['google-maps', 'mapbox', 'maptiler', 'here', 'tomtom'],
    domains: ['cloudflare', 'hostinger', 'godaddy', 'digitalocean'], analytics: ['google-analytics', 'mixpanel', 'posthog', 'amplitude', 'clarity', 'plausible'],
    ai: ['openai', 'anthropic', 'gemini', 'deepseek', 'mistral', 'groq', 'xai', 'openrouter'], database: ['mongodb'], deploy: ['ssh'], 'dns-config': ['dns'],
  };
  for (const [slot, ids] of Object.entries(expected)) {
    for (const id of ids) assert.equal(getDef(id)?.slot, slot, `${id} in ${slot}`);
  }
  for (const id of ['facebook', 'instagram', 'threads', 'linkedin', 'youtube', 'x']) assert.equal(getDef(id)?.slot, id);
  assert.deepEqual(slotMembers('storage', 'global').map((def) => def.id), ['bunny-storage', 'imagekit', 'cloudinary', 's3']);
});

test('the Claude model defaults to Claude Opus 5.5', () => {
  assert.equal(ANTHROPIC_DEFAULT_MODEL, 'claude-opus-5-5');
  const model = getDef('anthropic')?.fields.find((field) => field.envVar === 'ANTHROPIC_MODEL');
  assert.equal(model?.defaultValue, 'claude-opus-5-5');
  assert.equal(model?.public, undefined, 'model choice stays on the server');
});

test('app-facing providers are per app and per environment; secrets never ship in bundles', () => {
  for (const def of CATALOG.filter((d) => PROVIDER_SLOTS.includes(d.slot))) {
    assert.ok(def.scopes.includes('app'), `${def.id} usable by apps`);
    assert.equal(def.envScoped, true, `${def.id} has staging and production settings`);
  }
  // The Google Maps browser key is the one secret-typed value meant for bundles (it is locked to the app's domains).
  for (const def of CATALOG.filter((d) => d.id !== 'google-maps')) {
    for (const field of def.fields.filter(isSecret)) assert.notEqual(field.public, true, `${def.id}.${field.key} is a public secret`);
  }
});

test('<SLOT>_PROVIDER names one integration per provider slot', () => {
  assert.equal(providerVariable('email'), 'EMAIL_PROVIDER');
  assert.equal(providerVariable('dns-config'), 'DNS_CONFIG_PROVIDER');
  assert.deepEqual(providerVariables({ email: 'postal', ai: 'anthropic', storage: null, code: 'github' }), { EMAIL_PROVIDER: 'postal', AI_PROVIDER: 'anthropic' });
  const names = PROVIDER_SLOTS.map(providerVariable);
  const fieldVars = CATALOG.flatMap((def) => def.fields.flatMap((field) => (field.envVar ? [field.envVar] : [])));
  for (const name of names) assert.ok(!fieldVars.includes(name), `${name} clashes with a field`);
});
