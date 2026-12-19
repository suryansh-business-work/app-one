/**
 * Two-step sign-in. After the password a person proves a second thing: a code of their authenticator app, a code sent
 * to the channel they chose, or one of ten recovery codes. The app's key is encrypted with the portal's key file and
 * never answered again after setup; recovery codes are kept as keyed hashes and shown once. A code works once: the
 * step of an app code must be later than the last one used, and a recovery code is removed by the write that finds it.
 * Wrong codes are counted on the account (not on the sign-in, which whoever knows the password can start again).
 */
import { randomInt } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { ObjectId } from 'mongodb';
import { assertNotRateLimited, clearFailures, clientIp, currentTokenHash, recordFailure, requireUserDoc, type UserDoc } from '../auth.ts';
import { getDb } from '../db.ts';
import { verifyPassword } from '../password.ts';
import { decryptSecret, encryptSecret, keyedHash } from '../secrets.ts';
import { HttpError, parseInput } from '../validate.ts';
import { addCode, challenges, codeMatches, expired, find, finish, open, WRONG_CODE } from './codes.ts';
import { addressOn, channelsReady, masked, noticeSoon, sendCode } from './deliver.ts';
import { rulesFor, type RuleFor } from './orgSecurity.ts';
import { endSessions } from './sessions.ts';
import {
  CHANNEL_NAMES, confirmAppSchema, confirmMessageSchema, proofSchema, RECOVERY_CODES, startMessageSchema, type Channel, type Method, type Proof,
} from './schemas.ts';
import { matchingStep, newSecret, otpauthUri } from './totp.ts';

export type TwoFactorDoc = {
  _id: ObjectId;
  app: { secret: string; since: Date; lastStep: number } | null;
  /** A key that was shown but not proved yet. Nothing about signing in changes until it is. */
  pending: { secret: string; expiresAt: Date } | null;
  message: { channel: Channel; since: Date } | null;
  recovery: string[];
  failures: number; failuresSince: Date | null;
  updatedAt: Date;
};

const SETUP_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;
const MAX_FAILURES = 5;

export const twoFactors = () => getDb().collection<TwoFactorDoc>('accountTwoFactor');
export const twoFactorOf = (userId: ObjectId) => twoFactors().findOne({ _id: userId });
export const isOn = (doc: TwoFactorDoc | null): doc is TwoFactorDoc => Boolean(doc && (doc.app || doc.message));

// ── Proving ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Takes one of the account's tries before a code is looked at, so requests side by side cannot share one. */
async function takeTry(userId: ObjectId): Promise<void> {
  const since = new Date(Date.now() - LOCK_MS);
  const taken = await twoFactors().findOneAndUpdate(
    { _id: userId, $or: [{ failures: { $lt: MAX_FAILURES } }, { failuresSince: null }, { failuresSince: { $lte: since } }] },
    [{
      $set: {
        failures: { $cond: [{ $gt: ['$failuresSince', since] }, { $add: ['$failures', 1] }, 1] },
        failuresSince: { $cond: [{ $gt: ['$failuresSince', since] }, '$failuresSince', '$$NOW'] },
      },
    }],
  );
  if (!taken) throw new HttpError(429, 'Too many wrong codes. Try again in 15 minutes.');
}

/** A recovery code the way it is stored: how it was copied (case, spaces, the dash) is not part of it. */
const recoveryHash = (userId: ObjectId, code: string) => keyedHash(`recovery ${userId.toHexString()}`, code.replaceAll(/[\s-]/g, '').toLowerCase());

