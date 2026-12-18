/** The emails around a forgotten password, in the same frame as the access email (credentialsEmail.ts). */
import { escapeHtml, mailFrame, renderMail, type RenderedMail } from './mailFrame.ts';

type ResetInput = { name: string; email: string; url: string; minutes: number };

export async function renderResetEmail({ name, email, url, minutes }: ResetInput): Promise<RenderedMail> {
  const subject = 'Choose a new DashApp password';
  const why = `Someone, hopefully you, asked for a new password for ${email}.`;
  const limits = `The link works once, for ${minutes} minutes.`;
  const otherwise = 'If it was not you, ignore this email. Your password stays the same.';
  return renderMail(
    subject,
    mailFrame({
      title: subject, preview: limits, heading: `Hi ${escapeHtml(name)},`,
      body: `<mj-text>${escapeHtml(why)}</mj-text>`, button: { label: 'Choose a new password', url },
      note: limits, footer: otherwise,
    }),
    [`Hi ${name},`, '', why, '', `Choose a new password: ${url}`, limits, '', otherwise, '— DashApp'],
  );
}

export async function renderPasswordChangedEmail({ name, email, url }: Omit<ResetInput, 'minutes'>): Promise<RenderedMail> {
  const subject = 'Your DashApp password was changed';
  const what = `The password of ${email} was changed, and the account was signed out everywhere.`;
  const otherwise = 'If it was not you, choose a new password now and tell your administrator.';
  return renderMail(
    subject,
    mailFrame({ title: subject, preview: what, heading: `Hi ${escapeHtml(name)},`, body: `<mj-text>${escapeHtml(what)}</mj-text><mj-text>${otherwise}</mj-text>`, button: { label: 'Choose a new password', url }, footer: 'You get this email because your password changed.' }),
    [`Hi ${name},`, '', what, '', otherwise, url, '— DashApp'],
  );
}
