import fs from 'node:fs/promises';
import path from 'node:path';
import { envKeysFor, ENVIRONMENTS, getDef, isSecret, type Environment } from './catalog/index.ts';
import { ensureEnvironment, setRepoValues } from './clients/github.ts';
import { enabledAppIntegrations, resolve } from './integrations.ts';
import { jobDetail } from './jobs.ts';
import { requireRelease } from './releases.ts';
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
  for (const id of await enabledAppIntegrations(appId)) {
    const def = getDef(id);
    if (!def) continue;
    const key = envKeysFor(def).includes(environment) ? environment : 'shared';
    const config = await resolve(id, key, appId) ?? {};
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
  return result;
}

export async function appEnvSummary(appId: string): Promise<AppEnvSummary[]> {
  return Promise.all(ENVIRONMENTS.map(async (environment) => {
    const env = await buildAppEnv(appId, environment);
    return { environment, variables: env.variables, secretNames: Object.keys(env.secrets).sort(), missing: env.missing };
  }));
}

const quote = (value: string) => (/^[\w@%+=:,./-]*$/.test(value) ? value : JSON.stringify(value));

/** Writes server/.env.<environment> for local development and makes sure .env files are Git-ignored. */
export async function writeDotEnv(appId: string, environment: Environment): Promise<{ path: string; count: number; gitignoreUpdated: boolean }> {
  const { projectDir } = jobDetail(appId);
  const serverDir = path.join(projectDir, 'server');
  if (!(await fs.stat(serverDir).catch(() => null))?.isDirectory()) throw new HttpError(400, `${serverDir} does not exist yet`);
  const env = await buildAppEnv(appId, environment);
  const entries = Object.entries({ ...env.variables, ...env.secrets }).sort(([a], [b]) => a.localeCompare(b));
  const file = path.join(serverDir, `.env.${environment}`);
  const header = `# Managed by Standards Portal (${environment}). Edit integrations in the portal; manual changes are overwritten.\n`;
  await fs.writeFile(file, header + entries.map(([k, v]) => `${k}=${quote(v)}`).join('\n') + '\n', { encoding: 'utf8', mode: 0o600 });
  const gitignore = path.join(projectDir, '.gitignore');
  const ignored = await fs.readFile(gitignore, 'utf8').catch(() => '');
  const covered = ignored.split(/\r?\n/).some((line) => ['.env*', '*.env', '.env.*', '**/.env*'].includes(line.trim()));
  if (!covered) await fs.writeFile(gitignore, `${ignored.trimEnd()}\n.env*\n!.env.example\n`.trimStart(), 'utf8');
  return { path: file, count: entries.length, gitignoreUpdated: !covered };
}

/** Creates the staging and production GitHub environments and syncs each one's variables and secrets. */
export async function syncGithubEnvironments(appId: string): Promise<Array<{ environment: Environment; secrets: string[]; variables: string[] }>> {
  const release = await requireRelease(appId);
  const results = [];
  for (const environment of ENVIRONMENTS) {
    const env = await buildAppEnv(appId, environment);
    await ensureEnvironment(release.githubRepo, environment);
    results.push({ environment, ...(await setRepoValues(release.githubRepo, env.secrets, env.variables, environment)) });
  }
  return results;
}
