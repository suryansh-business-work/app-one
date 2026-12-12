import { HttpError } from '../validate.ts';
import { fetchService, text } from './http.ts';
import { checkSmtp } from './smtp.ts';

export type TestOutcome = { level: 'success' | 'warning' | 'error'; message: string };
type Config = Record<string, string>;
type Json = Record<string, unknown>;

const ok = (message: string): TestOutcome => ({ level: 'success', message });
const warn = (message: string): TestOutcome => ({ level: 'warning', message });

async function json(service: string, url: string, init?: RequestInit): Promise<{ status: number; body: Json }> {
  const response = await fetchService(service, url, init);
  const body = (await response.json().catch(() => ({}))) as Json;
  return { status: response.status, body };
}

const graphError = (body: Json) => text((body.error as Json | undefined)?.message) || 'request failed';

export async function testPostal(config: Config, inputs: Config): Promise<TestOutcome> {
  const parts: string[] = [];
  if (inputs.to) {
    const { status, body } = await json('Postal', `${config.apiUrl}/api/v1/send/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-server-api-key': config.apiKey ?? '' },
      body: JSON.stringify({ to: [inputs.to], from: `${config.fromName} <${config.fromAddress}>`, subject: 'Standards Portal connection test', plain_body: 'This email confirms the Postal settings work.' }),
    });
    if (status >= 400 || body.status !== 'success') throw new HttpError(502, `Postal API: ${text((body.data as Json | undefined)?.message) || 'HTTP ' + String(status)}`);
    parts.push(`API sent a test email to ${inputs.to}`);
  } else {
    const response = await fetchService('Postal', `${config.apiUrl}/api/v1/send/message`, { method: 'POST', headers: { 'x-server-api-key': config.apiKey ?? '', 'content-type': 'application/json' }, body: '{}' });
    const body = (await response.json().catch(() => ({}))) as Json;
    const code = text((body.data as Json | undefined)?.code);
    if (code === 'InvalidServerAPIKey' || code === 'AccessDenied') throw new HttpError(502, 'Postal API: the API key was rejected');
    parts.push('API key accepted (no email sent)');
  }
  if (config.smtpHost && config.smtpUsername && config.smtpPassword) {
    const greeting = await checkSmtp(config.smtpHost, Number(config.smtpPort || 587), config.smtpUsername, config.smtpPassword);
    parts.push(`SMTP login succeeded (${greeting})`);
  }
  return ok(`${parts.join('. ')}.`);
}

/**
 * MSG91's balance endpoint returns 0 both for an invalid key and for an empty balance, so only a positive balance
 * or a live OTP to a test number proves the key works.
 */
export async function testMsg91(config: Config, inputs: Config): Promise<TestOutcome> {
  if (inputs.mobile) {
    if (!config.otpTemplateId) throw new HttpError(400, 'Add the OTP template ID to send a test OTP');
    const mobile = inputs.mobile.replace(/^\+/, '');
    const { status, body } = await json('MSG91', `https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(config.otpTemplateId)}&mobile=${encodeURIComponent(mobile)}`, {
      method: 'POST', headers: { authkey: config.authKey ?? '', 'content-type': 'application/json' }, body: '{}',
    });
    if (status >= 400 || text(body.type) !== 'success') throw new HttpError(502, `MSG91: ${text(body.message) || 'HTTP ' + String(status)}`);
    return ok(`MSG91 sent a test OTP to +${mobile}.`);
  }
  const response = await fetchService('MSG91', `https://control.msg91.com/api/balance.php?authkey=${encodeURIComponent(config.authKey ?? '')}&type=4`);
  const body = (await response.text()).trim();
  if (!/^\d+(\.\d+)?$/.test(body)) throw new HttpError(502, `MSG91 rejected the auth key: ${body.slice(0, 160) || 'HTTP ' + String(response.status)}`);
  if (Number(body) > 0) return ok(`Auth key accepted. Transactional SMS balance: ${body}.`);
  return warn('Not verified: MSG91 reports a balance of 0 for both invalid keys and empty accounts. Enter a test number to send a live OTP.');
}

export async function testAisensy(config: Config, inputs: Config): Promise<TestOutcome> {
  if (!inputs.destination) return warn('Saved. AiSensy has no read-only API, so the key is not verified. Enter a test number to send a live message.');
  const { status, body } = await json('AiSensy', 'https://backend.aisensy.com/campaign/t1/api/v2', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ apiKey: config.apiKey, campaignName: config.campaignName, destination: inputs.destination.replace(/^\+/, ''), userName: 'Standards Portal test', templateParams: [] }),
  });
  if (status >= 400) throw new HttpError(502, `AiSensy: ${text(body.message) || text(body.errorMessage) || 'HTTP ' + String(status)}`);
  return ok(`AiSensy accepted a message to ${inputs.destination} using campaign ${config.campaignName}.`);
}

