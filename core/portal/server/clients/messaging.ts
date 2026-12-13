import type { TestOutcome } from './connectors.ts';
import { fetchService } from './http.ts';
import { checkSmtp } from './smtp.ts';
import { base, basic, errorOf, fail, field, getJson, ok, warn, type Config, type Json } from './probe.ts';

/**
 * Connection tests for chat, email, SMS, WhatsApp and call providers. Each reads the account (no message sent); email
 * providers send one test email only when a recipient is entered.
 */

const SUBJECT = 'dashapp portal connection test';
const BODY = 'This email confirms the email settings in the dashapp portal work.';
const sender = (config: Config) => (config.fromName ? `${config.fromName} <${config.fromAddress ?? ''}>` : config.fromAddress ?? '');

export async function testDiscord(config: Config): Promise<TestOutcome> {
  const headers = { authorization: `Bot ${config.botToken ?? ''}` };
  const me = await getJson('Discord', 'https://discord.com/api/v10/users/@me', { headers });
  if (me.status === 401) fail('Discord', 'the bot token was rejected');
  if (me.status >= 400) fail('Discord', errorOf(me.body, me.status));
  const bot = field(me.body, 'username') || 'the bot';
  if (!config.defaultChannelId) return ok(`Bot ${bot} signed in.`);
  const channel = await getJson('Discord', `https://discord.com/api/v10/channels/${encodeURIComponent(config.defaultChannelId)}`, { headers });
  if (channel.status === 403 || channel.status === 404) return warn(`Bot ${bot} signed in, but it cannot see channel ${config.defaultChannelId}. Invite it to the server.`);
  if (channel.status >= 400) fail('Discord', errorOf(channel.body, channel.status));
  return ok(`Bot ${bot} signed in and can see #${field(channel.body, 'name') || config.defaultChannelId}.`);
}

export async function testTelegram(config: Config): Promise<TestOutcome> {
  const root = `https://api.telegram.org/bot${config.botToken ?? ''}`;
  const me = await getJson('Telegram', `${root}/getMe`);
  if (me.status === 401 || me.status === 404) fail('Telegram', 'the bot token was rejected');
  if (me.body.ok !== true) fail('Telegram', field(me.body, 'description') || `HTTP ${String(me.status)}`);
  const bot = `@${field(me.body, 'result', 'username')}`;
  if (!config.defaultChatId) return ok(`Bot ${bot} signed in.`);
  const chat = await getJson('Telegram', `${root}/getChat?chat_id=${encodeURIComponent(config.defaultChatId)}`);
  if (chat.body.ok !== true) return warn(`Bot ${bot} signed in, but it cannot see chat ${config.defaultChatId}: ${field(chat.body, 'description') || 'add the bot to it'}.`);
  return ok(`Bot ${bot} signed in and can post to ${field(chat.body, 'result', 'title') || config.defaultChatId}.`);
}

export async function testSmtp(config: Config): Promise<TestOutcome> {
  const greeting = await checkSmtp(config.host ?? '', Number(config.port || 587), config.username ?? '', config.password ?? '');
  return ok(`SMTP login succeeded (${greeting}). No email was sent.`);
}

export async function testGmail(config: Config): Promise<TestOutcome> {
  const greeting = await checkSmtp('smtp.gmail.com', 587, config.address ?? '', (config.appPassword ?? '').replace(/\s+/g, ''));
  return ok(`Gmail SMTP login succeeded for ${config.address ?? ''} (${greeting}). No email was sent.`);
}

