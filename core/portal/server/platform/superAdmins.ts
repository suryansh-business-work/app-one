/**
 * Super-admin management (the Super-admins page). A super-admin is either set in PORTAL_ALLOWED_EMAILS (fixed, shown
 * but not removable here) or added by another super-admin (saved in `platformSuperAdmins`). There is one role and one
 * set of data: every super-admin sees and manages the same organizations, apps, integrations and requests, so
 * nothing here (or anywhere else) is split per person.
 *
 * Adding someone creates their account with a temporary password when they have none and emails the login details;
 * when mail is not set up or fails, the password is answered once so it can be passed on another way.
 */
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { endSessions } from '../account/sessions.ts';
import { loginEvents, users, type UserDoc } from '../auth.ts';
import { dbStatus, getDb, onDbConnected } from '../db.ts';
import { sender, type Sender } from '../mailer.ts';
import { hashPassword } from '../password.ts';
import { PUBLIC_MODE, type PublicMode } from '../publicMode.ts';
import { HttpError, parseInput } from '../validate.ts';
import { temporaryPassword, signInUrl } from './access.ts';
import { setAddedAdmins } from './adminSet.ts';
import { renderCredentialsEmail } from './credentialsEmail.ts';

export type SuperAdminDoc = { _id: string; name: string; addedBy: string; createdAt: Date };
export type SuperAdminSource = 'environment' | 'added';
export type SuperAdminView = {
  email: string;
  name: string;
  source: SuperAdminSource;
  addedBy: string | null;
  addedAt: number | null;
  /** Whether they have an account here yet (environment super-admins sign up themselves). */
  hasAccount: boolean;
  lastSignInAt: number | null;
};
export type SuperAdminList = {
  /** False on a local portal: everyone on this machine is a super-admin and the list is not used. */
  enforced: boolean;
  mailConfigured: boolean;
  admins: SuperAdminView[];
};
export type SuperAdminAccess = {
  admin: SuperAdminView;
  account: 'created' | 'existing' | 'reset';
  emailed: boolean;
  emailError: string | null;
  /** The temporary password, only when one was made and could not be emailed. */
  password: string | null;
};

export const superAdmins = () => getDb().collection<SuperAdminDoc>('platformSuperAdmins');

const emailSchema = z.string().trim().toLowerCase().max(254, 'Use 254 characters or fewer').pipe(z.email('Enter a valid email address'));
export const addSchema = z.object({
  name: z.string().trim().min(1, 'Enter their name').max(80, 'Use 80 characters or fewer'),
  email: emailSchema,
  sendEmail: z.boolean().default(true),
});
const resendSchema = z.object({ resetPassword: z.boolean().default(false) });

const ACCESS = 'a super-admin of DashApp';
const ORG_NAME = 'the DashApp super-admin';

/** Reloads the in-memory list the access check reads (adminSet.ts). */
export async function refreshSuperAdmins(): Promise<void> {
  const docs = await superAdmins().find({}, { projection: { _id: 1 } }).toArray();
  setAddedAdmins(docs.map((d) => d._id));
}

/** Loads the list when the database connects and keeps it fresh (another portal process may change it). */
export function startSuperAdminSync(intervalMs = 60_000): void {
  const run = () => {
    if (!dbStatus().connected) return;
    refreshSuperAdmins().catch((error: unknown) => console.error('Could not load the super-admins:', error instanceof Error ? error.message : error));
  };
  onDbConnected(run);
  setInterval(run, intervalMs).unref();
}

export const isEnvironmentAdmin = (email: string, mode: PublicMode = PUBLIC_MODE): boolean => mode.allowedEmails.has(email.trim().toLowerCase());

