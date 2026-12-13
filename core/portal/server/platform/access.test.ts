import assert from 'node:assert/strict';
import { createPrivateKey, randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import test from 'node:test';

// A throwaway database on the local MongoDB (npm run db:start); the database tests skip when it is not running.
process.env.PORTAL_MONGODB_URI ??= `mongodb://127.0.0.1:27017/portal_test_${randomUUID().slice(0, 8)}?replicaSet=rs0&directConnection=true`;

const { connectDb, dbStatus, getDb, getClient } = await import('../db.ts');
const { temporaryPassword, grantAccess, portalsFor, signInUrl } = await import('./access.ts');
const { renderCredentialsEmail, credentialsText, escapeHtml, credentialsSubject } = await import('./credentialsEmail.ts');
const { mailConfigured, setSender, sender } = await import('../mailer.ts');
const { issueAppToken, sessions, users } = await import('../auth.ts');
const { createOrg, members } = await import('./tenants.ts');
const { setSsoKey } = await import('./sso.ts');
const { verifyPassword } = await import('../password.ts');

const PRIVATE = '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIAMX1HJTrm16I7I3LRxumyR4tRs9rv8kjp+PY1FZQF58\n-----END PRIVATE KEY-----\n';
const req = { headers: { 'user-agent': 'DashAppClient/1.0' }, socket: { remoteAddress: '10.0.0.9' } } as unknown as IncomingMessage;

test('temporary passwords are four readable groups from a fair alphabet', () => {
  const p = temporaryPassword();
  assert.match(p, /^[A-HJ-NP-Za-km-z2-9]{4}(-[A-HJ-NP-Za-km-z2-9]{4}){3}$/);
  assert.notEqual(p, temporaryPassword());
  // Bytes past the last whole run of the alphabet are thrown away instead of skewing the first letters.
  let calls = 0;
  const fake = (n: number) => { calls++; return Buffer.alloc(n, calls === 1 ? 255 : 0); };
  assert.equal(temporaryPassword(fake), 'AAAA-AAAA-AAAA-AAAA');
  assert.equal(calls, 2);
});

test('the access email carries the login details, escaped, in HTML and text', async () => {
  const input = {
    name: 'Asha <script>', email: 'asha@acme.com', orgName: 'Acme & Sons', role: 'owner' as const, password: 'aB3d-Xy7k-Qm2p-Rt9w',
    signInUrl: 'https://app.dashapp.cloud/signin', portals: [{ name: 'Client', url: 'https://client.dashapp.cloud/o/acme' }],
  };
  const mail = await renderCredentialsEmail(input);
  assert.equal(mail.subject, 'Your DashApp access for Acme & Sons');
  assert.ok(mail.html.includes('aB3d-Xy7k-Qm2p-Rt9w'));
  assert.ok(mail.html.includes('Acme &amp; Sons'));
  assert.ok(!mail.html.includes('<script>'), 'names are escaped');
  assert.ok(mail.html.includes('https://app.dashapp.cloud/signin'));
  assert.ok(mail.html.includes('https://client.dashapp.cloud/o/acme'));
  assert.ok(mail.text.includes('Temporary password: aB3d-Xy7k-Qm2p-Rt9w'));
  assert.ok(mail.text.includes('Profile → Password'));

  const existing = await renderCredentialsEmail({ ...input, password: null, role: 'admin', portals: [] });
  assert.ok(existing.html.includes('The one you already use for DashApp'));
  assert.ok(!existing.html.includes('Temporary password'));
  assert.ok(credentialsText({ ...input, password: null, portals: [] }).includes('Password: the one you already use'));
  assert.equal(credentialsSubject({ orgName: 'A\r\nBcc: x' }), 'Your DashApp access for A Bcc: x', 'no header injection');
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('mail is off until a relay is set', () => {
  assert.equal(mailConfigured({}), false);
  assert.equal(mailConfigured({ PORTAL_SMTP_URL: 'smtp://postfix:587' }), true);
  setSender(null);
  if (!process.env.PORTAL_SMTP_URL) assert.equal(sender(), null);
  assert.ok(signInUrl().endsWith('/signin'));
  assert.ok(Array.isArray(portalsFor('acme')));
});

async function database(): Promise<boolean> {
  // A quick probe first: connectDb retries forever, which would keep the test process alive without MongoDB.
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

test('platform admins give an organization its owner, who gets an account and the details by email', async (t) => {
  if (!(await database())) return t.skip('MongoDB is not running (npm run db:start)');
  setSsoKey(createPrivateKey(PRIVATE));
  t.after(async () => {
    setSsoKey(null);
    await getDb().dropDatabase();
    await getClient().close();
  });
  await createOrg({ name: 'Acme', slug: 'acme' }, 'root@dashapp.cloud');
  const sent: Array<{ to: string; subject: string; html: string; text: string }> = [];
  const send = async (m: (typeof sent)[number]) => { sent.push(m); };

  const first = await grantAccess('acme', { name: 'Asha', email: ' Asha@Acme.com ' }, 'root@dashapp.cloud', send);
  assert.deepEqual({ ...first, password: null }, { email: 'asha@acme.com', role: 'owner', account: 'created', emailed: true, emailError: null, password: null });
  assert.equal(first.password, null, 'an emailed password is never answered');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.to, 'asha@acme.com');
  const emailed = /Temporary password: (\S+)/.exec(sent[0]?.text ?? '')?.[1] ?? '';
  const user = await users().findOne({ email: 'asha@acme.com' });
  assert.ok(user && (await verifyPassword(emailed, user.passwordHash)), 'the emailed password signs in');
  assert.equal((await members().findOne({ _id: 'acme|asha@acme.com' }))?.role, 'owner');

  // The app signs in with it and gets the portals' token.
  const token = await issueAppToken(req, { email: 'asha@acme.com', password: emailed });
  assert.equal(token.user.email, 'asha@acme.com');
  assert.equal(token.token.split('.').length, 3);
  await assert.rejects(issueAppToken(req, { email: 'asha@acme.com', password: 'wrong-password' }), /Email or password is incorrect/);

  // Again, as an admin: the account exists, so the email says to use the current password.
  const again = await grantAccess('acme', { name: 'Asha', email: 'asha@acme.com', role: 'admin' }, 'root@dashapp.cloud', send);
  assert.equal(again.account, 'existing');
  assert.equal(again.password, null);
  assert.ok(sent[1]?.text.includes('Password: the one you already use'));
  assert.equal((await members().findOne({ _id: 'acme|asha@acme.com' }))?.role, 'admin');

  // A reset when mail is down: a new password, old sessions gone, and the password shown to the platform admin.
  await sessions().insertOne({ tokenHash: 'x', userId: user._id, createdAt: new Date(), lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 60_000), userAgent: '' });
  const reset = await grantAccess('acme', { name: 'Asha', email: 'asha@acme.com', resetPassword: true }, 'root@dashapp.cloud', async () => { throw new Error('relay down'); });
  assert.equal(reset.account, 'reset');
  assert.equal(reset.emailed, false);
  assert.match(reset.emailError ?? '', /could not be sent/);
  assert.ok(reset.password && (await verifyPassword(reset.password, (await users().findOne({ email: 'asha@acme.com' }))?.passwordHash ?? '')));
  assert.equal(await sessions().countDocuments({ userId: user._id }), 0);

  // No relay at all, and no email asked for.
  const noMail = await grantAccess('acme', { name: 'Ravi', email: 'ravi@acme.com' }, 'root@dashapp.cloud', null);
  assert.equal(noMail.emailed, false);
  assert.match(noMail.emailError ?? '', /not set up/);
  assert.ok(noMail.password);
  const quiet = await grantAccess('acme', { name: 'Mina', email: 'mina@acme.com', sendEmail: false }, 'root@dashapp.cloud', send);
  assert.equal(quiet.emailError, null);
  assert.ok(quiet.password, 'not emailed, so shown once');
  assert.equal(sent.length, 2);

  await assert.rejects(grantAccess('acme', { name: '', email: 'bad' }, 'root@dashapp.cloud', send), /name|email/);
  await assert.rejects(grantAccess('nope', { name: 'X', email: 'x@y.com' }, 'root@dashapp.cloud', send), /No such organization/);
});
