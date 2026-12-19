/** Changing the email and the phone, the privacy pages, deleting an account, and the rules for new ones. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import { personOf, startMailServer, startPortal, testDbUri, type Person } from '../testing.ts';
import { ageOn } from './schemas.ts';

const ROOT = 'root@dashapp.cloud';
const PASSWORD = 'correct horse battery';
const DAY = 24 * 60 * 60_000;
const digitsIn = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? '';

/** Stands in for Twilio and keeps the text messages. */
async function startSms(t: TestContext): Promise<{ url: string; texts: Array<{ to: string; body: string }> }> {
  const texts: Array<{ to: string; body: string }> = [];
  const server = createServer((req, res) => {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      const form = new URLSearchParams(data);
      texts.push({ to: form.get('To') ?? '', body: form.get('Body') ?? '' });
      res.writeHead(201, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => void server.close());
  const address = server.address();
  return { url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`, texts };
}

async function setUp(t: TestContext, name: string, env: NodeJS.ProcessEnv = {}) {
  const mail = await startMailServer(t);
  const settings = { PORTAL_ALLOWED_EMAILS: ROOT, PORTAL_SMTP_URL: mail.url, ...env };
  const portal = await startPortal(t, name, settings);
  if (!portal) return null;
  const { call, db } = portal;
  let ips = 0;
  const post = (url: string, body: unknown, as?: Person) => call('POST', url, { body, ...(as ? { as } : {}), ip: `198.51.100.${(ips += 1)}` });
  const signUp = async (person: string, email: string, extra: object = {}) => post('/api/auth/signup', { name: person, email, password: PASSWORD, ...extra });
  const signIn = (email: string) => post('/api/auth/signin', { email, password: PASSWORD });
  /** The newest mail to this address with this subject, taken out of the box. */
  const mailTo = async (to: string, subject: string) => {
    for (let i = 0; i < 1200; i++) {
      const at = mail.mails.findLastIndex((m) => m.to === to && m.subject === subject);
      if (at >= 0) return mail.mails.splice(at, 1)[0]?.text ?? '';
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`No mail "${subject}" to ${to}`);
  };
  const root = personOf(await signUp('Root', ROOT));
  for (const slug of ['acme', 'globex']) await call('POST', '/api/platform/orgs', { as: root, body: { name: slug, slug } });
  const invite = (org: string, email: string, role = 'member', portals = ['crm']) => call('PUT', `/api/platform/orgs/${org}/members`, { as: root, body: { email, role, portals } });
  return { call, db, mail, post, signUp, signIn, mailTo, root, invite, settings };
}

test('full years between a birthday and a day', () => {
  const day = (text: string) => new Date(`${text}T12:00:00Z`);
  assert.equal(ageOn('2008-12-19', day('2026-12-19')), 18);
  assert.equal(ageOn('2008-12-20', day('2026-12-19')), 17);
  assert.equal(ageOn('2008-02-29', day('2026-02-28')), 17);
  assert.equal(ageOn('2008-02-29', day('2026-03-01')), 18);
});

test('a new email address or phone number', async (t) => {
  const sms = await startSms(t);
  const s = await setUp(t, 'contact', { PORTAL_TWILIO_API: sms.url });
  if (!s) return;
  const { call, db, post, signUp, signIn, mailTo, root, invite } = s;
  await invite('acme', 'asha@acme.com', 'admin');
  await invite('globex', 'asha@acme.com');
  await invite('globex', 'new@acme.com', 'member', ['hr']);
  await invite('acme', 'other@acme.com');
  let asha = personOf(await signUp('Asha', 'asha@acme.com'));
  const other = personOf(await signUp('Omar', 'other@acme.com'));
  const start = (kind: string, value: string, as = asha, currentPassword = PASSWORD) => post('/api/profile/contact/start', { kind, value, currentPassword }, as);
  const confirm = (kind: string, challenge: string, oldCode: string, newCode: string, as = asha) => post('/api/profile/contact/confirm', { kind, challenge, oldCode, newCode }, as);

  await t.test('it takes the password, and the answer does not tell whether an address is taken', async () => {
    assert.match((await start('email', 'new@acme.com', asha, 'wrong')).body.error, /^currentPassword: /);
    assert.match((await start('email', 'not an address')).body.error, /^value: /);
    assert.match((await start('email', 'asha@acme.com')).body.error, /^value: This is already/);
    const taken = await start('email', 'other@acme.com');
    const free = await start('email', 'free@acme.com');
    assert.deepEqual([taken.status, Object.keys(taken.body)], [free.status, Object.keys(free.body)]);
    assert.match(await mailTo('other@acme.com', 'This address already has an account'), /nothing was changed/);
    const oldCode = digitsIn(await mailTo('asha@acme.com', 'Your DashApp code'));
    const refused = await confirm('email', taken.body.challenge, oldCode, '000000');
    assert.equal(refused.status, 400);
    assert.doesNotMatch(refused.body.error, /taken|already|exist/);
  });

  await t.test('both codes are needed, by the same person, within five tries', async () => {
    const { challenge } = (await start('email', 'new@acme.com')).body;
    const oldCode = digitsIn(await mailTo('asha@acme.com', 'Your DashApp code'));
    const newCode = digitsIn(await mailTo('new@acme.com', 'Your DashApp code'));
    assert.equal((await confirm('email', challenge, oldCode, oldCode === '123456' ? '654321' : '123456')).status, 400);
    assert.equal((await confirm('phone', challenge, oldCode, newCode)).status, 400, 'a code for one thing does not do another');
    assert.equal((await confirm('email', challenge, oldCode, newCode, other)).status, 400, 'somebody else');
    for (let i = 0; i < 4; i++) assert.equal((await confirm('email', challenge, '000000', '000000')).status, 400);
    assert.equal((await confirm('email', challenge, oldCode, newCode)).status, 400, 'too many tries');
    assert.equal((await call('GET', '/api/auth/me', { as: asha })).body.user.email, 'asha@acme.com');
  });

  await t.test('what the old address opened moves to the new one, and other devices are signed out', async () => {
    const elsewhere = personOf(await signIn('asha@acme.com'));
    const changes = db.collection<{ _id: string; email: string; requestedBy: string; actor: string; status: string }>('platformMemberChanges');
    await changes.insertMany([
      { _id: 'acme|1', email: 'asha@acme.com', requestedBy: 'owner@acme.com', actor: 'owner@acme.com', status: 'waiting' },
      { _id: 'acme|2', email: 'other@acme.com', requestedBy: 'asha@acme.com', actor: 'asha@acme.com', status: 'waiting' },
      { _id: 'acme|3', email: 'asha@acme.com', requestedBy: 'owner@acme.com', actor: 'owner@acme.com', status: 'done' },
    ]);
    const { challenge } = (await start('email', 'new@acme.com')).body;
    const done = await confirm('email', challenge, digitsIn(await mailTo('asha@acme.com', 'Your DashApp code')), digitsIn(await mailTo('new@acme.com', 'Your DashApp code')));
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.email, 'new@acme.com');
    const claims = JSON.parse(Buffer.from(/dashapp_sso=[^.]+\.([^.]+)/.exec(done.headers.getSetCookie().join())?.[1] ?? '', 'base64url').toString());
    assert.equal(claims.email, 'new@acme.com');
    assert.equal((await call('GET', '/api/auth/me', { as: elsewhere })).body.user, null);
    const mine = await db.collection('platformMembers').find({ email: { $in: ['asha@acme.com', 'new@acme.com'] } }).sort({ org: 1 }).toArray();
    assert.deepEqual(mine.map((m) => [m.org, m.email, m.role, m.portals]), [['acme', 'new@acme.com', 'admin', []], ['globex', 'new@acme.com', 'member', ['crm', 'hr']]]);
    const about = await changes.find().sort({ _id: 1 }).toArray();
    assert.deepEqual(about.map((c) => [c.email, c.requestedBy, c.actor]), [
      ['new@acme.com', 'owner@acme.com', 'owner@acme.com'], ['other@acme.com', 'new@acme.com', 'new@acme.com'], ['asha@acme.com', 'owner@acme.com', 'owner@acme.com'],
    ], 'a waiting suspension follows the person');
    assert.equal((await signIn('asha@acme.com')).status, 401);
    asha = personOf(await signIn('new@acme.com'));
    await mailTo('asha@acme.com', 'Your sign-in email was changed');
  });

  await t.test('a fixed super-admin keeps the address; with a mail server the password alone changes nothing', async () => {
    assert.match((await start('email', 'root2@dashapp.cloud', root)).body.error, /server configuration/);
    assert.equal((await call('PUT', '/api/profile/email', { as: other, body: { email: ROOT, currentPassword: PASSWORD } })).status, 409);
  });

  await t.test('a phone number: a code to it and one to the old place; then sign-in codes can go there', async () => {
    assert.match((await start('phone', '+91 98765 43210')).body.error, /cannot send codes by text message/);
    const saved = await call('PUT', '/api/integrations/twilio-sms/env/production', { as: root, body: { accountSid: `AC${'a'.repeat(32)}`, authToken: 'b'.repeat(32), from: '+15005550006' } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    await call('PUT', '/api/integrations/twilio-sms/enabled', { as: root, body: { enabled: true } });
    const first = await start('phone', '+91 98765-43210');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual([first.body.oldTo, first.body.newTo], ['n••••@acme.com', '••••••3210']);
    const text = sms.texts.at(-1);
    assert.equal(text?.to, '+919876543210');
    const done = await confirm('phone', first.body.challenge, digitsIn(await mailTo('new@acme.com', 'Your DashApp code')), digitsIn(text?.body ?? ''));
    assert.equal(done.body.phone, '+919876543210');

    const on = await post('/api/profile/two-factor/message', { currentPassword: PASSWORD, channel: 'sms' }, asha);
    assert.equal((await post('/api/profile/two-factor/message/confirm', { challenge: on.body.challenge, code: digitsIn(sms.texts.at(-1)?.body ?? '') }, asha)).status, 200);
    assert.equal((await post('/api/profile/phone/remove', { currentPassword: PASSWORD }, asha)).status, 409, 'codes go there');
    const { challenge, channel } = (await signIn('new@acme.com')).body.twoFactor;
    assert.deepEqual(channel, { id: 'sms', to: '••••••3210' });
    await post('/api/auth/two-factor/send', { challenge });
    personOf(await post('/api/auth/two-factor', { challenge, method: 'message', code: digitsIn(sms.texts.at(-1)?.body ?? '') }));
  });

  await t.test('only so many codes go to one address, whoever asks', async () => {
    const replies = [];
    for (let i = 0; i < 7; i++) replies.push((await start('email', 'victim@example.com', other)).status);
    assert.ok(replies.includes(200) && replies.at(-1) === 429, replies.join());
  });
});

test('without a mail server the password is enough, but nobody takes an address that opens something', async (t) => {
  const s = await setUp(t, 'nomail', { PORTAL_SMTP_URL: '' });
  if (!s) return;
  const { call, signUp, invite } = s;
  await invite('acme', 'asha@acme.com');
  await invite('acme', 'owner@acme.com', 'owner');
  const asha = personOf(await signUp('Asha', 'asha@acme.com'));
  const change = (email: string) => call('PUT', '/api/profile/email', { as: asha, body: { email, currentPassword: PASSWORD } });
  assert.equal((await change(ROOT)).status, 409);
  assert.equal((await change('owner@acme.com')).status, 409);
  assert.equal((await change('asha2@acme.com')).body.email, 'asha2@acme.com');
  assert.equal((await call('GET', '/api/platform/me', { as: asha })).body.orgs.length, 1, 'access moves with the address');
});

test('privacy: agreements, a copy of the data, deletion after waiting days, and a minimum age', async (t) => {
  const s = await setUp(t, 'privacy');
  if (!s) return;
  const { call, db, post, signUp, signIn, mailTo, root, invite } = s;
  const policy = async (change: object) => {
    const { body: now } = await call('GET', '/api/platform/accounts/policy', { as: root });
    return call('PUT', '/api/platform/accounts/policy', { as: root, body: { ...now, ...change } });
  };
  for (const [email, role] of [['asha@acme.com', 'member'], ['owner@acme.com', 'owner'], ['young@acme.com', 'member'], ['late@acme.com', 'member']] as const) await invite('acme', email, role);
  const asha = personOf(await signUp('Asha', 'asha@acme.com'));
  const owner = personOf(await signUp('Olive', 'owner@acme.com'));

  await t.test('only super-admins set the rules, and an old version is refused', async () => {
    assert.equal((await call('GET', '/api/platform/accounts/policy', { as: owner })).status, 403);
    assert.equal((await call('GET', '/api/platform/accounts/deletions', { as: owner })).status, 403);
    assert.equal((await policy({ termsUrl: 'https://acme.com/terms' })).status, 400, 'terms without a version');
    assert.equal((await policy({ termsUrl: 'http://acme.com/terms', termsVersion: '1' })).status, 400);
    assert.equal((await policy({ termsUrl: 'https://acme.com/terms', termsVersion: '2026-01' })).status, 200);
    assert.equal((await policy({ version: 0 })).status, 409);
  });

  await t.test('people agree once for every version, and the log keeps all of it', async () => {
    const before = (await call('GET', '/api/profile/privacy', { as: asha })).body;
    assert.equal(before.asked.version, '2026-01');
    await post('/api/profile/privacy/agree', {}, asha);
    await post('/api/profile/privacy/agree', {}, asha);
    await policy({ termsVersion: '2026-02' });
    const asked = (await call('GET', '/api/profile/privacy', { as: asha })).body;
    assert.equal(asked.asked.version, '2026-02');
    const after = (await post('/api/profile/privacy/agree', {}, asha)).body;
    assert.equal(after.asked, null);
    assert.deepEqual(after.consents.map((c: { version: string }) => c.version), ['2026-02', '2026-01']);
  });

  await t.test('the copy has what is known and nothing that opens the account', async () => {
    assert.equal((await post('/api/profile/export', {}, asha)).status, 400);
    const copy = await post('/api/profile/export', { currentPassword: PASSWORD }, asha);
    assert.equal(copy.status, 200);
    assert.equal(copy.body.account.email, 'asha@acme.com');
    assert.equal(copy.body.organizations[0].organization, 'acme');
    assert.equal(copy.body.agreements.length, 2);
    assert.ok(copy.body.signIns.length > 0 && copy.body.devices.length > 0);
    assert.doesNotMatch(JSON.stringify(copy.body), /passwordHash|tokenHash|secret|scrypt/i);
    await mailTo('asha@acme.com', 'Your data was downloaded');
  });

  const ask = (as: Person, confirmEmail: string, extra: object = {}) => post('/api/profile/deletion', { confirmEmail, currentPassword: PASSWORD, ...extra }, as);

  await t.test('deleting an account is off until it is allowed, confirmed, and can be taken back', async () => {
    assert.equal((await ask(asha, 'asha@acme.com')).status, 403);
    await policy({ deletionOn: true, deletionDays: 14 });
    assert.equal((await ask(asha, 'asha')).status, 400);
    assert.equal((await ask(asha, 'asha@acme.com', { currentPassword: 'x' })).status, 400);
    assert.match((await ask(owner, 'owner@acme.com')).body.error, /only owner of "acme"/);
    assert.match((await ask(root, ROOT)).body.error, /server configuration/);
    const asked = await ask(asha, 'asha@acme.com', { reason: 'Leaving' });
    assert.equal(asked.status, 200, JSON.stringify(asked.body));
    assert.equal(asked.body.request.dueAt - asked.body.request.requestedAt, 14 * DAY);
    assert.equal((await ask(asha, 'asha@acme.com')).status, 409);
    assert.equal((await signIn('asha@acme.com')).status, 200, 'it works while it waits');
    assert.equal((await call('DELETE', '/api/profile/deletion', { as: asha })).body.request, null);
    assert.equal((await ask(asha, 'asha@acme.com', { reason: 'Leaving' })).status, 200);
  });

  await t.test('the job reminds, deletes what is due, keeps what became the last owner, and repeats safely', async () => {
    const late = personOf(await signUp('Lata', 'late@acme.com'));
    assert.equal((await ask(late, 'late@acme.com')).status, 200);
    const uri = new URL(testDbUri('x'));
    uri.pathname = `/${db.databaseName}`;
    Object.assign(process.env, s.settings, { PORTAL_MONGODB_URI: uri.href, PORTAL_PUBLIC_ORIGIN: 'https://app.example.com' });
    const { connectDb, dbStatus, getClient } = await import('../db.ts');
    const { runDeletions } = await import('./deletion.ts');
    connectDb();
    for (let i = 0; i < 1200 && !dbStatus().connected; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    try {
      const now = Date.now();
      assert.deepEqual(await runDeletions(now + DAY), { deleted: 0, reminded: 0, blocked: 0, failed: 0 });
      assert.deepEqual(await runDeletions(now + 12 * DAY), { deleted: 0, reminded: 2, blocked: 0, failed: 0 });
      await invite('acme', 'late@acme.com', 'owner');
      await db.collection('platformMembers').deleteOne({ email: 'owner@acme.com' });
      assert.deepEqual(await runDeletions(now + 15 * DAY), { deleted: 1, reminded: 0, blocked: 1, failed: 0 });
      assert.deepEqual(await Promise.all([runDeletions(now), runDeletions(now)]).then((r) => r.map((x) => x.deleted)), [0, 0]);
    } finally {
      await getClient().close();
    }
    assert.equal((await call('GET', '/api/auth/me', { as: asha })).body.user, null);
    assert.equal((await signIn('asha@acme.com')).status, 401);
    for (const name of ['users', 'platformMembers']) assert.equal(await db.collection(name).countDocuments({ email: 'asha@acme.com' }), 0, name);
    assert.equal((await call('GET', '/api/auth/me', { as: late })).body.user.email, 'late@acme.com');
    const list = (await call('GET', '/api/platform/accounts/deletions', { as: root })).body;
    assert.deepEqual(list.requests.map((r: { email: string; status: string }) => [r.email, r.status]).sort(), [['a••••@acme.com', 'done'], ['late@acme.com', 'blocked']]);
    assert.equal(list.runs[0].deleted, 1);
    await mailTo('asha@acme.com', 'Your account was deleted');
  });

  await t.test('a minimum age is asked at sign-up and decided here; an organization can ask for more', async () => {
    assert.equal((await policy({ minAge: 13 })).status, 200);
    assert.deepEqual((await call('GET', '/api/auth/signup-rules')).body, { minAge: 13, termsUrl: 'https://acme.com/terms', privacyUrl: '' });
    const year = new Date().getUTCFullYear();
    assert.match((await signUp('Yash', 'young@acme.com')).body.error, /^dob: Enter/);
    assert.match((await signUp('Yash', 'young@acme.com', { dob: `${year - 10}-01-01` })).body.error, /^dob: You must be at least 13/);
    await call('PUT', '/api/platform/orgs/acme/security', { as: root, body: { twoFactor: 'off', minAge: 18, version: 0 } });
    assert.match((await signUp('Yash', 'young@acme.com', { dob: `${year - 16}-01-01` })).body.error, /^dob: You must be at least 18/);
    const made = await signUp('Yash', 'young@acme.com', { dob: `${year - 20}-01-01` });
    assert.equal(made.body.dob, `${year - 20}-01-01`);
    assert.equal((await call('GET', '/api/profile/privacy', { as: personOf(made) })).body.consents[0].how, 'sign-up');
  });
});

test("a portal's own login look, and the way there from a portal", async (t) => {
  const s = await setUp(t, 'looks');
  if (!s) return;
  const { call, signUp, root, invite } = s;
  await invite('acme', 'owner@acme.com', 'owner');
  await invite('acme', 'asha@acme.com');
  await invite('globex', 'boss@globex.com', 'owner');
  const owner = personOf(await signUp('Olive', 'owner@acme.com'));
  const asha = personOf(await signUp('Asha', 'asha@acme.com'));
  const boss = personOf(await signUp('Boris', 'boss@globex.com'));
  const base = '/api/platform/orgs/acme/login-page';
  const look = { heading: 'Sales sign-in', text: '', panelTitle: '', panelText: '', imageAlt: '', brandColor: '#006644', version: 0 };
  const visit = async () => (await call('GET', '/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2Fo%2Facme%2Fleads')).headers.get('location') ?? '';

  for (const [as, status] of [[asha, 403], [boss, 404]] as const) {
    assert.equal((await call('GET', `${base}/portals`, { as })).status, status);
    assert.equal((await call('PUT', `${base}/portals/crm`, { as, body: look })).status, status);
    assert.equal((await call('PUT', `${base}/portals`, { as, body: { fromPortals: true } })).status, status);
  }
  assert.equal((await call('PUT', `${base}/portals`, { as: owner, body: { fromPortals: true } })).status, 409, 'the page is off');
  const { settings } = (await call('GET', base, { as: owner })).body;
  assert.equal((await call('PUT', base, { as: owner, body: { ...settings, enabled: true, slug: 'acme', heading: 'Hello', version: 0 } })).status, 200);
  assert.match(await visit(), /^\/signin\?next=/, 'nothing changes until it is switched on');
  assert.equal((await call('PUT', `${base}/portals/nothing`, { as: owner, body: look })).status, 404);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]).toString('base64');
  const saved = await call('PUT', `${base}/portals/crm`, { as: owner, body: { ...look, image: { mime: 'image/png', data: png } } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await call('PUT', `${base}/portals/crm`, { as: owner, body: look })).status, 409, 'an old version');
  assert.equal((await call('PUT', `${base}/portals`, { as: owner, body: { fromPortals: true } })).body.fromPortals, true);

  const to = await visit();
  assert.equal(to, `/login/acme?portal=crm&next=${encodeURIComponent('/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2Fo%2Facme%2Fleads')}`);
  assert.match((await call('GET', '/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2Fo%2Fglobex')).headers.get('location') ?? '', /^\/signin/);
  const crm = (await call('GET', '/api/login-pages/acme?portal=crm')).body;
  assert.deepEqual([crm.heading, crm.brandColor, crm.name], ['Sales sign-in', '#006644', 'acme']);
  assert.equal((await call('GET', crm.imageUrl)).status, 200);
  assert.equal((await call('GET', '/api/login-pages/acme?portal=hr')).body.heading, 'Hello');
  assert.equal((await call('GET', '/api/login-pages/acme')).body.heading, 'Hello');
  assert.equal((await call('DELETE', `${base}/portals/crm`, { as: owner })).body.version, 0);
  assert.equal((await call('GET', '/api/login-pages/acme?portal=crm')).body.heading, 'Hello');
  await call('DELETE', base, { as: root });
  assert.match(await visit(), /^\/signin/);
});
