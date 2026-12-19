/**
 * Giving a person access to an organization (its owner, an admin, or a member with some portals): the membership, an account with a temporary
 * password when they have none (or a new one on request), and an email with the login details. When mail is not set
 * up or the send fails, the temporary password is answered once to the platform admin so they can pass it on.
 */
import { randomBytes } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { endSessions } from '../account/sessions.ts';
import { users, type UserDoc } from '../auth.ts';
import { sender, type Sender } from '../mailer.ts';
import { hashPassword } from '../password.ts';
import { PUBLIC_MODE } from '../publicMode.ts';
import { parseInput } from '../validate.ts';
import { appUrl, catalog } from './catalog.ts';
import { renderCredentialsEmail } from './credentialsEmail.ts';
import { getOrg, upsertMember, type Role } from './tenants.ts';

export const accessSchema = z.object({
  name: z.string().trim().min(1, 'Enter their name').max(80, 'Use 80 characters or fewer'),
  email: z.string().trim().toLowerCase().max(254, 'Use 254 characters or fewer').pipe(z.email('Enter a valid email address')),
  role: z.enum(['owner', 'admin', 'member']).default('owner'),
  /** A member's portals; owners and admins open every portal. */
  portals: z.array(z.string()).max(50).default([]),
  /** Email the login details (default on). */
  sendEmail: z.boolean().default(true),
  /** Give an existing account a new temporary password (default: they keep theirs). */
  resetPassword: z.boolean().default(false),
});
export type AccessInput = z.infer<typeof accessSchema>;

export type AccessResult = {
  email: string;
  role: Role;
  account: 'created' | 'existing' | 'reset';
  emailed: boolean;
  /** Why the email was not sent, when it was asked for. */
  emailError: string | null;
  /** The temporary password, only when one was made and could not be emailed. */
  password: string | null;
};

/** No look-alike characters (0/O, 1/l/I): people may type it from the email. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/** A 16-character temporary password in four groups (about 92 bits), e.g. `aB3d-Xy7k-Qm2p-Rt9w`. */
export function temporaryPassword(random: (n: number) => Buffer = randomBytes): string {
  const chars: string[] = [];
  while (chars.length < 16) {
    for (const b of random(32)) {
      // Rejection sampling keeps every character equally likely.
      if (b < 256 - (256 % ALPHABET.length) && chars.length < 16) chars.push(ALPHABET[b % ALPHABET.length] ?? 'x');
    }
  }
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-');
}

/** The portals a person opens (all of them, or the `only` ones), the client portal first. */
export function portalsFor(slug: string, only?: string[]): Array<{ name: string; url: string }> {
  const apps = catalog().apps.filter((a) => !only || only.includes(a.id)).sort((a, b) => (a.id === 'client' ? -1 : b.id === 'client' ? 1 : 0));
  return apps.map((a) => ({ name: a.name, url: `${appUrl(a.id)}/o/${slug}` }));
}

export const signInUrl = (): string => `${PUBLIC_MODE.origin ?? `http://localhost:${process.env.PORTAL_PORT ?? 4800}`}/signin`;

export async function grantAccess(slug: string, body: unknown, actor: string, send: Sender | null = sender()): Promise<AccessResult> {
  const input = parseInput(accessSchema, body);
  const org = await getOrg(slug);
  await upsertMember(slug, { email: input.email, role: input.role, portals: input.portals }, actor);

  const now = new Date();
  const existing = await users().findOne({ email: input.email });
  let password: string | null = null;
  let account: AccessResult['account'];
  if (!existing) {
    password = temporaryPassword();
    const doc: UserDoc = { _id: new ObjectId(), name: input.name, email: input.email, passwordHash: await hashPassword(password), createdAt: now, updatedAt: now, dob: null, photoUpdatedAt: null };
    await users().insertOne(doc);
    account = 'created';
  } else if (input.resetPassword) {
    password = temporaryPassword();
    await users().updateOne({ _id: existing._id }, { $set: { passwordHash: await hashPassword(password), updatedAt: now } });
    // Whoever had the old password is signed out everywhere.
    await endSessions(existing);
    account = 'reset';
  } else {
    account = 'existing';
  }

  let emailed = false;
  let emailError: string | null = null;
  if (input.sendEmail) {
    if (!send) {
      emailError = 'Email is not set up on this server (PORTAL_SMTP_URL).';
    } else {
      try {
        const mail = await renderCredentialsEmail({
          name: existing?.name || input.name, email: input.email, orgName: org.name, role: input.role, password,
          signInUrl: signInUrl(), portals: portalsFor(slug, input.role === 'member' ? input.portals : undefined),
        });
        await send({ to: input.email, ...mail });
        emailed = true;
      } catch (error) {
        console.error(`Could not email the access details to ${input.email}:`, error instanceof Error ? error.message : error);
        emailError = 'The email could not be sent. Share the details below another way.';
      }
    }
  }
  return { email: input.email, role: input.role, account, emailed, emailError, password: emailed ? null : password };
}
