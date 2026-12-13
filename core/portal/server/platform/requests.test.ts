import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRequestEvent } from './requests.ts';

const envelope = (overrides: Record<string, unknown> = {}, values: Record<string, unknown> = {}) => ({
  id: 'e1', type: 'integrations.requests.created', source: 'integrations', orgId: 'acme', occurredAt: '2026-12-01T10:00:00.000Z', actor: 'ana@acme.test', hops: 0,
  data: { id: 'rec-1', title: 'Zoho Mail', values: { title: ' Zoho Mail ', group: 'communications', website: 'https://zoho.com', details: 'For invoices', status: 'requested', requestedBy: 'ana@acme.test', ...values }, changed: [], source: 'person' },
  ...overrides,
});

test('a valid request event is read with trimmed values', () => {
  const event = parseRequestEvent('integrations.requests.created', envelope());
  assert.equal(event.kind, 'created');
  assert.equal(event.orgId, 'acme');
  assert.equal(event.recordId, 'rec-1');
  assert.equal(event.values.title, 'Zoho Mail');
  assert.equal(event.values.status, 'requested');
  assert.equal(event.occurredAt.toISOString(), '2026-12-01T10:00:00.000Z');
  // Unknown statuses fall back to requested rather than failing the whole event.
  assert.equal(parseRequestEvent('integrations.requests.updated', envelope({ type: 'integrations.requests.updated' }, { status: 'weird' })).values.status, 'requested');
  assert.equal(parseRequestEvent('integrations.requests.deleted', envelope({ type: 'integrations.requests.deleted' })).kind, 'deleted');
});

test('events that are not genuine integration requests are rejected', () => {
  assert.throws(() => parseRequestEvent('integrations.requests.created', envelope({ type: 'integrations.requests.updated' })), /does not match routing key/);
  assert.throws(() => parseRequestEvent('integrations.requests.created', envelope({ source: 'communications' })), /unexpected source/);
  assert.throws(() => parseRequestEvent('superadmin.integration-request.updated', envelope({ type: 'superadmin.integration-request.updated', source: 'superadmin' })), /unexpected source/);
  assert.throws(() => parseRequestEvent('integrations.records.created', envelope({ type: 'integrations.records.created' })), /not a request event/);
  assert.throws(() => parseRequestEvent('integrations.requests.created', envelope({ orgId: 'Not A Slug' })), /invalid orgId/);
  assert.throws(() => parseRequestEvent('integrations.requests.created', envelope({ data: { values: { title: 'x' } } })), /missing data.id/);
  assert.throws(() => parseRequestEvent('integrations.requests.created', envelope({ occurredAt: 'yesterday' })), /invalid occurredAt/);
  assert.throws(() => parseRequestEvent('integrations.requests.created', envelope({}, { title: '' })), /without a title/);
  assert.throws(() => parseRequestEvent('integrations.requests.created', 'nope'), /not a JSON object/);
});
