import assert from 'node:assert/strict';
import test from 'node:test';
import { CATALOG_FILE, connectTestDb, testDbUri } from '../testing.ts';

process.env.PORTAL_PUBLIC_ORIGIN = 'https://app.example.com';
process.env.PORTAL_ALLOWED_EMAILS = 'root@dashapp.cloud';
process.env.PORTAL_CATALOG_FILE = CATALOG_FILE;
// Events are queued only when there is a RabbitMQ to send them to. The test reads them from the outbox.
process.env.PORTAL_AMQP_URL = 'amqp://not-used.invalid';
process.env.PORTAL_MONGODB_URI = testDbUri('changes');

const { getDb } = await import('../db.ts');
const { receive } = await import('./events.ts');
const { applyWaiting, memberChanges, parseChangeEvent } = await import('./memberChanges.ts');
const { createOrg, members, upsertMember } = await import('./tenants.ts');
const { tellSeen } = await import('./seen.ts');
const { superAdmins } = await import('./superAdmins.ts');
const { users } = await import('../auth.ts');

type Values = Record<string, unknown>;
let counter = 0;
/** What the Admin portal's engine publishes for a record of `member-changes`. */
const envelope = (id: string, values: Values, over: Values = {}, kind = 'created') => ({
  id: `e${++counter}`, type: `admin.member-changes.${kind}`, source: 'admin', orgId: 'acme', occurredAt: new Date().toISOString(), actor: values.requestedBy ?? '', hops: 0,
  data: { id, title: values.email, values: { status: 'waiting', reason: 'Needed for work', ...values }, changed: [], source: null }, ...over,
});

test('only genuine events of the Admin portal are read', () => {
  const values = { email: ' Ravi@Acme.com ', action: 'invite', role: 'member', portals: ['CRM'], requestedBy: 'Owner@acme.com' };
  const key = 'admin.member-changes.created';
  const read = parseChangeEvent(key, envelope('c1', values));
  assert.equal(read.kind, 'asked');
  assert.deepEqual(read.change, {
    org: 'acme', changeId: 'c1', actor: 'owner@acme.com', email: 'ravi@acme.com', name: '', action: 'invite', role: 'member', portals: ['crm'], requestedBy: 'owner@acme.com',
  });
  const updated = 'admin.member-changes.updated';
  assert.equal(parseChangeEvent(updated, envelope('c1', { ...values, status: 'cancelled' }, {}, 'updated')).kind, 'cancelled');
  assert.equal(parseChangeEvent(updated, envelope('c1', { ...values, status: 'done' }, {}, 'updated')).kind, 'other', 'its own bookkeeping');
  assert.equal(parseChangeEvent(updated, envelope('c1', values, {}, 'updated')).kind, 'other', 'an edit never asks for anything');
  for (const [over, message] of [
    [{ source: 'crm' }, /unexpected source/], [{ type: updated }, /does not match/], [{ orgId: '../x' }, /invalid orgId/], [{ data: { values } }, /missing data.id/],
    [{ data: { id: 'c1', values: {} } }, /without an email/], [{ data: { id: 'a/b', values } }, /missing data.id/], [{ occurredAt: 'x' }, /invalid occurredAt/],
  ] as Array<[Values, RegExp]>) assert.throws(() => parseChangeEvent(key, envelope('c1', values, over)), message);
  assert.throws(() => receive('crm.member-changes.created', envelope('c1', values)), /nobody listens/);
});

