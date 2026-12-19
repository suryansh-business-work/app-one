/**
 * The "your DashApp access" email, with a plain-text copy. Every value is escaped: names and organization names are
 * typed by people.
 */
import { ACCENT, BORDER, escapeHtml, INK, mailFrame, MUTED, renderMail, type RenderedMail } from './mailFrame.ts';
import type { Role } from './tenants.ts';

export { escapeHtml };

export type CredentialsInput = {
  name: string;
  email: string;
  orgName: string;
  role: Role;
  /** A new temporary password, or null when the person already had an account (they keep their password). */
  password: string | null;
  signInUrl: string;
  /** The portals the role opens, for the list in the email (a few are enough). */
  portals: Array<{ name: string; url: string }>;
  /** What they now are, in place of "the <role> of <orgName>" (e.g. "a super-admin of DashApp"). */
  access?: string;
};

const MAX_PORTALS = 8;

/** An organization may have several members, so "a member". */
const ROLE_WORDS: Record<Role, [article: string, name: string]> = { owner: ['the', 'owner'], admin: ['the', 'admin'], member: ['a', 'member'] };
const accessText = (input: CredentialsInput) => input.access ?? `${ROLE_WORDS[input.role].join(' ')} of ${input.orgName}`;

export function credentialsSubject(input: Pick<CredentialsInput, 'orgName'>): string {
  return `Your DashApp access for ${input.orgName.replace(/[\r\n]+/g, ' ')}`;
}

export function credentialsText(input: CredentialsInput): string {
  const lines = [
    `Hi ${input.name},`,
    '',
    `You are now ${accessText(input)} on DashApp.`,
    '',
    `Sign in: ${input.signInUrl}`,
    `Email: ${input.email}`,
    input.password ? `Temporary password: ${input.password}` : 'Password: the one you already use for DashApp.',
    '',
  ];
  if (input.password) lines.push('Change this password after you sign in: Profile → Password.', '');
  if (input.portals.length) {
    lines.push('Your portals:', ...input.portals.slice(0, MAX_PORTALS).map((p) => `- ${p.name}: ${p.url}`), '');
  }
  lines.push('The DashApp mobile app signs in with the same email and password.', '', 'If you did not expect this email, ignore it or reply to tell us.', '— DashApp');
  return lines.join('\n');
}

export function credentialsMjml(input: CredentialsInput): string {
  const e = escapeHtml;
  const portals = input.portals.slice(0, MAX_PORTALS)
    .map((p) => `<a href="${e(p.url)}" style="color:${ACCENT};text-decoration:none">${e(p.name)}</a>`)
    .join(' &nbsp;·&nbsp; ');
  const passwordRow = input.password
    ? `<tr><td style="padding:6px 0;color:${MUTED}">Temporary password</td><td style="padding:6px 0;font-family:Consolas,Menlo,monospace;font-size:16px;color:${INK};letter-spacing:1px"><strong>${e(input.password)}</strong></td></tr>`
    : `<tr><td style="padding:6px 0;color:${MUTED}">Password</td><td style="padding:6px 0;color:${INK}">The one you already use for DashApp</td></tr>`;
  return mailFrame({
    title: credentialsSubject(input), preview: `Sign in to ${input.orgName} on DashApp`, heading: `Welcome, ${e(input.name)}`,
    body: `<mj-text>You are now ${input.access ? `<strong>${e(input.access)}</strong>` : `${ROLE_WORDS[input.role][0]} <strong>${ROLE_WORDS[input.role][1]}</strong> of <strong>${e(input.orgName)}</strong>`} on DashApp. Here is how to sign in.</mj-text>
          <mj-table padding="4px 25px 8px" font-size="15px">
            <tr><td style="padding:6px 0;color:${MUTED};width:42%">Email</td><td style="padding:6px 0;color:${INK}">${e(input.email)}</td></tr>
            ${passwordRow}
          </mj-table>`,
    button: { label: 'Sign in to DashApp', url: input.signInUrl },
    ...(input.password ? { note: 'Change this password after you sign in: <strong>Profile → Password</strong>.' } : {}),
    more: portals ? `<mj-section padding="0 8px 8px"><mj-column><mj-divider border-color="${BORDER}" border-width="1px" /><mj-text font-size="13px" color="${MUTED}">Your portals: ${portals}</mj-text></mj-column></mj-section>` : '',
    footer: 'The DashApp mobile app signs in with the same email and password. If you did not expect this email, ignore it or reply to tell us.',
  });
}

/** Renders the email; MJML errors (a bug in the template) throw. */
export async function renderCredentialsEmail(input: CredentialsInput): Promise<RenderedMail> {
  return renderMail(credentialsSubject(input), credentialsMjml(input), [credentialsText(input)]);
}
