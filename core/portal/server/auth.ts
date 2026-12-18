import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { MongoServerError, ObjectId } from 'mongodb';
import { passwordChangeSchema, signInSchema, signUpSchema } from './authSchemas.ts';
import { getDb } from './db.ts';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password.ts';
import { cookieSecurity, PUBLIC_MODE, requestIp, signupAllowed } from './publicMode.ts';
import { describeDevice } from './userAgent.ts';
import { clearSso, issueSso, signToken, SSO_TTL_SECONDS } from './platform/sso.ts';
import { invited, isPlatformAdmin } from './platform/tenants.ts';
import { HttpError, parseInput } from './validate.ts';

export type PublicUser = { id: string; name: string; email: string; dob: string | null; photoVersion: number | null; createdAt: number };
export type UserDoc = {
  _id: ObjectId; name: string; email: string; passwordHash: string; createdAt: Date; updatedAt: Date;
  dob?: string | null; photoUpdatedAt?: Date | null;
};
type SessionDoc = { tokenHash: string; userId: ObjectId; createdAt: Date; lastSeenAt: Date; expiresAt: Date; userAgent: string };
export type LoginOutcome = 'signup' | 'success' | 'failed';
export type LoginEventDoc = { userId: ObjectId; at: Date; outcome: LoginOutcome; ip: string; device: string; expiresAt: Date };

const COOKIE = 'portal_session';
const ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const IDLE_TTL_MS = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const LOGIN_HISTORY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_ACCOUNT = 5;
const MAX_FAILURES_PER_IP = 20;

const failures = new Map<string, number[]>();

export const users = () => getDb().collection<UserDoc>('users');
export const sessions = () => getDb().collection<SessionDoc>('sessions');
export const loginEvents = () => getDb().collection<LoginEventDoc>('loginEvents');

export function toPublic(user: UserDoc): PublicUser {
  return {
    id: user._id.toHexString(), name: user.name, email: user.email, dob: user.dob ?? null,
    photoVersion: user.photoUpdatedAt ? user.photoUpdatedAt.getTime() : null, createdAt: user.createdAt.getTime(),
  };
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function clientIp(req: IncomingMessage): string {
  return requestIp(PUBLIC_MODE, req.headers['x-real-ip'], req.socket.remoteAddress);
}

function recentFailures(key: string, now: number): number[] {
  const recent = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  failures.set(key, recent);
  return recent;
}

/** Limits password attempts (sign-in and reauthentication) per account and per IP address. */
export function assertNotRateLimited(ip: string, accountKey: string): void {
  const now = Date.now();
  const account = recentFailures(`a:${accountKey}`, now);
  const address = recentFailures(`i:${ip}`, now);
  if (account.length >= MAX_FAILURES_PER_ACCOUNT || address.length >= MAX_FAILURES_PER_IP) {
    const oldest = Math.min(...(account.length >= MAX_FAILURES_PER_ACCOUNT ? account : address));
    const minutes = Math.ceil((WINDOW_MS - (now - oldest)) / 60_000);
    throw new HttpError(429, `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  }
}

export function recordFailure(ip: string, accountKey: string): void {
  const now = Date.now();
  for (const key of [`a:${accountKey}`, `i:${ip}`]) failures.set(key, [...recentFailures(key, now), now]);
}

/** After a new password: earlier wrong ones no longer count against the account. */
export function clearFailures(accountKey: string): void {
  failures.delete(`a:${accountKey}`);
}

export async function recordLogin(req: IncomingMessage, userId: ObjectId, outcome: LoginOutcome): Promise<void> {
  const at = new Date();
  await loginEvents().insertOne({
    userId, at, outcome, ip: clientIp(req), device: describeDevice(String(req.headers['user-agent'] ?? '')),
    expiresAt: new Date(at.getTime() + LOGIN_HISTORY_TTL_MS),
  });
}

function readCookie(req: IncomingMessage): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return rest.join('=') || null;
  }
  return null;
}

/** The hash of the caller's session token, used to mark or keep the current session. */
export function currentTokenHash(req: IncomingMessage): string | null {
  const token = readCookie(req);
  return token && token.length <= 100 ? sha256(token) : null;
}

function setCookie(res: ServerResponse, token: string, maxAgeSeconds: number): void {
  res.setHeader('set-cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAgeSeconds}${cookieSecurity(PUBLIC_MODE)}`);
}

async function startSession(req: IncomingMessage, res: ServerResponse, userId: ObjectId): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  await sessions().insertOne({
    tokenHash: sha256(token), userId, createdAt: now, lastSeenAt: now,
    expiresAt: new Date(now.getTime() + ABSOLUTE_TTL_MS), userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
  });
  setCookie(res, token, ABSOLUTE_TTL_MS / 1000);
  const user = await users().findOne({ _id: userId });
  if (user) refreshSso(res, user);
}

/** Sets the organization portals' sign-in cookie for this person (core/platform/README.md "Sign-in"). */
export function refreshSso(res: ServerResponse, user: UserDoc): void {
  issueSso(res, { id: user._id.toHexString(), email: user.email, name: user.name, admin: isPlatformAdmin(user.email) }, PUBLIC_MODE.origin !== null);
}

export async function signUp(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<PublicUser> {
  const input = parseInput(signUpSchema, body);
  if (!signupAllowed(PUBLIC_MODE, input.email) && !isPlatformAdmin(input.email) && !(await invited(input.email))) throw new HttpError(403, 'email: Sign-up on this portal is by invitation only');
  const now = new Date();
  const doc: UserDoc = { _id: new ObjectId(), name: input.name, email: input.email, passwordHash: await hashPassword(input.password), createdAt: now, updatedAt: now, dob: null, photoUpdatedAt: null };
  try {
    await users().insertOne(doc);
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) throw new HttpError(409, 'email: An account with this email already exists');
    throw error;
  }
  await recordLogin(req, doc._id, 'signup');
  await startSession(req, res, doc._id);
  return toPublic(doc);
}

/** Checks an email and password (rate limited, timing-safe for unknown emails); answers the account. */
async function checkPassword(req: IncomingMessage, body: unknown): Promise<UserDoc> {
  const input = parseInput(signInSchema, body);
  const ip = clientIp(req);
  assertNotRateLimited(ip, input.email);
  const user = await users().findOne({ email: input.email });
  const valid = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !valid) {
    recordFailure(ip, input.email);
    if (user) await recordLogin(req, user._id, 'failed');
    throw new HttpError(401, 'Email or password is incorrect');
  }
  clearFailures(input.email);
  await recordLogin(req, user._id, 'success');
  return user;
}