export async function testSendgrid(config: Config, inputs: Config): Promise<TestOutcome> {
  const host = config.region === 'eu' ? 'https://api.eu.sendgrid.com' : 'https://api.sendgrid.com';
  const headers = { authorization: `Bearer ${config.apiKey ?? ''}`, 'content-type': 'application/json' };
  const { status, body } = await getJson('SendGrid', `${host}/v3/scopes`, { headers });
  if (status === 401 || status === 403) fail('SendGrid', `the API key was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('SendGrid', errorOf(body, status));
  const scopes = Array.isArray(body.scopes) ? body.scopes : [];
  if (!scopes.includes('mail.send')) fail('SendGrid', 'the API key is missing the Mail Send permission');
  if (!inputs.to) return ok('API key accepted with the Mail Send permission. No email was sent.');
  const send = await fetchService('SendGrid', `${host}/v3/mail/send`, {
    method: 'POST', headers,
    body: JSON.stringify({ personalizations: [{ to: [{ email: inputs.to }] }], from: { email: config.fromAddress, name: config.fromName || undefined }, subject: SUBJECT, content: [{ type: 'text/plain', value: BODY }] }),
  });
  if (send.status >= 400) fail('SendGrid', `the test email was refused: ${errorOf((await send.json().catch(() => ({}))) as Json, send.status)}`);
  return ok(`API key accepted; sent a test email to ${inputs.to}.`);
}

export async function testResend(config: Config, inputs: Config): Promise<TestOutcome> {
  const headers = { authorization: `Bearer ${config.apiKey ?? ''}`, 'content-type': 'application/json' };
  const { status, body } = await getJson('Resend', 'https://api.resend.com/domains?limit=1', { headers });
  // A sending-only key may not list domains; Resend says so with restricted_api_key, which still proves the key.
  const restricted = status === 401 && field(body, 'name') === 'restricted_api_key';
  if (!restricted && (status === 401 || status === 403)) fail('Resend', `the API key was rejected (${errorOf(body, status)})`);
  if (!restricted && status >= 400) fail('Resend', errorOf(body, status));
  const accepted = restricted ? 'Sending-only API key accepted' : 'API key accepted';
  if (!inputs.to) return ok(`${accepted}. No email was sent.`);
  const send = await getJson('Resend', 'https://api.resend.com/emails', { method: 'POST', headers, body: JSON.stringify({ from: sender(config), to: [inputs.to], subject: SUBJECT, text: BODY }) });
  if (send.status >= 400) fail('Resend', `the test email was refused: ${errorOf(send.body, send.status)}`);
  return ok(`${accepted}; sent a test email to ${inputs.to}.`);
}

export async function testMailgun(config: Config, inputs: Config): Promise<TestOutcome> {
  const host = config.region === 'eu' ? 'https://api.eu.mailgun.net' : 'https://api.mailgun.net';
  const headers = { authorization: basic('api', config.apiKey ?? '') };
  const domain = encodeURIComponent(config.domain ?? '');
  const { status, body } = await getJson('Mailgun', `${host}/v4/domains/${domain}`, { headers });
  if (status === 401 || status === 403) fail('Mailgun', 'the API key was rejected (check the region too)');
  if (status === 404) fail('Mailgun', `no sending domain ${config.domain ?? ''} in this region`);
  if (status >= 400) fail('Mailgun', errorOf(body, status));
  const state = field(body, 'domain', 'state');
  const found = `API key accepted; ${config.domain ?? ''} is ${state || 'set up'}`;
  if (!inputs.to) return state === 'unverified' ? warn(`${found}. Verify its DNS records before sending.`) : ok(`${found}. No email was sent.`);
  const form = new FormData();
  form.append('from', sender(config));
  form.append('to', inputs.to);
  form.append('subject', SUBJECT);
  form.append('text', BODY);
  const send = await getJson('Mailgun', `${host}/v3/${domain}/messages`, { method: 'POST', headers, body: form });
  if (send.status >= 400) fail('Mailgun', `the test email was refused: ${errorOf(send.body, send.status)}`);
  return ok(`${found}; sent a test email to ${inputs.to}.`);
}

export async function testBrevo(config: Config, inputs: Config): Promise<TestOutcome> {
  const headers = { 'api-key': config.apiKey ?? '', accept: 'application/json', 'content-type': 'application/json' };
  const { status, body } = await getJson('Brevo', 'https://api.brevo.com/v3/account', { headers });
  if (status === 401 || status === 403) fail('Brevo', `the API key was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('Brevo', errorOf(body, status));
  const account = field(body, 'companyName') || field(body, 'email') || 'the account';
  if (!inputs.to) return ok(`API key of ${account} accepted. No email was sent.`);
  const send = await getJson('Brevo', 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers, body: JSON.stringify({ sender: { email: config.fromAddress, name: config.fromName || undefined }, to: [{ email: inputs.to }], subject: SUBJECT, textContent: BODY }),
  });
  if (send.status >= 400) fail('Brevo', `the test email was refused: ${errorOf(send.body, send.status)}`);
  return ok(`API key of ${account} accepted; sent a test email to ${inputs.to}.`);
}

export async function testPostmark(config: Config, inputs: Config): Promise<TestOutcome> {
  const headers = { 'x-postmark-server-token': config.serverToken ?? '', accept: 'application/json', 'content-type': 'application/json' };
  const { status, body } = await getJson('Postmark', 'https://api.postmarkapp.com/server', { headers });
  if (status === 401) fail('Postmark', 'the server token was rejected');
  if (status >= 400) fail('Postmark', field(body, 'Message') || errorOf(body, status));
  const server = field(body, 'Name') || 'the server';
  if (!inputs.to) return ok(`Server token of ${server} accepted. No email was sent.`);
  const send = await getJson('Postmark', 'https://api.postmarkapp.com/email', {
    method: 'POST', headers, body: JSON.stringify({ From: sender(config), To: inputs.to, Subject: SUBJECT, TextBody: BODY, MessageStream: config.messageStream || 'outbound' }),
  });
  if (send.status >= 400 || field(send.body, 'ErrorCode') !== '0') fail('Postmark', `the test email was refused: ${field(send.body, 'Message') || `HTTP ${String(send.status)}`}`);
  return ok(`Server token of ${server} accepted; sent a test email to ${inputs.to}.`);
}