export async function testGoogleMaps(config: Config): Promise<TestOutcome> {
  const key = config.serverKey || config.clientKey || '';
  const { body } = await json('Google Maps', `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent('India Gate, New Delhi')}&key=${encodeURIComponent(key)}`);
  if (body.status === 'OK') return ok(`Geocoding works with the ${config.serverKey ? 'server' : 'client'} key.`);
  const message = text(body.error_message) || text(body.status);
  if (!config.serverKey && /referer|referrer|restriction/i.test(message)) return warn(`The client key is restricted to apps and websites, which is correct, so the server cannot test it. Add a server key to test. (${message})`);
  throw new HttpError(502, `Google Maps: ${message}`);
}

export async function testGa4(config: Config): Promise<TestOutcome> {
  if (!config.apiSecret) return warn('Measurement ID saved. Add a Measurement Protocol API secret to validate server-side events.');
  const url = `https://www.google-analytics.com/debug/mp/collect?measurement_id=${encodeURIComponent(config.measurementId ?? '')}&api_secret=${encodeURIComponent(config.apiSecret)}`;
  const { body } = await json('Google Analytics', url, { method: 'POST', body: JSON.stringify({ client_id: 'standards-portal.test', events: [{ name: 'portal_connection_test' }] }) });
  const issues = (body.validationMessages as Array<{ description?: string }> | undefined) ?? [];
  if (issues.length) throw new HttpError(502, `GA4 validation: ${issues.map((m) => m.description).join('; ')}`);
  return warn('GA4 accepted the test event format. The validation server does not check the API secret, so confirm events in GA4 → Realtime.');
}

export async function testFacebook(config: Config): Promise<TestOutcome> {
  const app = await json('Facebook', `https://graph.facebook.com/${config.appId}?fields=name&access_token=${encodeURIComponent(`${config.appId}|${config.appSecret}`)}`);
  if (app.status >= 400) throw new HttpError(502, `Facebook app: ${graphError(app.body)}`);
  if (!config.pageId || !config.pageAccessToken) return ok(`Meta app "${text(app.body.name)}" verified. Add a Page ID and token to test publishing access.`);
  const page = await json('Facebook', `https://graph.facebook.com/${config.pageId}?fields=name&access_token=${encodeURIComponent(config.pageAccessToken)}`);
  if (page.status >= 400) throw new HttpError(502, `Facebook Page: ${graphError(page.body)}`);
  return ok(`Meta app "${text(app.body.name)}" and Page "${text(page.body.name)}" verified.`);
}

export async function testInstagram(config: Config): Promise<TestOutcome> {
  const token = encodeURIComponent(config.accessToken ?? '');
  const url = config.userId ? `https://graph.facebook.com/${config.userId}?fields=username&access_token=${token}` : `https://graph.instagram.com/me?fields=user_id,username&access_token=${token}`;
  const { status, body } = await json('Instagram', url);
  if (status >= 400) throw new HttpError(502, `Instagram: ${graphError(body)}`);
  return ok(`Connected to Instagram account @${text(body.username)}.`);
}

export async function testThreads(config: Config): Promise<TestOutcome> {
  const { status, body } = await json('Threads', `https://graph.threads.net/v1.0/${config.userId || 'me'}?fields=id,username&access_token=${encodeURIComponent(config.accessToken ?? '')}`);
  if (status >= 400) throw new HttpError(502, `Threads: ${graphError(body)}`);
  return ok(`Connected to Threads profile @${text(body.username)}.`);
}

export async function testLinkedin(config: Config): Promise<TestOutcome> {
  if (!config.accessToken) return warn('Client ID and secret saved. LinkedIn cannot verify them without a sign-in; add an access token to test.');
  const { status, body } = await json('LinkedIn', 'https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${config.accessToken}` } });
  if (status === 403) throw new HttpError(502, 'LinkedIn: the token lacks the openid and profile scopes');
  if (status >= 400) throw new HttpError(502, `LinkedIn: ${text(body.message) || 'HTTP ' + String(status)}`);
  return ok(`Token valid for ${text(body.name) || 'the LinkedIn member'}.`);
}

export async function cloudflareZone(token: string, zoneId: string): Promise<string> {
  const { status, body } = await json('Cloudflare', `https://api.cloudflare.com/client/v4/zones/${zoneId}`, { headers: { authorization: `Bearer ${token}` } });
  if (status >= 400 || body.success !== true) throw new HttpError(502, `Cloudflare zone: ${text((body.errors as Json[] | undefined)?.[0]?.message) || 'HTTP ' + String(status)}`);
  return text((body.result as Json).name);
}

export async function testCloudflare(config: Config): Promise<TestOutcome> {
  const { body } = await json('Cloudflare', 'https://api.cloudflare.com/client/v4/user/tokens/verify', { headers: { authorization: `Bearer ${config.apiToken}` } });
  if (body.success !== true || text((body.result as Json | undefined)?.status) !== 'active') throw new HttpError(502, 'Cloudflare rejected the API token');
  return ok(`Token active. Zone: ${await cloudflareZone(config.apiToken ?? '', config.zoneId ?? '')}.`);
}
