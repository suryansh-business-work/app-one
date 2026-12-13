import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDef } from '../catalog/index.ts';
import type { IntegrationState } from '../integrations.ts';
import { compileWhere, rangeFor, validTimeZone, widgetsFor } from './aggregate.ts';
import { customizationProblems, customizationSchema, effectiveModule } from './customize.ts';
import { defaultDbName } from './database.ts';
import { integrationHealth } from './health.ts';
import { buildIndexes, buildValidator } from './jsonSchema.ts';
import { buildRecordSchema, prepareRecordInput } from './recordSchema.ts';
import { getModule, getPortal, PORTALS, portalPath } from './registry.ts';
import { SYSTEM_KEYS } from './types.ts';

test('every portal definition is complete and internally consistent', () => {
  assert.equal(new Set(PORTALS.map((p) => p.id)).size, PORTALS.length, 'duplicate portal id');
  const moduleIds = PORTALS.flatMap((p) => p.modules.map((m) => m.id));
  assert.equal(new Set(moduleIds).size, moduleIds.length, 'module ids double as collection names and must be unique');
  for (const portal of PORTALS) {
    assert.match(portal.id, /^[a-z][a-z0-9-]{1,30}$/);
    assert.equal(portal.sections[0]?.kind, 'overview', `${portal.id} starts with an overview`);
    assert.ok(portal.sections.some((s) => s.kind === 'settings'), `${portal.id} has settings`);
    assert.equal(new Set(portal.sections.map((s) => s.id)).size, portal.sections.length, `${portal.id} section ids`);
    for (const id of portal.integrations) assert.ok(getDef(id)?.scopes.includes('app'), `${portal.id}: ${id} is an app integration`);
    if (portal.integrations.length) assert.ok(portal.sections.some((s) => s.kind === 'integrations'), `${portal.id} shows its integrations`);
    for (const section of portal.sections.filter((s) => s.kind === 'module')) assert.ok(getModule(portal, section.module ?? ''), `${portal.id}/${section.id}`);
    for (const module of portal.modules) {
      const keys = new Set(module.fields.map((f) => f.key));
      assert.equal(keys.size, module.fields.length, `${module.id} field keys`);
      assert.ok(keys.has(module.titleField), `${module.id} title field`);
      if (module.boardField) assert.equal(module.fields.find((f) => f.key === module.boardField)?.type, 'select', `${module.id} board field`);
      for (const set of module.unique ?? []) for (const key of set) assert.ok(keys.has(key), `${module.id} unique ${key}`);
      for (const field of module.fields) {
        assert.ok(!(SYSTEM_KEYS as readonly string[]).includes(field.key), `${module.id}.${field.key} is reserved`);
        if (field.pattern) assert.doesNotThrow(() => new RegExp(field.pattern ?? ''));
        if (field.type === 'select' || field.type === 'multiselect') assert.ok(field.options?.length, `${module.id}.${field.key} options`);
      }
    }
    for (const kpi of portal.kpis) {
      const module = getModule(portal, kpi.module);
      assert.ok(module, `${portal.id} kpi ${kpi.id}`);
      for (const filter of [...(kpi.where ?? []), ...(kpi.of ?? [])]) assert.ok(module.fields.some((f) => f.key === filter.field), `${kpi.id} filters ${filter.field}`);
    }
    for (const widget of portal.widgets) {
      const module = getModule(portal, widget.module);
      assert.ok(module, `${portal.id} widget ${widget.id}`);
      assert.ok(widget.field === 'createdAt' || module.fields.some((f) => f.key === widget.field), `${widget.id} field`);
    }
  }
  assert.equal(portalPath('p1', 'crm'), '/projects/p1/portal/crm');
  assert.equal(portalPath('p1', 'crm', 'leads'), '/projects/p1/portal/crm?tab=leads');
});

test('every app gets the five requested portals', () => {
  assert.deepEqual(PORTALS.map((p) => p.id), ['crm', 'tech', 'marketing', 'communication', 'analytics']);
  assert.deepEqual(getPortal('tech')?.integrations, ['cloudflare', 'dns', 'mongodb', 'ssh']);
  assert.deepEqual(getPortal('communication')?.integrations, ['postal', 'msg91', 'aisensy', 'google-maps']);
});

test('record schema normalizes values, applies defaults and supports partial updates', () => {
  const leads = getModule(getPortal('crm')!, 'leads')!;
  const create = prepareRecordInput(leads.fields, 'create', { name: ' Asha ', value: '1,200.456', tags: ['vip', 'vip'] });
  const parsed = buildRecordSchema(create.fields, 'create').parse(create.input);
  assert.equal(parsed.name, 'Asha');
  assert.equal(parsed.value, 1200.46);
  assert.equal(parsed.stage, 'new');
  assert.deepEqual(parsed.tags, ['vip']);
  assert.equal(parsed.email, null);
  const bad = prepareRecordInput(leads.fields, 'create', { email: 'nope', stage: 'zzz', nextFollowUp: '2026-02-30x' });
  const issues = buildRecordSchema(bad.fields, 'create').safeParse(bad.input).error?.issues.map((i) => i.path[0]);
  assert.deepEqual(issues, ['name', 'email', 'stage', 'nextFollowUp']);
  const update = prepareRecordInput(leads.fields, 'update', { stage: 'won' });
  assert.deepEqual(update.fields.map((f) => f.key), ['stage']);
  const blankName = prepareRecordInput(leads.fields, 'update', { name: '' });
  assert.equal(buildRecordSchema(blankName.fields, 'update').safeParse(blankName.input).success, false);
});