async function spend(doc: TwoFactorDoc, method: Method, code: string, challenge: string | undefined): Promise<boolean> {
  if (method === 'app') {
    if (!doc.app) return false;
    const step = matchingStep(decryptSecret(doc.app.secret), code.replaceAll(/\s/g, ''));
    // One conditional write: of two requests with the same code, one finds the step already used.
    return step !== null && (await twoFactors().updateOne({ _id: doc._id, 'app.lastStep': { $lt: step } }, { $set: { 'app.lastStep': step } })).modifiedCount === 1;
  }
  if (method === 'recovery') {
    const hash = recoveryHash(doc._id, code);
    return (await twoFactors().updateOne({ _id: doc._id, recovery: hash }, { $pull: { recovery: hash } })).modifiedCount === 1;
  }
  if (!doc.message || !challenge) return false;
  const asked = await challenges().findOne({ _id: challenge, userId: doc._id, expiresAt: { $gt: new Date() } });
  if (!asked || !codeMatches(asked, 'message', code.replaceAll(/\s/g, ''))) return false;
  return (await challenges().updateOne({ _id: challenge, 'codes.message': asked.codes.message ?? '' }, { $unset: { 'codes.message': '' } })).modifiedCount === 1;
}

/** Proves the second step, or throws: one text for every wrong code, 429 after five in 15 minutes. `challenge` is the id of the challenge a sent code belongs to. */
export async function prove(doc: TwoFactorDoc, method: Method, code: string, challenge?: string): Promise<void> {
  await takeTry(doc._id);
  if (!(await spend(doc, method, code, challenge))) throw new HttpError(400, WRONG_CODE);
  await twoFactors().updateOne({ _id: doc._id }, { $set: { failures: 0, failuresSince: null } });
}

/** What a person can choose from at the second step, their app first. */
export function methodsOf(doc: TwoFactorDoc, user: UserDoc) {
  const to = doc.message && addressOn(user, doc.message.channel);
  return {
    methods: [...(doc.app ? ['app'] : []), ...(to ? ['message'] : []), ...(doc.recovery.length ? ['recovery'] : [])] as Method[],
    channel: doc.message && to ? { id: doc.message.channel, to: masked(to) } : null,
  };
}

/** Sends the second step's code to the channel the person chose, for a challenge that is already open. */
export async function sendSecondStep(user: UserDoc, doc: TwoFactorDoc, challengeId: string, what: string): Promise<{ sentTo: string }> {
  const to = doc.message && addressOn(user, doc.message.channel);
  if (!doc.message || !to) throw new HttpError(400, 'Codes by message are not turned on for this account');
  await sendCode(doc.message.channel, to, user.name, await addCode(challengeId, 'message'), what);
  return { sentTo: masked(to) };
}

export async function checkCurrentPassword(req: IncomingMessage, user: UserDoc, password: string): Promise<void> {
  const account = `reauth:${user._id.toHexString()}`;
  assertNotRateLimited(clientIp(req), account);
  if (!(await verifyPassword(password, user.passwordHash))) {
    recordFailure(clientIp(req), account);
    throw new HttpError(400, 'currentPassword: The password is incorrect');
  }
  clearFailures(account);
}

/** Before something important changes: the password again, and the second step when it is on. A borrowed session has neither. */
export async function confirmItIsThem(req: IncomingMessage, user: UserDoc, proof: Proof): Promise<void> {
  await checkCurrentPassword(req, user, proof.currentPassword);
  const doc = await twoFactorOf(user._id);
  if (!isOn(doc)) return;
  if (!proof.method || !proof.code) throw new HttpError(400, 'code: Enter a code of your second step');
  const challenge = proof.challenge && (await find(proof.challenge, 'confirm'))._id;
  await prove(doc, proof.method, proof.code, challenge || undefined);
}

/** `POST /api/profile/confirm/code`: sends a code for [confirmItIsThem] to the channel the person chose. */
export async function sendConfirmCode(req: IncomingMessage): Promise<{ challenge: string; sentTo: string }> {
  const user = await requireUserDoc(req);
  const doc = await twoFactorOf(user._id);
  if (!doc?.message) throw new HttpError(400, 'Codes by message are not turned on for this account');
  const { token, id } = await open('confirm', user);
  return { challenge: token, ...(await sendSecondStep(user, doc, id, 'confirm a change to your account')) };
}

// ── Settings ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function newRecoveryCodes(userId: ObjectId): { codes: string[]; hashes: string[] } {
  const group = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const codes = Array.from({ length: RECOVERY_CODES }, () => `${group()}-${group()}`);
  return { codes, hashes: codes.map((code) => recoveryHash(userId, code)) };
}