export async function listSuperAdmins(send: Sender | null = sender()): Promise<SuperAdminList> {
  const added = await superAdmins().find().toArray();
  const emails = [...new Set([...PUBLIC_MODE.allowedEmails, ...added.map((a) => a._id)])];
  const accounts = await users().find({ email: { $in: emails } }, { projection: { email: 1, name: 1 } }).toArray();
  const byEmail = new Map(accounts.map((u) => [u.email, u]));
  const last = await loginEvents().aggregate<{ _id: ObjectId; at: Date }>([
    { $match: { userId: { $in: accounts.map((u) => u._id) }, outcome: { $in: ['success', 'signup'] } } },
    { $group: { _id: '$userId', at: { $max: '$at' } } },
  ]).toArray();
  const lastBy = new Map(last.map((l) => [l._id.toHexString(), l.at.getTime()]));

  const admins = emails.map((email): SuperAdminView => {
    const doc = added.find((a) => a._id === email);
    const user = byEmail.get(email);
    return {
      email,
      name: user?.name || doc?.name || '',
      source: isEnvironmentAdmin(email) ? 'environment' : 'added',
      addedBy: doc?.addedBy ?? null,
      addedAt: doc?.createdAt.getTime() ?? null,
      hasAccount: Boolean(user),
      lastSignInAt: user ? lastBy.get(user._id.toHexString()) ?? null : null,
    };
  }).sort((a, b) => (a.source === b.source ? a.email.localeCompare(b.email) : a.source === 'environment' ? -1 : 1));
  setAddedAdmins(added.map((a) => a._id));
  return { enforced: PUBLIC_MODE.origin !== null, mailConfigured: send !== null, admins };
}

async function viewOf(email: string): Promise<SuperAdminView> {
  const found = (await listSuperAdmins()).admins.find((a) => a.email === email);
  if (!found) throw new HttpError(404, 'No such super-admin');
  return found;
}

/** Makes sure they have an account (a new one gets a temporary password) and emails the login details. */
async function giveAccess(name: string, email: string, sendEmail: boolean, resetPassword: boolean, send: Sender | null) {
  const now = new Date();
  const existing = await users().findOne({ email });
  let password: string | null = null;
  let account: SuperAdminAccess['account'];
  if (!existing) {
    password = temporaryPassword();
    const doc: UserDoc = { _id: new ObjectId(), name, email, passwordHash: await hashPassword(password), createdAt: now, updatedAt: now, dob: null, photoUpdatedAt: null };
    await users().insertOne(doc);
    account = 'created';
  } else if (resetPassword) {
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
  if (sendEmail) {
    if (!send) {
      emailError = 'Email is not set up on this server (PORTAL_SMTP_URL).';
    } else {
      try {
        const mail = await renderCredentialsEmail({
          name: existing?.name || name, email, orgName: ORG_NAME, role: 'admin', access: ACCESS, password, signInUrl: signInUrl(), portals: [],
        });
        await send({ to: email, ...mail });
        emailed = true;
      } catch (error) {
        console.error(`Could not email the super-admin login details to ${email}:`, error instanceof Error ? error.message : error);
        emailError = 'The email could not be sent. Share the details below another way.';
      }
    }
  }
  return { account, emailed, emailError, password: emailed ? null : password };
}

export async function addSuperAdmin(body: unknown, actor: string, send: Sender | null = sender()): Promise<SuperAdminAccess> {
  const input = parseInput(addSchema, body);
  if (isEnvironmentAdmin(input.email)) throw new HttpError(409, 'email: This person is already a super-admin (set in the server configuration)');
  if (await superAdmins().findOne({ _id: input.email })) throw new HttpError(409, 'email: This person is already a super-admin');
  await superAdmins().insertOne({ _id: input.email, name: input.name, addedBy: actor.trim().toLowerCase(), createdAt: new Date() });
  await refreshSuperAdmins();
  const access = await giveAccess(input.name, input.email, input.sendEmail, false, send);
  return { admin: await viewOf(input.email), ...access };
}

/** Sends the login details again; with `resetPassword` they get a new temporary password first. */
export async function resendSuperAdmin(email: string, body: unknown, send: Sender | null = sender()): Promise<SuperAdminAccess> {
  const address = parseInput(emailSchema, email);
  const input = parseInput(resendSchema, body ?? {});
  const admin = await viewOf(address);
  const access = await giveAccess(admin.name || address, address, true, input.resetPassword, send);
  return { admin: await viewOf(address), ...access };
}

/** Takes super-admin away (their account stays: they may still belong to organizations). */
export async function removeSuperAdmin(email: string, actor: string): Promise<{ removed: string }> {
  const address = email.trim().toLowerCase();
  if (address === actor.trim().toLowerCase()) throw new HttpError(400, 'You cannot remove yourself. Ask another super-admin.');
  if (isEnvironmentAdmin(address)) throw new HttpError(400, 'This super-admin is set in the server configuration (PORTAL_ALLOWED_EMAILS) and cannot be removed here');
  const result = await superAdmins().deleteOne({ _id: address });
  if (result.deletedCount === 0) throw new HttpError(404, 'No such super-admin');
  await refreshSuperAdmins();
  return { removed: address };
}
