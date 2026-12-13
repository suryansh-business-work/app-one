import type { TestOutcome } from './connectors.ts';
import { errorOf, fail, field, getJson, ok, warn, type Config } from './probe.ts';

/** Connection tests for registrars and DNS hosts: list domains, which reads nothing private and changes nothing. */

const count = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

export async function testHostinger(config: Config): Promise<TestOutcome> {
  const { status, body, list } = await getJson('Hostinger', 'https://developers.hostinger.com/api/domains/v1/portfolio', {
    headers: { authorization: `Bearer ${config.apiToken ?? ''}`, accept: 'application/json' },
  });
  if (status === 401) fail('Hostinger', 'the API token was rejected');
  if (status >= 400) fail('Hostinger', errorOf(body, status));
  const names = list.map((domain) => field(domain, 'domain')).filter(Boolean);
  return ok(`API token accepted; ${count(names.length, 'domain')} in the portfolio${names.length ? ` (${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''})` : ''}.`);
}

/** GoDaddy accepts a personal access token (Bearer) or, for older accounts, an API key and secret (sso-key). */
export function godaddyAuth(config: Config): string {
  if (config.token) return `Bearer ${config.token}`;
  if (config.apiKey && config.apiSecret) return `sso-key ${config.apiKey}:${config.apiSecret}`;
  return '';
}

export async function testGodaddy(config: Config): Promise<TestOutcome> {
  const authorization = godaddyAuth(config);
  if (!authorization) fail('GoDaddy', 'add a personal access token, or an API key and secret');
  const host = config.environment || 'api.godaddy.com';
  const { status, body, list } = await getJson('GoDaddy', `https://${host}/v1/domains?limit=5`, { headers: { authorization, accept: 'application/json' } });
  if (status === 401) fail('GoDaddy', `the credentials were rejected (${errorOf(body, status)})`);
  // GoDaddy answers 403 to valid keys of accounts without API access to domains (for example small accounts).
  if (status === 403) return warn(`GoDaddy accepted the credentials but refused the domains API: ${errorOf(body, status)}.`);
  if (status >= 400) fail('GoDaddy', errorOf(body, status));
  return ok(`Credentials accepted; ${count(list.length, 'domain')} in the first page${host.includes('ote') ? ' (test environment)' : ''}.`);
}

export async function testDigitalocean(config: Config): Promise<TestOutcome> {
  const headers = { authorization: `Bearer ${config.apiToken ?? ''}` };
  const account = await getJson('DigitalOcean', 'https://api.digitalocean.com/v2/account', { headers });
  if (account.status === 401) fail('DigitalOcean', 'the token was rejected');
  if (account.status === 403) return warn('The token is valid but may not read the account. Give it the account:read and domain scopes.');
  if (account.status >= 400) fail('DigitalOcean', errorOf(account.body, account.status));
  const domains = await getJson('DigitalOcean', 'https://api.digitalocean.com/v2/domains?per_page=1', { headers });
  if (domains.status === 403) return warn(`Token of ${field(account.body, 'account', 'email')} accepted, but it may not read domains. Add the domain scopes.`);
  if (domains.status >= 400) fail('DigitalOcean', errorOf(domains.body, domains.status));
  const total = Number(field(domains.body, 'meta', 'total') || '0');
  return ok(`Token of ${field(account.body, 'account', 'email') || 'the account'} accepted; ${count(total, 'domain')} on DigitalOcean.`);
}