export async function testTwilio(config: Config): Promise<TestOutcome> {
  const sid = config.accountSid ?? '';
  const { status, body } = await getJson('Twilio', `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, { headers: { authorization: basic(sid, config.authToken ?? '') } });
  if (status === 401 || status === 404) fail('Twilio', 'the account SID or auth token was rejected');
  if (status >= 400) fail('Twilio', errorOf(body, status));
  const state = field(body, 'status');
  const name = field(body, 'friendly_name') || sid;
  return state && state !== 'active' ? warn(`Credentials accepted, but account ${name} is ${state}.`) : ok(`Credentials accepted for account ${name}.`);
}

export async function testFast2sms(config: Config): Promise<TestOutcome> {
  const { status, body } = await getJson('Fast2SMS', 'https://www.fast2sms.com/dev/wallet', { method: 'POST', headers: { authorization: config.apiKey ?? '' } });
  if (body.return !== true) fail('Fast2SMS', `the API key was rejected (${errorOf(body, status)})`);
  return ok(`API key accepted; wallet balance ₹${field(body, 'wallet') || '0'}.`);
}

export async function testMetaWhatsapp(config: Config): Promise<TestOutcome> {
  const url = `https://graph.facebook.com/${config.apiVersion || 'v27.0'}/${encodeURIComponent(config.phoneNumberId ?? '')}?fields=display_phone_number,verified_name,quality_rating`;
  const { status, body } = await getJson('WhatsApp Cloud API', url, { headers: { authorization: `Bearer ${config.accessToken ?? ''}` } });
  if (status === 401 || field(body, 'error', 'code') === '190') fail('WhatsApp Cloud API', 'the access token was rejected or has expired');
  if (status >= 400) fail('WhatsApp Cloud API', errorOf(body, status));
  const quality = field(body, 'quality_rating');
  const number = `${field(body, 'verified_name') || 'Number'} (${field(body, 'display_phone_number') || config.phoneNumberId || ''})`;
  return quality === 'RED' ? warn(`${number} is reachable, but its quality rating is low.`) : ok(`${number} is reachable${quality ? `; quality ${quality.toLowerCase()}` : ''}.`);
}

export async function testWapi(config: Config): Promise<TestOutcome> {
  if (!/^https:\/\//.test(config.apiUrl ?? '')) fail('Wapi', 'the API address must start with https://');
  return warn('Saved. Wapi has no documented read-only API call, so the key is not verified. Send a message from the app to check it.');
}

export async function testWati(config: Config): Promise<TestOutcome> {
  const token = config.apiToken ?? '';
  const authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  const { status, body } = await getJson('WATI', `${base(config.apiUrl ?? '')}/api/ext/v3/messageTemplates?page_number=1&page_size=1`, { headers: { authorization } });
  if (status === 401 || status === 403) fail('WATI', 'the access token was rejected');
  if (status === 404) fail('WATI', 'the API endpoint was not found; copy it again from WATI → API Docs');
  if (status >= 400) fail('WATI', errorOf(body, status));
  return ok('Access token accepted; message templates can be read.');
}

export async function testVobiz(config: Config): Promise<TestOutcome> {
  const { status, body } = await getJson('Vobiz', 'https://api.vobiz.ai/api/v1/auth/me', { headers: { 'x-auth-id': config.authId ?? '', 'x-auth-token': config.authToken ?? '' } });
  if (status === 401 || status === 403) fail('Vobiz', 'the auth ID or token was rejected');
  if (status >= 400) fail('Vobiz', errorOf(body, status));
  const name = field(body, 'name') || config.authId || 'the account';
  return body.is_active === false ? warn(`Credentials accepted, but account ${name} is not active.`) : ok(`Credentials accepted for ${name}.`);
}

export async function testExotel(config: Config): Promise<TestOutcome> {
  const url = `https://${config.apiHost || 'api.exotel.com'}/v1/Accounts/${encodeURIComponent(config.accountSid ?? '')}/Balance.json`;
  const { status, body } = await getJson('Exotel', url, { headers: { authorization: basic(config.apiKey ?? '', config.apiToken ?? '') } });
  if (status === 401 || status === 403) fail('Exotel', 'the API key or token was rejected (check the cluster too)');
  if (status >= 400) fail('Exotel', errorOf(body, status));
  return ok(`Credentials accepted for account ${config.accountSid ?? ''}.`);
}