test('a blank secret keeps the saved value on update but is required on create', () => {
  const variables = getModule(getPortal('tech')!, 'variables')!;
  const create = prepareRecordInput(variables.fields, 'create', { name: 'API_URL', value: '' });
  assert.equal(buildRecordSchema(create.fields, 'create').safeParse(create.input).success, false);
  const update = prepareRecordInput(variables.fields, 'update', { value: '' });
  assert.deepEqual(buildRecordSchema(update.fields, 'update').parse(update.input), { value: '' });
});

test('customizations add fields and edit options without shadowing built-in fields', () => {
  const leads = getModule(getPortal('crm')!, 'leads')!;
  const custom = customizationSchema.parse({
    fields: [{ key: 'budget', label: 'Budget', type: 'select', options: [{ value: 'small', label: 'Small' }], filter: true }],
    options: { stage: [{ value: 'new', label: 'New' }, { value: 'won', label: 'Won' }] },
  });
  assert.deepEqual(customizationProblems(leads, custom), []);
  const effective = effectiveModule(leads, custom);
  assert.ok(effective.fields.some((f) => f.key === 'budget' && f.custom));
  assert.deepEqual(effective.fields.find((f) => f.key === 'stage')?.options?.map((o) => o.value), ['new', 'won']);
  assert.ok(widgetsFor(effective, getPortal('crm')!.widgets).some((w) => w.id === 'custom-leads-budget'), 'custom choice fields get a chart');
  assert.ok(buildIndexes(effective).some((i) => i.name === 'live_budget'), 'custom filters are indexed');
  assert.ok(customizationProblems(leads, { fields: [{ key: 'stage', label: 'X', type: 'text' }], options: {} }).length > 0);
  assert.ok(customizationProblems(leads, { fields: [], options: { name: [{ value: 'a', label: 'A' }] } }).length > 0);
  assert.equal(customizationSchema.safeParse({ fields: [{ key: 'pick', label: 'Pick', type: 'select' }], options: {} }).success, false);
  assert.equal(customizationSchema.safeParse({ fields: [{ key: 'token', label: 'Token', type: 'secret' }], options: {} }).success, false);
});

test('MongoDB validators require system and built-in required fields; unique indexes cover live records only', () => {
  const variables = getModule(getPortal('tech')!, 'variables')!;
  const schema = buildValidator(variables).$jsonSchema as { required: string[] };
  assert.deepEqual(schema.required, ['createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'version', 'deletedAt', 'name', 'environment', 'value']);
  const unique = buildIndexes(variables).find((i) => i.unique);
  assert.deepEqual(unique?.key, { name: 1, environment: 1 });
  assert.deepEqual(unique?.partialFilterExpression, { deletedAt: { $type: 'null' } });
});

test('each app gets one database per portal with a safe, unique name', () => {
  const id = '6c744c26-874e-4521-83e6-037426b31548';
  const names = PORTALS.map((p) => defaultDbName(id, 'pet-care', p.id));
  assert.equal(new Set(names).size, PORTALS.length);
  assert.equal(names[0], 'app_pet_care_6c744c26_crm');
  const long = defaultDbName(id, 'a'.repeat(60), 'communication');
  assert.ok(long.length <= 64, long);
  assert.match(long, /^[a-z0-9_]+$/);
  assert.notEqual(defaultDbName(id, 'shop', 'crm'), defaultDbName('7d000000-0000-0000-0000-000000000000', 'shop', 'crm'));
});

test('filters, date ranges and time zones', () => {
  const range = rangeFor('Asia/Kolkata', 3, new Date('2026-11-27T20:00:00Z'));
  assert.equal(range.today, '2026-11-28');
  assert.deepEqual(range.dates, ['2026-11-26', '2026-11-27', '2026-11-28']);
  assert.deepEqual(compileWhere([{ field: 'due', op: 'lte', value: '$today' }, { field: 'stage', op: 'nin', value: ['won'] }], range), {
    deletedAt: null, due: { $lte: '2026-11-28' }, stage: { $nin: ['won'] },
  });
  assert.equal(validTimeZone('Not/AZone'), 'UTC');
  assert.equal(validTimeZone(null), 'UTC');
});

test('integration health uses the effective settings and the worst test result', () => {
  const view = (level: 'success' | 'warning' | 'error' | null) => ({
    configured: true, values: {}, secrets: {}, updatedAt: 1, updatedBy: 'a', lastTest: level ? { level, message: '', at: 1 } : null,
  });
  const state = (id: string, enabled: boolean, staging: ReturnType<typeof view>, production: ReturnType<typeof view>): IntegrationState => ({
    id, scope: 'app', slot: 'email', enabled, mode: 'override', isDefault: enabled, inUse: enabled, envs: { staging, production }, global: { enabled: false, isDefault: false, envs: {} },
  });
  const health = integrationHealth([
    state('postal', true, view('success'), view('success')),
    state('msg91', true, view('success'), view('error')),
    state('aisensy', true, view('warning'), view(null)),
    state('google-maps', false, view(null), view(null)),
  ], ['postal', 'msg91', 'aisensy', 'google-maps']);
  assert.deepEqual(health.map((h) => h.status), ['healthy', 'failing', 'warning', 'off']);
});
