import type { IncomingMessage, ServerResponse } from 'node:http';
import { Binary, MongoServerError, type ObjectId } from 'mongodb';
import { z } from 'zod';
import {
  assertNotRateLimited, clientIp, currentTokenHash, loginEvents, recordFailure, requireUserDoc, sessions, toPublic, users,
  type LoginOutcome, type PublicUser,
} from './auth.ts';
import { emailChangeSchema, profileSchema } from './authSchemas.ts';
import { getDb } from './db.ts';
import { verifyPassword } from './password.ts';
import { HttpError, parseInput } from './validate.ts';

export type LoginHistoryItem = { at: number; outcome: LoginOutcome; ip: string; device: string };
export type Profile = { user: PublicUser; loginHistory: LoginHistoryItem[]; activeSessions: number };

type AvatarDoc = { userId: ObjectId; contentType: string; data: Binary; updatedAt: Date };

const MAX_PHOTO_BYTES = 512 * 1024;
const PHOTO_TYPES: Record<string, (bytes: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
};

const avatars = () => getDb().collection<AvatarDoc>('avatars');

export async function getProfile(req: IncomingMessage): Promise<Profile> {
  const user = await requireUserDoc(req);
  const history = await loginEvents().find({ userId: user._id }).sort({ at: -1 }).limit(10).toArray();
  const activeSessions = await sessions().countDocuments({ userId: user._id, expiresAt: { $gt: new Date() } });
  return {
    user: toPublic(user),
    loginHistory: history.map((event) => ({ at: event.at.getTime(), outcome: event.outcome, ip: event.ip, device: event.device })),
    activeSessions,
  };
}

export async function updateProfile(req: IncomingMessage, body: unknown): Promise<PublicUser> {
  const user = await requireUserDoc(req);
  const input = parseInput(profileSchema, body);
  const updated = await users().findOneAndUpdate(
    { _id: user._id },
    { $set: { name: input.name, dob: input.dob || null, updatedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(404, 'Account not found');
  return toPublic(updated);
}

/** Changes the sign-in email after reauthenticating with the current password. */
export async function changeEmail(req: IncomingMessage, body: unknown): Promise<PublicUser> {
  const user = await requireUserDoc(req);
  const input = parseInput(emailChangeSchema, body);
  const ip = clientIp(req);
  assertNotRateLimited(ip, `reauth:${user._id.toHexString()}`);
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    recordFailure(ip, `reauth:${user._id.toHexString()}`);
    throw new HttpError(400, 'currentPassword: The password is incorrect');
  }
  if (input.email === user.email) throw new HttpError(400, 'email: This is already your email address');
  try {
    const updated = await users().findOneAndUpdate({ _id: user._id }, { $set: { email: input.email, updatedAt: new Date() } }, { returnDocument: 'after' });
    if (!updated) throw new HttpError(404, 'Account not found');
    return toPublic(updated);
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) throw new HttpError(409, 'email: Another account already uses this email');
    throw error;
  }
}

export async function signOutOtherSessions(req: IncomingMessage): Promise<{ signedOut: number }> {
  const user = await requireUserDoc(req);
  const result = await sessions().deleteMany({ userId: user._id, tokenHash: { $ne: currentTokenHash(req) ?? '' } });
  return { signedOut: result.deletedCount };
}

/** Accepts a data URL of a PNG, JPEG or WebP image up to 512 KB and checks its real file signature. */
export async function uploadPhoto(req: IncomingMessage, body: unknown): Promise<PublicUser> {
  const user = await requireUserDoc(req);
  const { dataUrl } = parseInput(z.object({ dataUrl: z.string().max(800_000) }), body);
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match?.[1] || !match[2]) throw new HttpError(400, 'Upload a PNG, JPEG or WebP image');
  const contentType = match[1];
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > MAX_PHOTO_BYTES) throw new HttpError(413, 'The photo must be 512 KB or smaller');
  if (!PHOTO_TYPES[contentType]?.(bytes)) throw new HttpError(400, 'The file is not a valid image');
  const now = new Date();
  await avatars().updateOne({ userId: user._id }, { $set: { contentType, data: new Binary(bytes), updatedAt: now } }, { upsert: true });
  const updated = await users().findOneAndUpdate({ _id: user._id }, { $set: { photoUpdatedAt: now, updatedAt: now } }, { returnDocument: 'after' });
  if (!updated) throw new HttpError(404, 'Account not found');
  return toPublic(updated);
}

export async function deletePhoto(req: IncomingMessage): Promise<PublicUser> {
  const user = await requireUserDoc(req);
  await avatars().deleteOne({ userId: user._id });
  const updated = await users().findOneAndUpdate({ _id: user._id }, { $set: { photoUpdatedAt: null, updatedAt: new Date() } }, { returnDocument: 'after' });
  if (!updated) throw new HttpError(404, 'Account not found');
  return toPublic(updated);
}

/** Streams the signed-in user's own photo. */
export async function sendPhoto(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const user = await requireUserDoc(req);
  const avatar = await avatars().findOne({ userId: user._id });
  if (!avatar) throw new HttpError(404, 'No profile photo');
  res.writeHead(200, {
    'content-type': avatar.contentType,
    'cache-control': 'private, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'",
  });
  res.end(Buffer.from(avatar.data.buffer));
}