export type TwoFactorView = {
  app: { since: number } | null;
  message: { channel: Channel; to: string; since: number } | null;
  recoveryLeft: number;
  /** Where codes can go: the channels this server has, with the person's own address on each. */
  channels: Array<{ id: Channel; name: string; ready: boolean; to: string | null }>;
  required: RuleFor;
};

export async function viewOf(user: UserDoc): Promise<TwoFactorView> {
  const [doc, ready, required] = await Promise.all([twoFactorOf(user._id), channelsReady(), rulesFor(user.email)]);
  const to = doc?.message && addressOn(user, doc.message.channel);
  return {
    app: doc?.app ? { since: doc.app.since.getTime() } : null,
    message: doc?.message ? { channel: doc.message.channel, to: to ? masked(to) : '', since: doc.message.since.getTime() } : null,
    recoveryLeft: doc?.recovery.length ?? 0,
    channels: (['email', 'sms'] as const).map((id) => {
      const address = addressOn(user, id);
      return { id, name: CHANNEL_NAMES[id], ready: ready[id], to: address && masked(address) };
    }),
    required,
  };
}

export const getTwoFactor = async (req: IncomingMessage): Promise<TwoFactorView> => viewOf(await requireUserDoc(req));

const EMPTY: Omit<TwoFactorDoc, '_id' | 'updatedAt'> = { app: null, pending: null, message: null, recovery: [], failures: 0, failuresSince: null };

/** Step one of the app: a new key, shown as a QR code and as text. It counts only after [confirmApp]. */
export async function startApp(req: IncomingMessage, body: unknown): Promise<{ secret: string; uri: string }> {
  const user = await requireUserDoc(req);
  await confirmItIsThem(req, user, parseInput(proofSchema, body));
  const secret = newSecret();
  const now = new Date();
  const { pending: _, ...rest } = EMPTY;
  await twoFactors().updateOne(
    { _id: user._id },
    { $set: { pending: { secret: encryptSecret(secret), expiresAt: new Date(now.getTime() + SETUP_MS) }, updatedAt: now }, $setOnInsert: rest },
    { upsert: true },
  );
  return { secret, uri: otpauthUri(secret, user.email) };
}

type TurnedOn = { recoveryCodes: string[] | null; view: TwoFactorView };

/** After a second step was turned on: recovery codes when there are none, and every other session ends. */
async function turnedOn(req: IncomingMessage, user: UserDoc, what: string): Promise<TurnedOn> {
  let recoveryCodes: string[] | null = null;
  if (!(await twoFactorOf(user._id))?.recovery.length) {
    const { codes, hashes } = newRecoveryCodes(user._id);
    await twoFactors().updateOne({ _id: user._id }, { $set: { recovery: hashes } });
    recoveryCodes = codes;
  }
  await endSessions(user, { except: currentTokenHash(req) });
  noticeSoon(user.email, { name: user.name, subject: 'Two-step sign-in is on', lines: [`Signing in to your account now also needs ${what}.`, 'Other devices were signed out. If this was not you, tell your administrator now.'] });
  return { recoveryCodes, view: await viewOf(user) };
}

export async function confirmApp(req: IncomingMessage, body: unknown): Promise<TurnedOn> {
  const user = await requireUserDoc(req);
  const { code } = parseInput(confirmAppSchema, body);
  const doc = await twoFactorOf(user._id);
  if (!doc?.pending || doc.pending.expiresAt.getTime() < Date.now()) throw expired();
  const step = matchingStep(decryptSecret(doc.pending.secret), code);
  if (step === null) throw new HttpError(400, 'code: This code does not match. Check that the time on your phone is right and try the next one');
  const now = new Date();
  // Only while it is still the key that was checked: a setup started in another tab does not become valid with this code.
  const { modifiedCount } = await twoFactors().updateOne(
    { _id: user._id, 'pending.secret': doc.pending.secret },
    { $set: { app: { secret: doc.pending.secret, since: now, lastStep: step }, pending: null, failures: 0, failuresSince: null, updatedAt: now } },
  );
  if (modifiedCount === 0) throw expired();
  return turnedOn(req, user, 'a code from your authenticator app');
}

