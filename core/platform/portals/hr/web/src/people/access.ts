/** Accounts belong to Admin: what HR may ask for, what came back, and the words for it. */
import { notifyError, notifySuccess, type FormOption, type Tone } from '@dashapp/platform-ui';

export type AccessAsk = {
  id: string; action: string; role: string; portals: string[]; note: string; status: string; by: string; at: string; answer: string; answeredBy: string; answeredAt: string;
};
export type Access = { member: { email: string; role: string; portals: string[] } | null; requests: AccessAsk[]; portals: FormOption[]; admin: string };
/** What the hire form offers: every portal, the ones their department usually has, and members without an employee record. */
export type AccessChoices = { portals: FormOption[]; usual: string[]; members: Array<{ email: string; role: string; portals: string[] }> };

/** A hire, an exit or a rehire that asked Admin for something next to it. */
export type AccessAnswer = { access?: { asked: boolean; why?: string } | null };

/** Says whether Admin was asked; the change itself is saved either way. */
export function tellAccess(answer: AccessAnswer | null) {
  if (answer?.access?.asked) notifySuccess('Admin was asked about their account.');
  else if (answer?.access) notifyError(`Saved, but Admin was not asked about their account: ${answer.access.why}`);
}

export const ACCOUNT_ROLE: Record<string, string> = { member: 'Member', admin: 'Admin of the organization', owner: 'Owner' };
export const ACTION: Record<string, string> = {
  invite: 'Create an account', access: 'Change the portals', suspend: 'Block sign-in', restore: 'Allow sign-in again', remove: 'Remove the account',
};
export const ASK_STATUS: Record<string, string> = { asked: 'Waiting for Admin', approved: 'Approved', declined: 'Declined', closed: 'Taken back' };
export const ASK_TONE: Record<string, Tone> = { asked: 'warn', approved: 'good', declined: 'bad', closed: 'neutral' };
/** Asking for these says which portals and which role. */
export const withPortals = (action: string) => action === 'invite' || action === 'access';
