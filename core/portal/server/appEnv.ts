import fs from 'node:fs/promises';
import path from 'node:path';
import { CATALOG, catalogFor, envKeysFor, ENVIRONMENTS, getDef, isSecret, PROVIDER_SLOTS, providerVariables, type Environment, type IntegrationDef } from './catalog/index.ts';
import { ensureEnvironment, setRepoValues } from './clients/github.ts';
import { enabledAppIntegrations, inUse, resolve } from './integrations.ts';
import { jobDetail } from './jobs.ts';
import { customVariables } from './portals/variables.ts';
import { appEnvironment, requireRelease } from './releases.ts';
import { HttpError } from './validate.ts';

export type AppEnv = {
  environment: Environment;
  variables: Record<string, string>;
  secrets: Record<string, string>;
  missing: Array<{ integration: string; field: string }>;
};
/** What the browser may see: names only, never secret values. */
export type AppEnvSummary = Omit<AppEnv, 'secrets' | 'variables'> & { variables: Record<string, string>; secretNames: string[] };

/**
 * Builds an app environment from its enabled integrations: secret fields become secrets, other fields variables,
 * and fields marked public are also exported as EXPO_PUBLIC_* for web and mobile bundles.
 */
export async function buildAppEnv(appId: string, environment: Environment): Promise<AppEnv> {
  const result: AppEnv = { environment, variables: { APP_ENV: environment }, secrets: {}, missing: [] };
  const defs = (await enabledAppIntegrations(appId)).flatMap((id) => getDef(id) ?? []);
  const configs = await Promise.all(defs.map((def) => resolve(def.id, envKeysFor(def).includes(environment) ? environment : 'shared', appId)));
  defs.forEach((def, index) => addIntegrationValues(result, def, configs[index] ?? {}));
  Object.assign(result.variables, await providerEnv(appId));
  // Custom variables from the Tech portal come last, so a name defined there replaces the integration value.
  for (const variable of await customVariables(appId, environment)) {
    delete result.secrets[variable.name];
    delete result.variables[variable.name];
    if (variable.sensitive) result.secrets[variable.name] = variable.value;
    else result.variables[variable.name] = variable.value;
  }
  return result;
}

/**
 * The environment for an app folder the portal does not manage yet (for example one built with /create-app from the
 * command line): every app integration that is enabled and configured globally, plus the ones the standards require.
 */
export async function buildDefaultEnv(environment: Environment): Promise<AppEnv & { integrations: string[] }> {
  const result: AppEnv = { environment, variables: { APP_ENV: environment }, secrets: {}, missing: [] };
  const defs = catalogFor('app');
  const configs = await Promise.all(defs.map((def) => resolve(def.id, envKeysFor(def).includes(environment) ? environment : 'shared')));
  const used = defs.filter((def, index) => configs[index] || def.requiredBy);
  for (const def of used) addIntegrationValues(result, def, configs[defs.indexOf(def)] ?? {});
  Object.assign(result.variables, await providerEnv());
  return { ...result, integrations: used.map((def) => def.id) };
}

/**
 * EMAIL_PROVIDER=postal, AI_PROVIDER=anthropic and so on: for each provider slot, the integration the app (or, without
 * an app, the global settings) uses, so app code can pick its client without guessing from which keys are set.
 */
async function providerEnv(appId?: string): Promise<Record<string, string>> {
  return providerVariables(Object.fromEntries(await Promise.all(PROVIDER_SLOTS.map(async (slot) => [slot, await inUse(slot, appId)] as const))));
}

function addIntegrationValues(result: AppEnv, def: IntegrationDef, config: Record<string, string>): void {
  for (const field of def.fields.filter((f) => f.envVar && (!f.scopes || f.scopes.includes('app')))) {
    const value = config[field.key] ?? '';
    const name = field.envVar ?? '';
    if (!value) {
      if (field.required) result.missing.push({ integration: def.name, field: field.label });
      continue;
    }
    if (isSecret(field) && !field.public) result.secrets[name] = value;
    else result.variables[name] = value;
    if (field.public) result.variables[`EXPO_PUBLIC_${name}`] = value;
  }
}

export async function appEnvSummary(appId: string): Promise<AppEnvSummary[]> {
  return Promise.all(ENVIRONMENTS.map(async (environment) => {
    const env = await buildAppEnv(appId, environment);
    return { environment, variables: env.variables, secretNames: Object.keys(env.secrets).sort(), missing: env.missing };
  }));
}

const quote = (value: string) => (/^[\w@%+=:,./-]*$/.test(value) ? value : JSON.stringify(value));

/** Deployment-only values (for example the SSH key) go to GitHub environments, never to an app's local files. */
const DEPLOY_ONLY_VARS = new Set(CATALOG.flatMap((def) => def.fields.flatMap((field) => (field.deployOnly && field.envVar ? [field.envVar] : []))));

export type DotEnvResult = { path: string; count: number; gitignoreUpdated: boolean };

/** Writes server/.env.<environment> for local development and makes sure .env files are Git-ignored. */
export async function writeDotEnv(appId: string, environment: Environment): Promise<DotEnvResult> {
  const { projectDir } = jobDetail(appId);
  return writeEnvFile(projectDir, await buildAppEnv(appId, environment));
}

export async function writeEnvFile(projectDir: string, env: AppEnv): Promise<DotEnvResult> {
  const { environment } = env;
  const serverDir = path.join(projectDir, 'server');
  if (!(await fs.stat(serverDir).catch(() => null))?.isDirectory()) throw new HttpError(400, `${serverDir} does not exist yet`);
  const entries = Object.entries({ ...env.variables, ...env.secrets })
    .filter(([name]) => !DEPLOY_ONLY_VARS.has(name))
    .sort(([a], [b]) => a.localeCompare(b));
  const file = path.join(serverDir, `.env.${environment}`);
  const header = `# Managed by Standards Portal (${environment}). Edit integrations in the portal; manual changes are overwritten.\n`;
  await fs.writeFile(file, header + entries.map(([k, v]) => `${k}=${quote(v)}`).join('\n') + '\n', { encoding: 'utf8', mode: 0o600 });
  const gitignore = path.join(projectDir, '.gitignore');
  const ignored = await fs.readFile(gitignore, 'utf8').catch(() => '');
  const covered = ignored.split(/\r?\n/).some((line) => ['.env*', '*.env', '.env.*', '**/.env*'].includes(line.trim()));
  if (!covered) await fs.writeFile(gitignore, `${ignored.trimEnd()}\n.env*\n!.env.example\n`.trimStart(), 'utf8');
  return { path: file, count: entries.length, gitignoreUpdated: !covered };
}

/**
 * Creates the app's GitHub environments in the shared repository (<slug>-staging and <slug>-production) and syncs each
 * one's variables and secrets.
 */
export async function syncGithubEnvironments(appId: string): Promise<Array<{ environment: Environment; githubEnvironment: string; secrets: string[]; variables: string[] }>> {
  const { slug } = jobDetail(appId);
  const release = await requireRelease(appId);
  return Promise.all(ENVIRONMENTS.map(async (environment) => {
    const env = await buildAppEnv(appId, environment);
    const githubEnvironment = appEnvironment(slug, environment);
    await ensureEnvironment(release.githubRepo, githubEnvironment, environment === 'production');
    return { environment, githubEnvironment, ...(await setRepoValues(release.githubRepo, env.secrets, env.variables, githubEnvironment)) };
  }));
}
