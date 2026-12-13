import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

// A public super-admin with one super-admin in the server configuration; the rest are added on the Super-admins page.
process.env.PORTAL_PUBLIC_ORIGIN = 'https://app.example.com';
process.env.PORTAL_ALLOWED_EMAILS = 'root@dashapp.cloud';
process.env.PORTAL_MONGODB_URI ??= `mongodb://127.0.0.1:27017/portal_test_${randomUUID().slice(0, 8)}?replicaSet=rs0&directConnection=true`;

const { connectDb, dbStatus, getDb, getClient } = await import('../db.ts');
const { addSuperAdmin, listSuperAdmins, removeSuperAdmin, resendSuperAdmin, refreshSuperAdmins, superAdmins } = await import('./superAdmins.ts');
const { isPlatformAdmin, createOrg, listOrgs, myOrgs } = await import('./tenants.ts');
const { setAddedAdmins, isAddedAdmin } = await import('./adminSet.ts');
const { renderCredentialsEmail } = await import('./credentialsEmail.ts');
const { users } = await import('../auth.ts');
const { verifyPassword } = await import('../password.ts');

test('the added super-admins count as platform admins, case and spaces ignored', () => {
  setAddedAdmins([' Second@Example.com ']);
  assert.equal(isAddedAdmin('second@example.com'), true);
  assert.equal(isPlatformAdmin('SECOND@example.com'), true);
  assert.equal(isPlatformAdmin('root@dashapp.cloud'), true, 'the server configuration still counts');
  assert.equal(isPlatformAdmin('someone@example.com'), false);
  setAddedAdmins([]);
  assert.equal(isPlatformAdmin('second@example.com'), false);
});

test('the access email can say super-admin instead of an organization role', async () => {
  const mail = await renderCredentialsEmail({
    name: 'Kiran', email: 'kiran@example.com', orgName: 'the DashApp super-admin', role: 'admin', access: 'a super-admin of DashApp',
    password: null, signInUrl: 'https://app.example.com/signin', portals: [],
  });
  assert.ok(mail.text.includes('You are now a super-admin of DashApp on DashApp.'));
  assert.ok(mail.html.includes('a super-admin of DashApp'));
});

async function database(): Promise<boolean> {
  const { MongoClient } = await import('mongodb');
  const probe = new MongoClient(process.env.PORTAL_MONGODB_URI ?? '', { serverSelectionTimeoutMS: 1500 });
  try {
    await probe.db().command({ ping: 1 });
  } catch {
    return false;
  } finally {
    await probe.close().catch(() => undefined);
  }
  connectDb();
  for (let i = 0; i < 50 && !dbStatus().connected; i++) await new Promise((r) => setTimeout(r, 100));
  return dbStatus().connected;
}

test('super-admins add, list, email and remove each other, and all see the same data', async (t) => {
  if (!(await database())) return t.skip('MongoDB is not running (npm run db:start)');
  t.after(async () => {
    setAddedAdmins([]);
    await getDb().dropDatabase();
    await getClient().close();
  });
  const sent: Array<{ to: string; subject: string; html: string; text: string }> = [];
  const send = async (m: (typeof sent)[number]) => { sent.push(m); };

  // Root adds a second super-admin: an account with a temporary password, emailed.
  const added = await addSuperAdmin({ name: 'Kiran', email: ' Kiran@Example.com ' }, 'root@dashapp.cloud', send);
  assert.equal(added.account, 'created');
  assert.equal(added.emailed, true);
  assert.equal(added.password, null, 'an emailed password is never answered');
  assert.equal(added.admin.source, 'added');
  assert.equal(added.admin.addedBy, 'root@dashapp.cloud');
  assert.equal(isPlatformAdmin('kiran@example.com'), true, 'access works right away');
  const emailed = /Temporary password: (\S+)/.exec(sent[0]?.text ?? '')?.[1] ?? '';
  assert.ok(sent[0]?.text.includes('a super-admin of DashApp'));
  const kiran = await users().findOne({ email: 'kiran@example.com' });
  assert.ok(kiran && (await verifyPassword(emailed, kiran.passwordHash)));

  await assert.rejects(addSuperAdmin({ name: 'Kiran', email: 'kiran@example.com' }, 'root@dashapp.cloud', send), /already a super-admin/);
  await assert.rejects(addSuperAdmin({ name: 'Root', email: 'root@dashapp.cloud' }, 'kiran@example.com', send), /server configuration/);
  await assert.rejects(addSuperAdmin({ name: '', email: 'bad' }, 'root@dashapp.cloud', send), /name|email/);

  // Kiran adds a third without email: the password is shown once.
  const third = await addSuperAdmin({ name: 'Mina', email: 'mina@example.com', sendEmail: false }, 'kiran@example.com', send);
  assert.ok(third.password);
  assert.equal(third.emailed, false);

  // The list: the configured one first, then the added ones.
  const list = await listSuperAdmins(send);
  assert.equal(list.enforced, true);
  assert.deepEqual(list.admins.map((a) => [a.email, a.source]), [['root@dashapp.cloud', 'environment'], ['kiran@example.com', 'added'], ['mina@example.com', 'added']]);
  assert.equal(list.admins[0]?.hasAccount, false, 'the configured one has not signed up yet');

  // Same role, same data: an organization made by one super-admin is seen and opened by every other.
  await createOrg({ name: 'Acme', slug: 'acme' }, 'root@dashapp.cloud');
  assert.deepEqual((await listOrgs()).map((o) => o.slug), ['acme']);
  for (const email of ['root@dashapp.cloud', 'kiran@example.com', 'mina@example.com']) {
    const mine = await myOrgs(email);
    assert.equal(mine.admin, true);
    assert.deepEqual(mine.orgs.map((o) => [o.slug, o.role]), [['acme', 'owner']], `${email} sees the same organizations`);
  }

  // Resend and reset.
  const resent = await resendSuperAdmin('kiran@example.com', {}, send);
  assert.equal(resent.account, 'existing');
  assert.ok(sent.at(-1)?.text.includes('Password: the one you already use'));
  const reset = await resendSuperAdmin('kiran@example.com', { resetPassword: true }, null);
  assert.equal(reset.account, 'reset');
  assert.ok(reset.password, 'no mail: the new password is shown once');
  await assert.rejects(resendSuperAdmin('nobody@example.com', {}, send), /No such super-admin/);

  // Removing: not yourself, not the configured one; the account stays.
  await assert.rejects(removeSuperAdmin('kiran@example.com', 'Kiran@Example.com'), /cannot remove yourself/);
  await assert.rejects(removeSuperAdmin('root@dashapp.cloud', 'kiran@example.com'), /server configuration/);
  assert.deepEqual(await removeSuperAdmin('mina@example.com', 'kiran@example.com'), { removed: 'mina@example.com' });
  assert.equal(isPlatformAdmin('mina@example.com'), false);
  assert.ok(await users().findOne({ email: 'mina@example.com' }), 'the account stays');
  assert.deepEqual((await myOrgs('mina@example.com')).orgs, [], 'no longer sees every organization');
  await assert.rejects(removeSuperAdmin('mina@example.com', 'kiran@example.com'), /No such super-admin/);

  // Another process changed the list: the refresh picks it up.
  await superAdmins().insertOne({ _id: 'late@example.com', name: 'Late', addedBy: 'root@dashapp.cloud', createdAt: new Date() });
  assert.equal(isPlatformAdmin('late@example.com'), false);
  await refreshSuperAdmins();
  assert.equal(isPlatformAdmin('late@example.com'), true);
});
