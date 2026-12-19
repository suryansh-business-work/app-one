/** Two-step sign-in, devices and the rules of organizations, over HTTP against the real server. Most of it is what must not work. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { personOf, startMailServer, startPortal, type Person, type Reply } from '../testing.ts';
import { codeAt, stepAt } from './totp.ts';

const ROOT = 'root@dashapp.cloud';
const PASSWORD = 'correct horse battery';
const digitsIn = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? '';
const claimsOf = (person: Person) => JSON.parse(Buffer.from(/dashapp_sso=[^.;]+\.([^.;]+)/.exec(person.setCookie)?.[1] ?? 'e30', 'base64url').toString());

test('accounts: two-step sign-in, devices and what organizations ask for', async (t) => {
  const mail = await startMailServer(t);
  const portal = await startPortal(t, 'account', { PORTAL_ALLOWED_EMAILS: ROOT, PORTAL_SMTP_URL: mail.url });
  if (!portal) return;
  const { call, db } = portal;
  let ips = 0;
  /** A new address each time, so a limit per address never decides a test that is about something else. */
  const ip = () => `198.51.100.${(ips += 1)}`;
  const post = (url: string, body: unknown, as?: Person) => call('POST', url, { body, ...(as ? { as } : {}), ip: ip() });
  const signUp = async (name: string, email: string) => personOf(await post('/api/auth/signup', { name, email, password: PASSWORD }));
  const signIn = (email: string, password = PASSWORD) => post('/api/auth/signin', { email, password });
  const finish = (challenge: string, code: string, method = 'app') => post('/api/auth/two-factor', { challenge, method, code });
  const factors = db.collection<{ _id: ObjectId; app: { secret: string; lastStep: number } | null; recovery: string[]; failures: number }>('accountTwoFactor');
  /** As if the last code was long ago and nobody guessed. */
  const rest = () => factors.updateMany({}, { $set: { failures: 0 } });
  const fresh = () => factors.updateMany({ app: { $ne: null } }, { $set: { failures: 0, 'app.lastStep': 0 } });
  const signedIn = async (as: Person) => (await call('GET', '/api/auth/me', { as })).body.user !== null;
  const mailTo = async (subject: string) => {
    for (let i = 0; i < 1200; i++) {
      const found = mail.mails.findLast((m) => m.subject === subject);
      if (found) {
        mail.mails.splice(mail.mails.indexOf(found), 1);
        return found;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`No mail "${subject}"`);
  };
  const turnOnApp = async (as: Person) => {
    const started = await post('/api/profile/two-factor/app', { currentPassword: PASSWORD }, as);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const { secret } = started.body as { secret: string };
    const confirmed = await post('/api/profile/two-factor/app/confirm', { code: codeAt(secret, stepAt(Date.now())) }, as);
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    return { secret, codes: confirmed.body.recoveryCodes as string[] };
  };
  const now = (secret: string) => codeAt(secret, stepAt(Date.now()));

  const root = await signUp('Root', ROOT);
  for (const slug of ['acme', 'globex']) await call('POST', '/api/platform/orgs', { as: root, body: { name: slug, slug } });
  const invite = (org: string, email: string, role: string, portals: string[] = []) => call('PUT', `/api/platform/orgs/${org}/members`, { as: root, body: { email, role, portals } });
  await invite('acme', 'owner@acme.com', 'owner');
  await invite('acme', 'admin@acme.com', 'admin');
  await invite('acme', 'asha@acme.com', 'member', ['crm']);
  await invite('acme', 'both@acme.com', 'member', ['crm']);
  await invite('globex', 'both@acme.com', 'member', ['crm']);
  await invite('globex', 'boss@globex.com', 'owner');
  const owner = await signUp('Olive', 'owner@acme.com');
  const admin = await signUp('Adam', 'admin@acme.com');
  const boss = await signUp('Boris', 'boss@globex.com');
  await signUp('Bo', 'both@acme.com');
  let asha = await signUp('Asha', 'asha@acme.com');
  let secret = '';
  let codes: string[] = [];

  await t.test('with nothing turned on, signing in is one request, as before', async () => {
    const reply = await signIn('asha@acme.com');
    assert.equal(reply.status, 200);
    assert.equal(reply.body.email, 'asha@acme.com');
    assert.equal(reply.body.twoFactor, undefined);
    const claims = claimsOf(personOf(reply));
    assert.equal(claims.email, 'asha@acme.com');
    assert.match(claims.sid, /^[0-9a-f]{24}$/);
  });

  await t.test('turning the app on needs the password and a right code, signs other devices out and stores no key in the open', async () => {
    const other = personOf(await signIn('asha@acme.com'));
    assert.equal((await post('/api/profile/two-factor/app', {}, asha)).status, 400);
    assert.match((await post('/api/profile/two-factor/app', { currentPassword: 'wrong' }, asha)).body.error, /^currentPassword: /);
    const started = await post('/api/profile/two-factor/app', { currentPassword: PASSWORD }, asha);
    assert.match(started.body.uri, /^otpauth:\/\/totp\/DashApp:asha@acme\.com\?secret=[A-Z2-7]{32}&issuer=DashApp$/);
    assert.equal((await post('/api/profile/two-factor/app/confirm', { code: '000000' }, asha)).status, 400);
    assert.equal((await signIn('asha@acme.com')).body.twoFactor, undefined, 'a key that was only shown changes nothing');
    ({ secret, codes } = await turnOnApp(asha));
    assert.equal(codes.length, 10);
    assert.equal(new Set(codes).size, 10);
    assert.equal(await signedIn(asha), true);
    assert.equal(await signedIn(other), false, 'other devices are signed out');
    const stored = JSON.stringify(await factors.find().toArray());
    for (const value of [secret, ...codes, ...codes.map((c) => c.replace('-', ''))]) assert.ok(!stored.includes(value));
    const view = await call('GET', '/api/profile/two-factor', { as: asha });
    assert.equal(view.body.recoveryLeft, 10);
    assert.ok(!JSON.stringify(view.body).includes(secret));
  });

  await t.test('the password alone gives no session, no portal cookie and no token for the app', async () => {
    const reply = await signIn('asha@acme.com');
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.headers.getSetCookie(), []);
    assert.deepEqual(reply.body.twoFactor.methods, ['app', 'recovery']);
    assert.equal(reply.body.email, undefined);
    const token = await post('/api/auth/token', { email: 'asha@acme.com', password: PASSWORD });
    assert.equal(token.status, 401);
    assert.match(token.body.error, /^code: /);
    const wrong = await signIn('asha@acme.com', 'not the password');
    const nobody = await signIn('nobody@acme.com', 'not the password');
    assert.deepEqual([wrong.status, wrong.body], [nobody.status, nobody.body], 'a wrong password never tells that a second step is on');
  });

  await t.test('a code works once, also for requests side by side, and never for another sign-in', async () => {
    await fresh();
    const { challenge } = (await signIn('asha@acme.com')).body.twoFactor;
    const code = now(secret);
    const replies = await Promise.all(Array.from({ length: 4 }, () => finish(challenge, code)));
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 400, 400, 400]);
    assert.equal(await signedIn(personOf(replies.find((r) => r.status === 200) as Reply)), true);
    await rest();
    const again = (await signIn('asha@acme.com')).body.twoFactor.challenge;
    assert.equal((await finish(again, code)).status, 400, 'the same code again');
    await rest();
    assert.equal((await finish(challenge, codeAt(secret, stepAt(Date.now()) + 1))).status, 400, 'the finished sign-in again');
    assert.equal((await finish('x'.repeat(43), now(secret))).status, 400);
  });

  await t.test('five wrong codes lock the second step, whoever starts new sign-ins and from where', async () => {
    await fresh();
    for (let i = 0; i < 5; i++) {
      const { challenge } = (await signIn('asha@acme.com')).body.twoFactor;
      assert.equal((await finish(challenge, '000000')).status, 400);
    }
    const { challenge } = (await signIn('asha@acme.com')).body.twoFactor;
    assert.equal((await finish(challenge, now(secret))).status, 429, 'the right code is locked out too');
    assert.equal((await finish(challenge, codes[0] ?? '', 'recovery')).status, 429);
    await fresh();
    const burst = (await signIn('asha@acme.com')).body.twoFactor.challenge;
    const replies = await Promise.all(Array.from({ length: 12 }, (_, i) => finish(burst, `00000${i % 10}`)));
    assert.equal(replies.filter((r) => r.status === 400).length, 5, 'side by side nobody gets more tries');
    assert.equal(replies.filter((r) => r.status === 429).length, 7);
    await fresh();
  });

  await t.test('a recovery code works once, however it is typed, and the count goes down', async () => {
    const code = codes[0] ?? '';
    const first = (await signIn('asha@acme.com')).body.twoFactor.challenge;
    asha = personOf(await finish(first, ` ${code.toUpperCase().replace('-', ' ')} `, 'recovery'));
    const second = (await signIn('asha@acme.com')).body.twoFactor.challenge;
    assert.equal((await finish(second, code, 'recovery')).status, 400);
    assert.equal((await call('GET', '/api/profile/two-factor', { as: asha })).body.recoveryLeft, 9);
    await rest();
    const renewed = await post('/api/profile/two-factor/recovery', { currentPassword: PASSWORD, method: 'recovery', code: codes[1] }, asha);
    assert.equal(renewed.body.recoveryCodes.length, 10);
    assert.equal((await finish(second, codes[2] ?? '', 'recovery')).status, 400, 'the old ones are gone');
    codes = renewed.body.recoveryCodes;
    await rest();
  });

  await t.test('a password change ends a sign-in that waits for its code', async () => {
    const { challenge } = (await signIn('asha@acme.com')).body.twoFactor;
    assert.equal((await call('PUT', '/api/profile/password', { as: asha, body: { currentPassword: PASSWORD, newPassword: `${PASSWORD}!` }, ip: ip() })).status, 200);
    assert.equal((await finish(challenge, codes[0] ?? '', 'recovery')).status, 400);
    await call('PUT', '/api/profile/password', { as: asha, body: { currentPassword: `${PASSWORD}!`, newPassword: PASSWORD }, ip: ip() });
    assert.equal((await call('GET', '/api/profile/two-factor', { as: asha })).body.recoveryLeft, 10, 'and the code was not used up');
  });

  await t.test('a borrowed session cannot change the second step: it has neither the password nor a code', async () => {
    await fresh();
    for (const url of ['two-factor/app', 'two-factor/app/off', 'two-factor/recovery', 'two-factor/message', 'export']) {
      const body = { channel: 'email' };
      assert.equal((await post(`/api/profile/${url}`, { ...body, currentPassword: PASSWORD }, asha)).body.error, 'code: Enter a code of your second step', url);
      assert.equal((await post(`/api/profile/${url}`, { ...body, currentPassword: PASSWORD, method: 'app', code: '000000' }, asha)).status, 400, url);
      await fresh();
    }
    const tries = await Promise.all(Array.from({ length: 1 }, () => post('/api/profile/two-factor/app/off', { currentPassword: 'guess' }, asha)));
    for (let i = 0; i < 4; i++) tries.push(await post('/api/profile/two-factor/app/off', { currentPassword: `guess ${i}` }, asha));
    assert.deepEqual(tries.map((r) => r.status), [400, 400, 400, 400, 400]);
    assert.equal((await post('/api/profile/two-factor/app/off', { currentPassword: 'guess' }, asha)).status, 429, 'guessing the password here is limited as well');
  });

  await t.test('codes by email: sent on request, for one sign-in only, and never in an answer', async () => {
    const start = await post('/api/profile/two-factor/message', { currentPassword: PASSWORD, channel: 'email' }, owner);
    assert.equal(start.body.sentTo, 'o••••@acme.com');
    const typed = digitsIn((await mailTo('Your DashApp code')).text);
    assert.equal((await post('/api/profile/two-factor/message/confirm', { challenge: start.body.challenge, code: typed === '111111' ? '222222' : '111111' }, owner)).status, 400);
    assert.equal((await post('/api/profile/two-factor/message/confirm', { challenge: start.body.challenge, code: typed }, admin)).status, 400, 'somebody else with the same code');
    const on = await post('/api/profile/two-factor/message/confirm', { challenge: start.body.challenge, code: typed }, owner);
    assert.equal(on.body.recoveryCodes.length, 10);
    assert.equal(on.body.view.message.channel, 'email');

    const one = (await signIn('owner@acme.com')).body.twoFactor;
    const two = (await signIn('owner@acme.com')).body.twoFactor;
    assert.deepEqual(one.channel, { id: 'email', to: 'o••••@acme.com' });
    assert.equal((await finish(one.challenge, '123456', 'message')).status, 400, 'nothing was sent yet');
    const sent = await post('/api/auth/two-factor/send', { challenge: one.challenge });
    assert.deepEqual(sent.body, { sentTo: 'o••••@acme.com' });
    const code = digitsIn((await mailTo('Your DashApp code')).text);
    assert.ok(!JSON.stringify(await db.collection('accountChallenges').find().toArray()).includes(code));
    assert.equal((await finish(two.challenge, code, 'message')).status, 400, 'the code belongs to the other sign-in');
    personOf(await finish(one.challenge, code, 'message'));
    assert.equal((await post('/api/auth/two-factor/send', { challenge: one.challenge })).status, 400, 'finished');
    await rest();

    // The app has one form, so its code is found by the account.
    const asked = await post('/api/auth/token', { email: 'owner@acme.com', password: PASSWORD });
    assert.equal(asked.body.error, 'code: Enter the code we sent to o••••@acme.com');
    const appCode = digitsIn((await mailTo('Your DashApp code')).text);
    const token = await post('/api/auth/token', { email: 'owner@acme.com', password: PASSWORD, code: appCode });
    assert.equal(token.status, 200);
    assert.ok(token.body.token);
    assert.equal((await post('/api/auth/token', { email: 'owner@acme.com', password: PASSWORD, code: appCode })).status, 400, 'used');
    assert.equal((await post('/api/profile/two-factor/message', { currentPassword: PASSWORD, channel: 'sms' }, admin)).body.error, 'channel: Add your phone number first');
  });

  await t.test('devices: end one, the others, or all; a stolen cookie is worth nothing afterwards', async () => {
    const [one, two, three] = [personOf(await signIn('admin@acme.com')), personOf(await signIn('admin@acme.com')), personOf(await signIn('admin@acme.com'))];
    const list = (await call('GET', '/api/profile/sessions', { as: one })).body as Array<{ id: string; current: boolean; ip: string }>;
    assert.equal(list.length, 4);
    assert.equal(list[0]?.current, true);
    assert.ok(list.every((d) => d.ip.startsWith('198.51.100.')));
    assert.equal(claimsOf(one).sid, list[0]?.id);
    assert.ok(!JSON.stringify(list).includes('tokenHash'));

    const twoId = claimsOf(two).sid as string;
    assert.equal((await call('DELETE', `/api/profile/sessions/${twoId}`, { as: boss })).status, 404, "another person's device");
    assert.equal(await signedIn(two), true);
    assert.equal((await call('DELETE', `/api/profile/sessions/${twoId}`, { as: one })).body.signedOut, 1);
    assert.equal(await signedIn(two), false);
    assert.equal((await call('GET', '/api/platform/me', { as: two })).status, 401);
    assert.equal((await call('POST', '/api/profile/sessions/revoke-others', { as: one })).body.signedOut, 2);
    assert.deepEqual([await signedIn(one), await signedIn(three), await signedIn(admin)], [true, false, false]);

    const stolen = personOf(await signIn('admin@acme.com'));
    await call('POST', '/api/profile/sessions/revoke-all', { as: one });
    assert.deepEqual([await signedIn(one), await signedIn(stolen)], [false, false]);
    const sso = await call('GET', '/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2F', { as: stolen });
    assert.match(sso.headers.get('location') ?? '', /^\/signin\?next=/, 'and it gets no new portal cookie');
    assert.deepEqual(sso.headers.getSetCookie(), []);
  });

  await t.test('an organization asks for a second step: its people set it up before anything else opens', async () => {
    const adam = personOf(await signIn('admin@acme.com'));
    const rule = (as: Person, body: object, org = 'acme') => call('PUT', `/api/platform/orgs/${org}/security`, { as, body: { minAge: 0, ...body } });
    assert.equal((await rule(asha, { twoFactor: 'any', version: 0 })).status, 403, 'a member');
    assert.equal((await rule(boss, { twoFactor: 'any', version: 0 })).status, 404, 'another organization');
    assert.equal((await call('GET', '/api/platform/orgs/acme/security', { as: boss })).status, 404);
    assert.match((await rule(adam, { twoFactor: 'any', version: 0 })).body.error, /^twoFactor: Turn on two-step sign-in for yourself first/);
    const saved = await rule(owner, { twoFactor: 'any', version: 0 });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal((await rule(owner, { twoFactor: 'off', version: 0 })).status, 409, 'an old version');
    assert.deepEqual(saved.body.people.find((p: { email: string }) => p.email === 'asha@acme.com'), { email: 'asha@acme.com', name: 'Asha', role: 'member', account: true, app: true, message: false });

    const me = await call('GET', '/api/auth/me', { as: adam });
    assert.deepEqual(me.body.setup, { rule: 'any', orgs: ['acme'] });
    assert.match(me.headers.getSetCookie().join(), /dashapp_sso=;/, 'the portals close');
    assert.equal((await call('GET', '/api/platform/me', { as: adam })).status, 403);
    assert.equal((await call('GET', '/api/profile/two-factor', { as: adam })).status, 200);
    assert.match((await call('GET', '/sso?return=https%3A%2F%2Fcrm.dashapp.cloud%2F', { as: adam })).headers.get('location') ?? '', /^\/\?next=/);
    assert.equal((await post('/api/auth/token', { email: 'admin@acme.com', password: PASSWORD })).status, 403);
    const { secret: adamSecret } = await turnOnApp(adam);
    const open = await call('GET', '/api/auth/me', { as: adam });
    assert.equal(open.body.setup, undefined);
    assert.match(open.headers.getSetCookie().join(), /dashapp_sso=ey/);
    await fresh();
    const off = await post('/api/profile/two-factor/app/off', { currentPassword: PASSWORD, method: 'app', code: now(adamSecret) }, adam);
    assert.equal(off.status, 409);
    assert.match(off.body.error, /acme requires two-step sign-in/);
    assert.equal((await call('GET', '/api/auth/me', { as: boss })).body.setup, undefined, 'other organizations are not touched');
  });

  await t.test('a reset for someone who lost their phone: with a reason, by the right people only', async () => {
    const adam = personOf(await finish((await signIn('admin@acme.com')).body.twoFactor.challenge, 'x', 'recovery').then(async () => {
      await fresh();
      const doc = await db.collection('users').findOne({ email: 'admin@acme.com' });
      await factors.deleteOne({ _id: doc?._id });
      return signIn('admin@acme.com');
    }));
    const { secret: adamSecret } = await turnOnApp(adam);
    const reset = async (as: Person, email: string, extra: object = {}, org = 'acme') => {
      await fresh();
      return post(`/api/platform/orgs/${org}/security/reset`, { email, reason: 'Lost the phone', currentPassword: PASSWORD, method: 'app', code: now(adamSecret), ...extra }, as);
    };
    assert.equal((await reset(asha, 'both@acme.com')).status, 403, 'a member');
    assert.equal((await reset(boss, 'asha@acme.com')).status, 404, 'another organization');
    assert.equal((await reset(boss, 'asha@acme.com', {}, 'globex')).status, 404, 'somebody who is not theirs');
    assert.equal((await reset(adam, 'admin@acme.com')).status, 403, 'themselves');
    assert.equal((await reset(adam, 'owner@acme.com')).status, 403, 'an owner');
    assert.match((await reset(adam, 'both@acme.com')).body.error, /Only a super-admin/, 'somebody whose account opens another organization too');
    assert.equal((await reset(adam, 'asha@acme.com', { reason: '' })).status, 400);
    assert.equal((await reset(adam, 'asha@acme.com', { code: '000000' })).status, 400);
    assert.equal(await signedIn(asha), true);
    const done = await reset(adam, 'asha@acme.com');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual([done.body.log[0].email, done.body.log[0].by, done.body.log[0].reason], ['asha@acme.com', 'admin@acme.com', 'Lost the phone']);
    assert.equal(await signedIn(asha), false, 'every session ended');
    assert.match((await mailTo('Your two-step sign-in was reset')).text, /Lost the phone/);
    assert.equal((await reset(adam, 'asha@acme.com')).status, 409, 'nothing left to reset');
    assert.equal((await post('/api/platform/accounts/reset-two-factor', { email: 'owner@acme.com', reason: 'Lost', currentPassword: PASSWORD }, adam)).status, 403);
    assert.equal((await post('/api/platform/accounts/reset-two-factor', { email: 'owner@acme.com', reason: 'Lost', currentPassword: PASSWORD }, root)).body.reset, 'owner@acme.com');
  });

  await t.test('nothing that opens an account is in the sign-in history, and what happened is', async () => {
    const back = personOf(await signIn('asha@acme.com'));
    const { loginHistory } = (await call('GET', '/api/profile', { as: back })).body as { loginHistory: Array<{ outcome: string }> };
    assert.ok(loginHistory.length > 0);
    const all = await db.collection('loginEvents').distinct('outcome');
    assert.deepEqual(all.sort(), ['code-failed', 'code-needed', 'failed', 'signup', 'success']);
    const token = /portal_session=([^;]+)/.exec(back.cookie)?.[1] ?? '';
    const stored = await db.collection('sessions').findOne({ tokenHash: createHash('sha256').update(token).digest('hex') });
    assert.ok(stored && !JSON.stringify(stored).includes(token));
  });
});