export async function signIn(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<PublicUser> {
  const user = await checkPassword(req, body);
  await startSession(req, res, user._id);
  return toPublic(user);
}

/**
 * `POST /api/auth/token`: the mobile app's email and password sign-in. Answers the portals' sign-in token (the same
 * Ed25519 JWT as the SSO cookie, 12 hours) for the app to send as `Authorization: Bearer`.
 */
export async function issueAppToken(req: IncomingMessage, body: unknown) {
  const user = await checkPassword(req, body);
  const admin = isPlatformAdmin(user.email);
  const now = Math.floor(Date.now() / 1000);
  const token = signToken({ id: user._id.toHexString(), email: user.email, name: user.name, admin }, now);
  if (!token) throw new HttpError(503, 'Sign-in for the app is not set up on this server yet');
  return { token, expiresAt: now + SSO_TTL_SECONDS, user: { email: user.email, name: user.name, admin } };
}

/** Changes the signed-in person's password after checking the current one; their other sessions end. */
export async function changePassword(req: IncomingMessage, body: unknown): Promise<{ changed: true; signedOut: number }> {
  const user = await requireUserDoc(req);
  const input = parseInput(passwordChangeSchema, body);
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) throw new HttpError(400, 'currentPassword: The password is incorrect');
  if (input.currentPassword === input.newPassword) throw new HttpError(400, 'newPassword: Choose a password different from the current one');
  await users().updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(input.newPassword), updatedAt: new Date() } });
  const current = currentTokenHash(req);
  const removed = await sessions().deleteMany({ userId: user._id, ...(current ? { tokenHash: { $ne: current } } : {}) });
  return { changed: true, signedOut: removed.deletedCount };
}

export async function signOut(req: IncomingMessage, res: ServerResponse): Promise<{ signedOut: true }> {
  const tokenHash = currentTokenHash(req);
  if (tokenHash) await sessions().deleteOne({ tokenHash });
  setCookie(res, '', 0);
  clearSso(res, PUBLIC_MODE.origin !== null);
  return { signedOut: true };
}

/** Returns the signed-in user document, or null. Expires sessions after the idle or absolute timeout. */
export async function currentUserDoc(req: IncomingMessage): Promise<UserDoc | null> {
  const tokenHash = currentTokenHash(req);
  if (!tokenHash) return null;
  const now = Date.now();
  const session = await sessions().findOne({ tokenHash, expiresAt: { $gt: new Date(now) } });
  if (!session) return null;
  if (now - session.lastSeenAt.getTime() > IDLE_TTL_MS) {
    await sessions().deleteOne({ tokenHash });
    return null;
  }
  if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await sessions().updateOne({ tokenHash }, { $set: { lastSeenAt: new Date(now) } });
  }
  return users().findOne({ _id: session.userId });
}

export async function currentUser(req: IncomingMessage): Promise<PublicUser | null> {
  const user = await currentUserDoc(req);
  return user ? toPublic(user) : null;
}

export async function requireUserDoc(req: IncomingMessage): Promise<UserDoc> {
  const user = await currentUserDoc(req);
  if (!user) throw new HttpError(401, 'Sign in to continue');
  return user;
}

export async function requireUser(req: IncomingMessage): Promise<PublicUser> {
  return toPublic(await requireUserDoc(req));
}
