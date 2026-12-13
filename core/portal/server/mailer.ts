/**
 * Outgoing mail from the super-admin (login details for new organization admins). In production it goes to the
 * server's Postfix relay (`PORTAL_SMTP_URL=smtp://postfix:587` on the private `mail` network), which signs with DKIM
 * and delivers; Mailflare sends the same way. Unset, nothing is sent and callers fall back to showing the details.
 */
import nodemailer from 'nodemailer';

export type Mail = { to: string; subject: string; html: string; text: string };
export type Sender = (mail: Mail) => Promise<void>;

export const MAIL_FROM = process.env.PORTAL_MAIL_FROM ?? 'DashApp <no-reply@dashapp.cloud>';

/** Whether a relay is configured. */
export function mailConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.PORTAL_SMTP_URL?.trim());
}

/** A sender for `url` (smtp://host:port). The relay is on a private network with a self-signed STARTTLS certificate. */
export function smtpSender(url: string, from = MAIL_FROM): Sender {
  const transport = nodemailer.createTransport({ url, tls: { rejectUnauthorized: false }, connectionTimeout: 10_000, greetingTimeout: 10_000 } as never);
  return async (mail) => {
    await transport.sendMail({ from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
  };
}

let current: Sender | null = null;

/** The configured sender, or null when mail is not set up. Tests replace it with [setSender]. */
export function sender(): Sender | null {
  if (current) return current;
  const url = process.env.PORTAL_SMTP_URL?.trim();
  return url ? (current = smtpSender(url)) : null;
}

export function setSender(s: Sender | null): void {
  current = s;
}
