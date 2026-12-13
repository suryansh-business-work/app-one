import type { TestOutcome } from './connectors.ts';
import { errorOf, fail, field, getJson, ok, warn, type Config } from './probe.ts';

/** Connection tests for YouTube and X: read the channel or profile, and check the OAuth refresh token when saved. */

export async function testYoutube(config: Config): Promise<TestOutcome> {
  const key = encodeURIComponent(config.apiKey ?? '');
  const url = config.channelId
    ? `https://www.googleapis.com/youtube/v3/channels?part=snippet&id=${encodeURIComponent(config.channelId)}&key=${key}`
    : `https://www.googleapis.com/youtube/v3/i18nLanguages?part=snippet&hl=en&key=${key}`;
  const { status, body } = await getJson('YouTube', url);
  if (status === 400 || status === 403) fail('YouTube', `the API key was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('YouTube', errorOf(body, status));
  const parts = ['API key accepted'];
  if (config.channelId) {
    const title = field(body, 'items', '0', 'snippet', 'title');
    if (!title) return warn(`API key accepted, but no channel has the ID ${config.channelId}.`);
    parts.push(`channel ${title} found`);
  }
  if (config.clientId && config.clientSecret && config.refreshToken) {
    const token = await getJson('Google OAuth', 'https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, refresh_token: config.refreshToken, grant_type: 'refresh_token' }).toString(),
    });
    if (token.status >= 400) return warn(`${parts.join('; ')}, but the refresh token was refused (${field(token.body, 'error_description') || field(token.body, 'error') || token.status}). Uploads will fail until it is renewed.`);
    parts.push('the refresh token works');
  }
  return ok(`${parts.join('; ')}.`);
}

export async function testX(config: Config): Promise<TestOutcome> {
  const username = (config.username || 'XDevelopers').replace(/^@/, '');
  const { status, body } = await getJson('X', `https://api.x.com/2/users/by/username/${encodeURIComponent(username)}`, { headers: { authorization: `Bearer ${config.bearerToken ?? ''}` } });
  if (status === 401) fail('X', 'the bearer token was rejected');
  // X answers 403 when the app's plan or project does not include the endpoint, and 429 when the monthly cap is used.
  if (status === 403) return warn(`The bearer token was accepted, but the app's access level does not allow profile lookups (${errorOf(body, status)}).`);
  if (status === 429) return warn('The bearer token could not be checked: the app has used its request limit. Try again later.');
  if (status >= 400) fail('X', errorOf(body, status));
  if (!field(body, 'data', 'id')) return warn(`The bearer token was accepted, but @${username} was not found.`);
  return ok(`Bearer token accepted; @${username} is ${field(body, 'data', 'name') || 'found'}.`);
}
