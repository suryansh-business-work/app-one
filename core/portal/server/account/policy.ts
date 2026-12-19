/** The rules for every account, set by super-admins: minimum age, the terms people agree to, deleting an account. */
import type { IncomingMessage } from 'node:http';
import type { ObjectId } from 'mongodb';
import { requireUserDoc } from '../auth.ts';
import { getDb } from '../db.ts';
import { HttpError, parseInput } from '../validate.ts';
import { minAgeFor } from './orgSecurity.ts';
import { ageOn, DEFAULT_POLICY, policySchema, type PolicyInput } from './schemas.ts';

type PolicyDoc = PolicyInput & { _id: 'default'; updatedAt: Date; updatedBy: string };
/** Append-only: the last line of a person is what they agree to now, the ones before it how it got there. */
export type ConsentDoc = { userId: ObjectId; kind: 'terms'; version: string; termsUrl: string; privacyUrl: string; at: Date; ip: string | null; how: 'sign-up' | 'asked' };

const policies = () => getDb().collection<PolicyDoc>('accountPolicy');
export const consents = () => getDb().collection<ConsentDoc>('accountConsents');

export async function readPolicy(): Promise<PolicyInput> {
  const doc = await policies().findOne({ _id: 'default' });
  if (!doc) return DEFAULT_POLICY;
  const { minAge, termsUrl, privacyUrl, termsVersion, deletionOn, deletionDays, version } = doc;
  return { minAge, termsUrl, privacyUrl, termsVersion, deletionOn, deletionDays, version };
}

export async function savePolicy(body: unknown, actor: string): Promise<PolicyInput> {
  const { version, ...input } = parseInput(policySchema, body);
  const set = { ...input, updatedAt: new Date(), updatedBy: actor };
  const saved = version === 0
    ? (await policies().updateOne({ _id: 'default' }, { $setOnInsert: { ...set, version: 1 } }, { upsert: true })).upsertedCount
    : (await policies().updateOne({ _id: 'default', version }, { $set: set, $inc: { version: 1 } })).matchedCount;
  if (saved === 0) throw new HttpError(409, 'Someone else changed these settings. Reload and try again.');
  return readPolicy();
}

/** What the sign-up page has to ask. The age of an organization is asked when the email it invited is entered. */
export async function signUpRules(): Promise<{ minAge: number; termsUrl: string; privacyUrl: string }> {
  const { minAge, termsUrl, privacyUrl } = await readPolicy();
  return { minAge, termsUrl, privacyUrl };
}

/** Refuses a sign-up that the rules do not allow. */
export async function checkSignUp(email: string, dob: string): Promise<void> {
  const least = Math.max((await readPolicy()).minAge, await minAgeFor(email));
  if (least === 0) return;
  if (!dob) throw new HttpError(400, 'dob: Enter your date of birth');
  if (ageOn(dob) < least) throw new HttpError(403, `dob: You must be at least ${least} years old to create an account`);
}

const asks = (policy: PolicyInput): boolean => policy.termsVersion !== '' && (policy.termsUrl !== '' || policy.privacyUrl !== '');

export async function recordConsent(userId: ObjectId, ip: string, how: ConsentDoc['how']): Promise<void> {
  const policy = await readPolicy();
  if (!asks(policy)) return;
  await consents().insertOne({ userId, kind: 'terms', version: policy.termsVersion, termsUrl: policy.termsUrl, privacyUrl: policy.privacyUrl, at: new Date(), ip, how });
}

export type PrivacyView = {
  /** The terms this person still has to agree to, or null. */
  asked: { version: string; termsUrl: string; privacyUrl: string } | null;
  consents: Array<{ version: string; termsUrl: string; privacyUrl: string; at: number; how: ConsentDoc['how'] }>;
};

export async function privacyOf(userId: ObjectId): Promise<PrivacyView> {
  const [policy, given] = await Promise.all([readPolicy(), consents().find({ userId }).sort({ at: -1 }).limit(100).toArray()]);
  const { termsVersion: version, termsUrl, privacyUrl } = policy;
  return {
    asked: asks(policy) && given[0]?.version !== version ? { version, termsUrl, privacyUrl } : null,
    consents: given.map((c) => ({ version: c.version, termsUrl: c.termsUrl, privacyUrl: c.privacyUrl, at: c.at.getTime(), how: c.how })),
  };
}

export async function agree(req: IncomingMessage, ip: string): Promise<PrivacyView> {
  const user = await requireUserDoc(req);
  if ((await privacyOf(user._id)).asked) await recordConsent(user._id, ip, 'asked');
  return privacyOf(user._id);
}
