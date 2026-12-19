/**
 * Tells the organizations which of their people used DashApp on a day, with `superadmin.member.seen`
 * (`data: { org, email, day }`): the day only, once a day, without the time, the place or the device. The Admin portal
 * draws its active members and the yearly activity from it.
 */
import { MongoServerError } from 'mongodb';
import { getDb } from '../db.ts';
import { queueEvent } from './events.ts';
import { members } from './tenants.ts';

export const SEEN_EVENT = 'superadmin.member.seen';

/** Who was already told today; the documents go after three days (db.ts). */
const told = () => getDb().collection<{ _id: string; at: Date }>('platformMemberSeen');

/** Answers how many organizations were told: none when they know it already. */
export async function tellSeen(email: string, at = new Date()): Promise<number> {
  if (!process.env.PORTAL_AMQP_URL) return 0;
  const day = at.toISOString().slice(0, 10);
  try {
    await told().insertOne({ _id: `${email}|${day}`, at });
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return 0;
    throw error;
  }
  const orgs = await members().find({ email }, { projection: { org: 1 } }).toArray();
  // Without an organization on the event itself: the portals then keep it out of their activity logs.
  for (const { org } of orgs) await queueEvent(SEEN_EVENT, '', email, { org, email, day });
  return orgs.length;
}

/** The same without waiting: a sign-in never fails because of it. */
export function seenSoon(email: string): void {
  tellSeen(email).catch((error: unknown) => console.error('Could not tell who was here:', error instanceof Error ? error.message : error));
}
