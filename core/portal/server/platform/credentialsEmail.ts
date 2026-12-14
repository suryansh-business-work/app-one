/**
 * The "your DashApp access" email, written in MJML and rendered to HTML with a plain-text copy. Colours follow the
 * dashapp.cloud website (core/dashapp/website/src/styles/base/_tokens.scss). Every value is escaped: names and
 * organization names are typed by people.
 */
import mjml2html from 'mjml';

export type CredentialsInput = {
  name: string;
  email: string;
  orgName: string;
  role: 'owner' | 'admin';
  /** A new temporary password, or null when the person already had an account (they keep their password). */
  password: string | null;
  signInUrl: string;
  /** The portals the role opens, for the list in the email (a few are enough). */
  portals: Array<{ name: string; url: string }>;
  /** What they now are, in place of "the <role> of <orgName>" (e.g. "a super-admin of DashApp"). */
  access?: string;
};

export type RenderedMail = { subject: string; html: string; text: string };

const INK = '#121016';
const MUTED = '#4f4a58';
const PAGE = '#f6f5f8';
const CARD = '#ffffff';
const BORDER = '#e1dee6';
const ACCENT = '#d10f49';
const MAX_PORTALS = 8;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

const roleLabel = (role: CredentialsInput['role']) => (role === 'owner' ? 'owner' : 'admin');
const accessText = (input: CredentialsInput) => input.access ?? `the ${roleLabel(input.role)} of ${input.orgName}`;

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
  return `<mjml>
  <mj-head>
    <mj-title>${e(credentialsSubject(input))}</mj-title>
    <mj-preview>Sign in to ${e(input.orgName)} on DashApp</mj-preview>
    <mj-attributes>
      <mj-all font-family="Inter, 'Segoe UI', Arial, sans-serif" />
      <mj-text color="${INK}" font-size="15px" line-height="1.6" />
    </mj-attributes>
  </mj-head>
  <mj-body background-color="${PAGE}" width="560px">
    <mj-section padding="28px 0 12px">
      <mj-column>
        <mj-text font-size="24px" font-weight="700" letter-spacing="-0.5px" padding="0 24px">dashapp<span style="color:${ACCENT}">.</span><span style="font-weight:500;color:${MUTED}">cloud</span></mj-text>
      </mj-column>
    </mj-section>
    <mj-wrapper background-color="${CARD}" border="1px solid ${BORDER}" border-radius="14px" padding="8px 0">
      <mj-section padding="16px 8px 0">
        <mj-column>
          <mj-text font-size="20px" font-weight="700">Welcome, ${e(input.name)}</mj-text>
          <mj-text>You are now ${input.access ? `<strong>${e(input.access)}</strong>` : `the <strong>${roleLabel(input.role)}</strong> of <strong>${e(input.orgName)}</strong>`} on DashApp. Here is how to sign in.</mj-text>
          <mj-table padding="4px 25px 8px" font-size="15px">
            <tr><td style="padding:6px 0;color:${MUTED};width:42%">Email</td><td style="padding:6px 0;color:${INK}">${e(input.email)}</td></tr>
            ${passwordRow}
          </mj-table>
          <mj-button href="${e(input.signInUrl)}" background-color="${INK}" color="#ffffff" border-radius="999px" font-weight="600" inner-padding="12px 28px" align="left">Sign in to DashApp</mj-button>
          ${input.password ? `<mj-text font-size="13px" color="${MUTED}">Change this password after you sign in: <strong>Profile → Password</strong>.</mj-text>` : ''}
        </mj-column>
      </mj-section>
      ${portals ? `<mj-section padding="0 8px 8px"><mj-column><mj-divider border-color="${BORDER}" border-width="1px" /><mj-text font-size="13px" color="${MUTED}">Your portals: ${portals}</mj-text></mj-column></mj-section>` : ''}
    </mj-wrapper>
    <mj-section padding="16px 0 28px">
      <mj-column>
        <mj-text font-size="12px" color="${MUTED}" padding="0 24px">The DashApp mobile app signs in with the same email and password. If you did not expect this email, ignore it or reply to tell us.</mj-text>
      </mj-column>
    </mj-section>
  </mj-body>
</mjml>`;
}

/** Renders the email; MJML errors (a bug in the template) throw. */
export async function renderCredentialsEmail(input: CredentialsInput): Promise<RenderedMail> {
  const out = await mjml2html(credentialsMjml(input), { validationLevel: 'strict' });
  if (out.errors.length) throw new Error(`The access email template is invalid: ${out.errors.map((x) => x.formattedMessage).join('; ')}`);
  return { subject: credentialsSubject(input), html: out.html, text: credentialsText(input) };
}
