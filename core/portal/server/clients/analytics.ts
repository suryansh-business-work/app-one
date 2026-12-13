import type { TestOutcome } from './connectors.ts';
import { base, basic, errorOf, fail, field, getJson, ok, warn, type Config } from './probe.ts';

/**
 * Connection tests for analytics. Project tokens that ship in clients cannot be checked without sending an event, so
 * each test uses the provider's management credential when one is saved, and otherwise only checks the format.
 */

const MIXPANEL_HOSTS: Record<string, string> = { us: 'mixpanel.com', eu: 'eu.mixpanel.com', in: 'in.mixpanel.com' };

export async function testMixpanel(config: Config): Promise<TestOutcome> {
  if (!config.serviceAccountUsername || !config.serviceAccountSecret) {
    return warn('Project token saved. Add a service account to test the connection; the token alone cannot be checked without sending events.');
  }
  const host = MIXPANEL_HOSTS[config.region || 'us'] ?? 'mixpanel.com';
  const { status, body } = await getJson('Mixpanel', `https://${host}/api/app/me`, { headers: { authorization: basic(config.serviceAccountUsername, config.serviceAccountSecret) } });
  if (status === 401 || status === 403) fail('Mixpanel', `the service account was rejected (${errorOf(body, status)})`);
  if (status >= 400) fail('Mixpanel', errorOf(body, status));
  const projects = body.results && typeof body.results === 'object' ? (body.results as Record<string, unknown>).projects : undefined;
  const known = projects && typeof projects === 'object' ? Object.keys(projects) : [];
  if (config.projectId && known.length && !known.includes(config.projectId)) {
    return warn(`Service account accepted, but it cannot see project ${config.projectId}. Add it to the project.`);
  }
  return ok(`Service account ${field(body, 'results', 'name') || config.serviceAccountUsername} accepted${config.projectId ? ` with access to project ${config.projectId}` : ''}.`);
}

/** The private API host that pairs with an ingestion host (us.i.posthog.com → us.posthog.com). */
export function posthogAppHost(ingestion: string): string {
  return base(ingestion).replace('://us.i.posthog.com', '://us.posthog.com').replace('://eu.i.posthog.com', '://eu.posthog.com');
}

export async function testPosthog(config: Config): Promise<TestOutcome> {
  const host = base(config.host || 'https://us.i.posthog.com');
  const decide = await getJson('PostHog', `${host}/decide/?v=3`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: config.projectApiKey ?? '', distinct_id: 'dashapp-portal-connection-test' }),
  });
  if (decide.status === 401 || decide.status === 403) fail('PostHog', `the project API key was rejected (${errorOf(decide.body, decide.status)})`);
  if (decide.status >= 400) fail('PostHog', errorOf(decide.body, decide.status));
  if (!config.personalApiKey) return ok('Project API key accepted.');
  const app = posthogAppHost(host);
  const headers = { authorization: `Bearer ${config.personalApiKey}` };
  const me = await getJson('PostHog', `${app}/api/users/@me/`, { headers });
  if (me.status === 401 || me.status === 403) fail('PostHog', `the personal API key was rejected (${errorOf(me.body, me.status)})`);
  if (me.status >= 400) fail('PostHog', errorOf(me.body, me.status));
  if (!config.projectId) return ok(`Project API key and the personal API key of ${field(me.body, 'email') || 'the user'} accepted.`);
  const project = await getJson('PostHog', `${app}/api/projects/${encodeURIComponent(config.projectId)}/`, { headers });
  if (project.status >= 400) return warn(`Keys accepted, but project ${config.projectId} could not be read (${errorOf(project.body, project.status)}).`);
  return ok(`Keys accepted; project ${field(project.body, 'name') || config.projectId} can be read.`);
}

export async function testAmplitude(config: Config): Promise<TestOutcome> {
  if (!config.secretKey) return warn('API key saved. Add the secret key to test the connection; the API key alone cannot be checked without sending events.');
  const host = config.region === 'eu' ? 'analytics.eu.amplitude.com' : 'amplitude.com';
  const { status, body } = await getJson('Amplitude', `https://${host}/api/2/events/list`, { headers: { authorization: basic(config.apiKey ?? '', config.secretKey) } });
  if (status === 401 || status === 403) fail('Amplitude', 'the API key and secret key were rejected (check the data center too)');
  if (status >= 400) fail('Amplitude', errorOf(body, status));
  const events = Array.isArray(body.data) ? body.data.length : 0;
  return ok(`API and secret keys accepted; ${String(events)} event types in the project.`);
}

export async function testClarity(config: Config): Promise<TestOutcome> {
  if (!config.apiToken) return warn('Project ID saved. Add a data export API token to test the connection.');
  const { status, body } = await getJson('Microsoft Clarity', 'https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=1', {
    headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': 'application/json' },
  });
  if (status === 401 || status === 403) fail('Microsoft Clarity', 'the API token was rejected');
  // The export API allows 10 calls a day per project; running out is not a broken setting.
  if (status === 429) return warn('The token could not be checked: the export API allows 10 calls a day and they are used up. Try again tomorrow.');
  if (status >= 400) fail('Microsoft Clarity', errorOf(body, status));
  return ok('Data export API token accepted (uses 1 of the 10 daily export calls).');
}

export async function testPlausible(config: Config): Promise<TestOutcome> {
  if (!config.apiKey) return warn('Site saved. Add a Stats API key to test the connection.');
  const { status, body } = await getJson('Plausible', `${base(config.host || 'https://plausible.io')}/api/v2/query`, {
    method: 'POST', headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ site_id: config.domain ?? '', metrics: ['visitors'], date_range: 'day' }),
  });
  if (status === 401) fail('Plausible', 'the Stats API key was rejected');
  if (status >= 400) fail('Plausible', errorOf(body, status));
  const visitors = field(body, 'results', '0', 'metrics', '0') || '0';
  return ok(`Stats API key accepted for ${config.domain ?? ''}; ${visitors} visitors today.`);
}
