import type { TestOutcome } from './connectors.ts';
import { errorOf, fail, field, getJson, ok, warn, type Config } from './probe.ts';

/** Connection tests for map providers: one token lookup or one geocode, which their free tiers allow. */

export async function testMapbox(config: Config): Promise<TestOutcome> {
  const check = async (token: string, label: string) => {
    const { status, body } = await getJson('Mapbox', `https://api.mapbox.com/tokens/v2?access_token=${encodeURIComponent(token)}`);
    const code = field(body, 'code');
    if (code !== 'TokenValid') fail('Mapbox', `the ${label} is not valid (${code || errorOf(body, status)})`);
    return field(body, 'token', 'user');
  };
  const user = await check(config.publicToken ?? '', 'public token');
  if (config.secretToken) await check(config.secretToken, 'secret token');
  return ok(`Public${config.secretToken ? ' and secret tokens' : ' token'} valid${user ? ` for ${user}` : ''}.`);
}

export async function testMaptiler(config: Config): Promise<TestOutcome> {
  const style = config.mapStyle || 'streets-v2';
  const { status, body } = await getJson('MapTiler', `https://api.maptiler.com/maps/${encodeURIComponent(style)}/style.json?key=${encodeURIComponent(config.apiKey ?? '')}`);
  // Keys limited to certain origins answer 403 to a server-side call even when they are valid.
  if (status === 403) return warn('MapTiler refused the key from the server. It is invalid, or limited to other domains (which is fine for browser use).');
  if (status === 401) fail('MapTiler', 'the API key was rejected');
  if (status === 404) return warn(`The key works, but the map style ${style} was not found.`);
  if (status >= 400) fail('MapTiler', errorOf(body, status));
  return ok(`API key accepted; map style ${field(body, 'name') || style} loads.`);
}

export async function testHere(config: Config): Promise<TestOutcome> {
  const { status, body } = await getJson('HERE', `https://geocode.search.hereapi.com/v1/geocode?q=Berlin&limit=1&apiKey=${encodeURIComponent(config.apiKey ?? '')}`);
  if (status === 401 || status === 403) fail('HERE', `the API key was rejected (${field(body, 'title') || errorOf(body, status)})`);
  if (status >= 400) fail('HERE', field(body, 'title') || errorOf(body, status));
  return ok('API key accepted; a test geocode succeeded.');
}

export async function testTomtom(config: Config): Promise<TestOutcome> {
  const { status, body } = await getJson('TomTom', `https://api.tomtom.com/search/2/geocode/Berlin.json?limit=1&key=${encodeURIComponent(config.apiKey ?? '')}`);
  if (status === 401 || status === 403) fail('TomTom', `the API key was rejected (${field(body, 'detailedError', 'message') || errorOf(body, status)})`);
  if (status >= 400) fail('TomTom', errorOf(body, status));
  return ok('API key accepted; a test geocode succeeded.');
}