test('access changes are checked again here, applied once, or refused with a reason', async (t) => {
  if (!(await connectTestDb(t))) return;
  const outbox = getDb().collection<{ _id: string; body: string }>('platformOutbox');
  /** What was told to the portals since the last time. */
  const told = async () => {
    const events = (await outbox.find().sort({ createdAt: 1 }).toArray()).map((doc) => JSON.parse(doc.body) as { type: string; orgId: string; actor: string; data: Values });
    await outbox.deleteMany({});
    return events;
  };
  const sent: Array<{ to: string; text: string }> = [];
  const send = async (mail: { to: string; text: string }) => { sent.push(mail); };
  const deliver = (routingKey: string, body: unknown) => receive(routingKey, JSON.parse(JSON.stringify(body)))();
  const ask = async (id: string, values: Values, over: Values = {}) => {
    const event = envelope(id, { requestedBy: 'owner@acme.com', ...values }, over);
    await deliver('admin.member-changes.created', event);
    await applyWaiting(send, 0);
    return event;
  };
  const member = (email: string, org = 'acme') => members().findOne({ _id: `${org}|${email}` });
  const refused = async (id: string, values: Values, why: RegExp, over: Values = {}) => {
    await told();
    const before = await members().find().sort({ _id: 1 }).toArray();
    await ask(id, values, over);
    const events = await told();
    assert.deepEqual(events.map((e) => e.type), ['superadmin.member-change.updated'], `${id}: ${JSON.stringify(events)}`);
    const org = (over.orgId as string | undefined) ?? 'acme';
    assert.equal(events[0]?.orgId, org);
    const { response, ...data } = events[0]?.data ?? {};
    assert.deepEqual(data, { org, id, status: 'refused' });
    assert.match(String(response), why, id);
    assert.deepEqual(await members().find().sort({ _id: 1 }).toArray(), before, `${id} changes nothing`);
  };

  for (const slug of ['acme', 'beta']) await createOrg({ name: slug === 'acme' ? 'Acme' : 'Beta', slug }, 'root@dashapp.cloud');
  for (const [org, email, role] of [['acme', 'owner@acme.com', 'owner'], ['acme', 'admin@acme.com', 'admin'], ['acme', 'mina@acme.com', 'member'], ['beta', 'owner@beta.com', 'owner']] as const) {
    await upsertMember(org, { email, role, portals: role === 'member' ? ['crm'] : [] }, 'root@dashapp.cloud');
  }
  await told();

  await t.test('invite: an account, the email and the membership', async () => {
    const event = await ask('invite-1', { action: 'invite', name: 'Ravi', email: 'ravi@acme.com', role: 'member', portals: ['hr', 'crm'] });
    const ravi = await member('ravi@acme.com');
    assert.deepEqual([ravi?.role, ravi?.portals, ravi?.invitedBy], ['member', ['crm', 'hr'], 'owner@acme.com']);
    assert.ok(await users().findOne({ email: 'ravi@acme.com' }));
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.to, 'ravi@acme.com');
    assert.match(sent[0]?.text ?? '', /You are now a member of Acme/);
    assert.match(sent[0]?.text ?? '', /Temporary password: \S+/);
    assert.ok(sent[0]?.text.includes('/o/acme') && !sent[0].text.includes('finance'), 'only their portals');
    const events = await told();
    assert.deepEqual(events.map((e) => [e.type, e.actor]), [['superadmin.member.upserted', 'owner@acme.com']]);
    assert.deepEqual(events[0]?.data, { org: 'acme', email: 'ravi@acme.com', role: 'member', portals: ['crm', 'hr'], version: 1 });

    // The same event again, and the same change in a new event: nothing more happens.
    await deliver('admin.member-changes.created', event);
    await ask('invite-1', { action: 'invite', name: 'Ravi', email: 'ravi@acme.com', role: 'member', portals: ['crm'] });
    assert.deepEqual([(await member('ravi@acme.com'))?.version, sent.length, (await told()).length], [1, 1, 0]);
  });

  await t.test('their organizations hear once a day that someone was there, and only which day', async () => {
    const at = new Date('2026-12-19T09:30:00Z');
    assert.equal(await tellSeen('ravi@acme.com', at), 1);
    assert.equal(await tellSeen('ravi@acme.com', new Date('2026-12-19T22:00:00Z')), 0);
    assert.equal(await tellSeen('stranger@acme.com', at), 0);
    const events = await told();
    assert.deepEqual(events.map((e) => [e.type, e.orgId, e.data]), [['superadmin.member.seen', '', { org: 'acme', email: 'ravi@acme.com', day: '2026-12-19' }]]);
  });

  await t.test('access, suspend, restore and remove', async () => {
    await ask('access-1', { action: 'access', email: 'ravi@acme.com', role: 'admin', portals: [], requestedBy: 'admin@acme.com' });
    assert.equal((await member('ravi@acme.com'))?.role, 'admin');
    await ask('suspend-1', { action: 'suspend', email: 'ravi@acme.com', role: null, portals: [] });
    assert.equal(await member('ravi@acme.com'), null);
    await ask('restore-1', { action: 'restore', email: 'ravi@acme.com', role: 'member', portals: ['crm'] });
    assert.deepEqual((await member('ravi@acme.com'))?.portals, ['crm']);
    await ask('remove-1', { action: 'remove', email: 'ravi@acme.com', role: null });
    assert.equal(await member('ravi@acme.com'), null);
    assert.deepEqual((await told()).map((e) => e.type.replace('superadmin.member.', '')), ['upserted', 'removed', 'upserted', 'removed']);
    // Already gone: what was asked for is true, and the Admin portal is told so.
    await ask('remove-2', { action: 'remove', email: 'ravi@acme.com', role: null });
    assert.deepEqual((await told()).map((e) => [e.type, e.data]), [['superadmin.member.removed', { org: 'acme', email: 'ravi@acme.com' }]]);
    assert.equal(sent.length, 1, 'only invitations send an email');
    assert.equal(await memberChanges().countDocuments({ status: 'done' }), 6);
  });

  await t.test('super-admins may ask too, also ones added a moment ago', async () => {
    await superAdmins().insertOne({ _id: 'kiran@example.com', name: 'Kiran', addedBy: 'root@dashapp.cloud', createdAt: new Date() });
    await ask('platform-1', { action: 'access', email: 'mina@acme.com', role: 'member', portals: ['crm', 'finance'], requestedBy: 'kiran@example.com' });
    assert.deepEqual((await member('mina@acme.com'))?.portals, ['crm', 'finance']);
    await told();
  });

  await t.test('refusals', async () => {
    const access = { action: 'access', email: 'mina@acme.com', role: 'member', portals: ['crm'] };
    await refused('r1', { ...access, requestedBy: 'mina@acme.com', email: 'admin@acme.com' }, /mina@acme\.com is not an owner or admin/);
    await refused('r2', { ...access, requestedBy: 'stranger@example.com' }, /not an owner or admin/);
    await refused('r3', { ...access, requestedBy: 'owner@acme.com' }, /not clear who asked/, { actor: 'admin@acme.com' });
    await refused('r4', { ...access, email: 'owner@acme.com' }, /your own access/);
    await refused('r5', { ...access, email: 'owner@acme.com', requestedBy: 'admin@acme.com' }, /Only an owner can change an owner/);
    await refused('r6', { ...access, role: 'owner', requestedBy: 'admin@acme.com' }, /Only an owner can make/);
    await refused('r7', { action: 'remove', email: 'owner@acme.com', requestedBy: 'root@dashapp.cloud' }, /last owner/);
    await refused('r8', { ...access, role: 'admin', email: 'owner@acme.com', requestedBy: 'root@dashapp.cloud' }, /last owner/);
    await refused('r9', { ...access, portals: ['crm', 'nowhere'] }, /no portal "nowhere"/);
    await refused('r10', { ...access, portals: [] }, /at least one portal/);
    await refused('r11', { ...access, email: 'ghost@acme.com' }, /not a member/);
    await refused('r12', { ...access, action: 'invite' }, /already a member/);
    await refused('r13', { ...access, role: 'god' }, /owner, admin or member/);
    await refused('r14', { ...access, action: 'promote' }, /not a change/);
    await refused('r15', { ...access, action: 'invite', email: 'not an address' }, /not an email address/);
    assert.equal(sent.length, 1);
  });

  await t.test('an owner leaves when another one stays', async () => {
    await ask('owner-1', { action: 'access', email: 'mina@acme.com', role: 'owner' });
    await ask('owner-2', { action: 'remove', email: 'owner@acme.com', requestedBy: 'mina@acme.com' });
    assert.equal(await member('owner@acme.com'), null);
    await refused('owner-3', { action: 'remove', email: 'mina@acme.com', requestedBy: 'root@dashapp.cloud' }, /last owner/);
  });

  await t.test('a cancelled change is never applied, in whatever order the events come', async () => {
    await told();
    const values = { action: 'remove', email: 'admin@acme.com', requestedBy: 'mina@acme.com' };
    const created = envelope('cancel-1', values);
    const cancelled = envelope('cancel-1', { ...values, status: 'cancelled' }, {}, 'updated');
    await deliver('admin.member-changes.created', created);
    assert.equal(await applyWaiting(send, 60_000), 0, 'it waits a moment first');
    await deliver('admin.member-changes.updated', cancelled);
    assert.equal(await applyWaiting(send, 0), 0);
    await deliver('admin.member-changes.updated', envelope('cancel-2', { ...values, status: 'cancelled' }, {}, 'updated'));
    await deliver('admin.member-changes.created', envelope('cancel-2', values));
    assert.equal(await applyWaiting(send, 0), 0);
    assert.ok(await member('admin@acme.com'));
    assert.deepEqual(await told(), []);
    // Too late: it is done already, and stays done.
    await ask('cancel-3', values);
    await deliver('admin.member-changes.updated', envelope('cancel-3', { ...values, status: 'cancelled' }, {}, 'updated'));
    assert.equal((await memberChanges().findOne({ _id: 'acme|cancel-3' }))?.status, 'done');
    await told();
  });

  await t.test('another organization cannot be touched', async () => {
    const values = { action: 'remove', email: 'mina@acme.com', requestedBy: 'owner@beta.com' };
    await refused('cross-1', values, /owner@beta\.com is not an owner or admin/);
    // Sent as Beta: it is about Beta's members only.
    await ask('cross-2', values, { orgId: 'beta' });
    assert.ok(await member('mina@acme.com'));
    assert.deepEqual((await told()).map((e) => [e.orgId, e.data.org]), [['beta', 'beta']]);
    // Nor can Beta take back a change that waits in Acme.
    await deliver('admin.member-changes.created', envelope('cross-3', { action: 'invite', email: 'zoe@acme.com', role: 'member', portals: ['crm'], requestedBy: 'mina@acme.com' }));
    await deliver('admin.member-changes.updated', envelope('cross-3', { ...values, status: 'cancelled' }, { orgId: 'beta' }, 'updated'));
    await applyWaiting(null, 0);
    assert.ok(await member('zoe@acme.com'));
    assert.equal(await users().findOne({ email: 'zoe@acme.com' }), null, 'no mail server: they sign up with this email instead');
    await refused('cross-4', { ...values, requestedBy: 'root@dashapp.cloud' }, /does not exist/, { orgId: 'nowhere' });
  });

  await t.test('a change whose server stopped halfway is finished', async () => {
    await told();
    await deliver('admin.member-changes.created', envelope('halfway', { action: 'remove', email: 'zoe@acme.com', requestedBy: 'mina@acme.com' }));
    await memberChanges().updateOne({ _id: 'acme|halfway' }, { $set: { status: 'working', claimedAt: new Date() } });
    assert.equal(await applyWaiting(send, 0), 0, 'somebody is still at it');
    await memberChanges().updateOne({ _id: 'acme|halfway' }, { $set: { claimedAt: new Date(Date.now() - 10 * 60_000) } });
    assert.equal(await applyWaiting(send, 0), 1);
    assert.equal(await member('zoe@acme.com'), null);
  });
});
