import { buildTestInputSchema } from './catalog/schema.ts';
import type { Environment, EnvKey, Scope } from './catalog/index.ts';
import { testApple } from './clients/apple.ts';
import {
  cloudflareZone, testAisensy, testCloudflare, testFacebook, testGa4, testGoogleMaps, testInstagram, testLinkedin, testMsg91, testPostal, testThreads,
  type TestOutcome,
} from './clients/connectors.ts';
import { testExpo } from './clients/expo.ts';
import { testGithub } from './clients/github.ts';
import { testGoogle } from './clients/google.ts';
import { testSlack } from './clients/slack.ts';
import { planDns } from './dns.ts';
import { errorText, testConnection } from './portals/database.ts';
import { GLOBAL_ID, getState, recordTest, requireDef, requireEnv, resolve, type IntegrationState } from './integrations.ts';
import { HttpError, parseInput } from './validate.ts';

type Context = { scope: Scope; scopeId: string; env: EnvKey };
type Tester = (config: Record<string, string>, inputs: Record<string, string>, context: Context) => Promise<TestOutcome>;

const ok = (message: string): TestOutcome => ({ level: 'success', message });

/** Connection tests per integration. Store accounts read their saved global settings directly. */
const TESTERS: Record<string, Tester> = {
  apple: async () => ok(await testApple()),
  google: async () => ok(await testGoogle()),
  expo: async () => ok(await testExpo()),
  github: async () => ok(await testGithub()),
  slack: async () => ok(await testSlack()),
  postal: testPostal,
  msg91: testMsg91,
  aisensy: testAisensy,
  'google-maps': testGoogleMaps,
  'google-analytics': testGa4,
  facebook: testFacebook,
  instagram: testInstagram,
  threads: testThreads,
  linkedin: testLinkedin,
  cloudflare: testCloudflare,
  mongodb: async (config) => {
    // mongodb+srv and replica set strings both parse as URLs; the path names the default database.
    const dbName = config.dbName || URL.parse(config.uri ?? '')?.pathname.slice(1) || 'admin';
    try {
      await testConnection(config.uri ?? '', dbName);
      return ok(`Connected and reached the ${dbName} database.`);
    } catch (error) {
      return { level: 'error', message: `Could not connect: ${errorText(error)}` };
    }
  },
  dns: async (config, _inputs, context) => {
    if (context.scope === 'global') {
      const cloudflare = await resolve('cloudflare', 'shared', undefined, { ignoreEnabled: true });
      if (!cloudflare?.apiToken || !cloudflare.zoneId) return { level: 'warning', message: 'Saved. Set up Cloudflare to manage records automatically.' };
      const zone = await cloudflareZone(cloudflare.apiToken, cloudflare.zoneId);
      return zone === config.rootDomain ? ok(`The Cloudflare zone ${zone} matches the root domain.`) : { level: 'warning', message: `The Cloudflare zone is ${zone}, not ${config.rootDomain}. Apps on this domain need their own Cloudflare zone.` };
    }
    const plan = await planDns(context.scopeId, context.env as Environment);
    const pending = plan.records.filter((r) => r.action !== 'unchanged').length;
    return pending ? { level: 'warning', message: `${pending} of ${plan.records.length} records need to be created or updated in ${plan.zone}. Apply them from the DNS panel.` } : ok(`All ${plan.records.length} records are in place in ${plan.zone}.`);
  },
};

/** Runs a connection test against the effective settings for the scope and records the result. */
export async function runTest(scope: Scope, scopeId: string, id: string, env: string, body: unknown): Promise<IntegrationState> {
  const def = requireDef(id, scope);
  const key = requireEnv(def, env);
  const inputs = parseInput(buildTestInputSchema(def), body ?? {});
  const config = await resolve(id, key, scope === 'app' ? scopeId : undefined, { ignoreEnabled: true });
  let outcome: TestOutcome;
  if (!config) outcome = { level: 'error', message: `Save the ${key} settings first.` };
  else {
    try {
      outcome = await (TESTERS[id] ?? (async () => ({ level: 'warning' as const, message: 'Saved. This integration has no automatic test.' })))(config, inputs, { scope, scopeId, env: key });
    } catch (error) {
      outcome = { level: 'error', message: error instanceof HttpError || error instanceof Error ? error.message : 'Test failed' };
    }
  }
  const ownerId = scope === 'global' ? GLOBAL_ID : scopeId;
  // Stored only when this scope has its own settings for the environment; inherited settings show the result without storing it.
  await recordTest(scope, ownerId, id, key, outcome.level, outcome.message);
  const state = await getState(scope, ownerId, id);
  const view = state.envs[key];
  if (view && !view.configured) view.lastTest = { ...outcome, at: Date.now() };
  return state;
}