/** Codes to email or phone: the person proves the channel reaches them before signing in depends on it. */
export async function startMessage(req: IncomingMessage, body: unknown): Promise<{ challenge: string; sentTo: string }> {
  const user = await requireUserDoc(req);
  const { channel, ...proof } = parseInput(startMessageSchema, body);
  await confirmItIsThem(req, user, proof);
  const to = addressOn(user, channel);
  if (!to) throw new HttpError(400, 'channel: Add your phone number first');
  if (!(await channelsReady())[channel]) throw new HttpError(503, `channel: This server cannot send codes by ${CHANNEL_NAMES[channel].toLowerCase()}`);
  const { token, id } = await open('message', user, { value: channel });
  await sendCode(channel, to, user.name, await addCode(id, 'new'), 'turn on sign-in codes');
  return { challenge: token, sentTo: masked(to) };
}

export async function confirmMessage(req: IncomingMessage, body: unknown): Promise<TurnedOn> {
  const user = await requireUserDoc(req);
  const { challenge, code } = parseInput(confirmMessageSchema, body);
  const { value } = await finish(challenge, 'message', user, { new: code });
  const now = new Date();
  const { message: _, ...rest } = EMPTY;
  await twoFactors().updateOne({ _id: user._id }, { $set: { message: { channel: value as Channel, since: now }, updatedAt: now }, $setOnInsert: rest }, { upsert: true });
  return turnedOn(req, user, `a code sent by ${CHANNEL_NAMES[value as Channel].toLowerCase()}`);
}

/** Turns one way off. An organization that requires two-step sign-in keeps at least what it asks for. */
export async function turnOff(req: IncomingMessage, way: 'app' | 'message', body: unknown): Promise<TwoFactorView> {
  const user = await requireUserDoc(req);
  const proof = parseInput(proofSchema, body);
  const doc = await twoFactorOf(user._id);
  if (!doc?.[way]) throw new HttpError(409, 'This is already off');
  const { rule, orgs } = await rulesFor(user.email);
  const left = way === 'app' ? doc.message : doc.app;
  if (rule !== 'off' && (!left || (rule === 'app' && way === 'app'))) {
    throw new HttpError(409, `${orgs.join(', ')} ${orgs.length === 1 ? 'requires' : 'require'} ${rule === 'app' ? 'an authenticator app' : 'two-step sign-in'}. You can replace it, but not turn it off.`);
  }
  await confirmItIsThem(req, user, proof);
  if (left) await twoFactors().updateOne({ _id: user._id }, { $set: { [way]: null, pending: null, updatedAt: new Date() } });
  else await twoFactors().deleteOne({ _id: user._id });
  noticeSoon(user.email, {
    name: user.name, subject: left ? 'Your second sign-in step changed' : 'Two-step sign-in is off',
    lines: [way === 'app' ? 'Your authenticator app is no longer used to sign in.' : 'Codes are no longer sent when you sign in.', 'If this was not you, change your password now and tell your administrator.'],
  });
  return viewOf(user);
}

/** Ten new recovery codes in place of the old ones. */
export async function renewRecovery(req: IncomingMessage, body: unknown): Promise<TurnedOn> {
  const user = await requireUserDoc(req);
  if (!isOn(await twoFactorOf(user._id))) throw new HttpError(409, 'Turn on two-step sign-in first');
  await confirmItIsThem(req, user, parseInput(proofSchema, body));
  const { codes, hashes } = newRecoveryCodes(user._id);
  await twoFactors().updateOne({ _id: user._id }, { $set: { recovery: hashes, updatedAt: new Date() } });
  noticeSoon(user.email, { name: user.name, subject: 'You have new recovery codes', lines: ['Your old recovery codes no longer work.', 'If this was not you, change your password now and tell your administrator.'] });
  return { recoveryCodes: codes, view: await viewOf(user) };
}
