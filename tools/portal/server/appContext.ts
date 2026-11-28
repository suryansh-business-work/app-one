/**
 * Tells an agent building an app from the command line (/create-app <folder>) what the portal holds for it: which
 * integrations it uses, the environment variables its code must read, what is still missing, and optionally writes
 * server/.env.<environment> for running it locally. Secret values are never printed.
 *
 *   node server/appContext.ts <folder> [--env staging|production] [--write]
 *
 * Reads the portal's data (MongoDB and data/projects.json) and changes nothing in the portal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildAppEnv, buildDefaultEnv, writeEnvFile, type AppEnv } from './appEnv.ts';
import { ENVIRONMENTS, getDef, runtimeFields, type Environment } from './catalog/index.ts';
import { APPS_DIR } from './config.ts';
import { connectDb, dbStatus } from './db.ts';
import { enabledAppIntegrations } from './integrations.ts';
import { listJobs, loadJobs } from './jobs.ts';

const FOLDER = /^[a-z0-9][a-z0-9-]{0,62}$/;

export type AppContext = {
  folder: string;
  projectDir: string;
  projectId: string | null;
  env: AppEnv;
  integrations: string[];
};

/** The portal project for an app folder, if the portal created or manages it. */
function projectFor(folder: string) {
  return listJobs().find((job) => job.slug === folder) ?? null;
}

export async function appContext(folder: string, environment: Environment): Promise<AppContext> {
  if (!FOLDER.test(folder)) throw new Error(`"${folder}" is not an app folder name (lowercase letters, numbers and hyphens)`);
  const projectDir = path.join(APPS_DIR, folder);
  if (!fs.existsSync(projectDir)) throw new Error(`apps/${folder} does not exist`);
  const project = projectFor(folder);
  if (project) {
    const [env, integrations] = await Promise.all([buildAppEnv(project.id, environment), enabledAppIntegrations(project.id)]);
    return { folder, projectDir, projectId: project.id, env, integrations };
  }
  const { integrations, ...env } = await buildDefaultEnv(environment);
  return { folder, projectDir, projectId: null, env, integrations };
}

/** A plain-text report for the agent: integration names, variable names and missing fields only. */
export function formatContext(context: AppContext): string {
  const lines = [
    `App folder: apps/${context.folder}`,
    context.projectId
      ? `Portal project: ${context.projectId} (the app's own integration settings)`
      : 'Portal project: none yet. Using the shared (global) integration values. Create the app in the portal with this folder name to give it its own settings.',
    `Environment: ${context.env.environment}`,
    '',
    'Integrations and the variables the code must read (NAME+EXPO_PUBLIC_NAME = also safe in ui/ and website/):',
  ];
  for (const id of context.integrations) {
    const def = getDef(id);
    if (!def) continue;
    const vars = runtimeFields(def).map((field) => (field.public ? `${field.envVar}+EXPO_PUBLIC_${field.envVar}` : field.envVar));
    lines.push(`- ${id} (${def.name}): ${vars.length ? vars.join(' ') : 'deployment only, no runtime variables'}`);
  }
  const missing = context.env.missing.map((m) => `${m.integration} → ${m.field}`).join('; ') || 'none';
  lines.push('', `Deployment over SSH: ${context.integrations.includes('ssh') ? 'enabled' : 'not set up in the portal yet'}`, `Missing values: ${missing}`);
  return lines.join('\n');
}

/** connectDb() retries in the background; poll its status until connected or the deadline passes. */
function waitForDb(timeoutMs: number): Promise<void> {
  connectDb();
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (dbStatus().connected) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() > deadline) {
        clearInterval(timer);
        reject(new Error(`The portal database is not reachable (${dbStatus().error ?? 'timed out'}). Run "npm run db:start" in tools/portal.`));
      }
    }, 200);
  });
}

async function main(argv: string[]): Promise<void> {
  const envAt = argv.indexOf('--env');
  const environment = (envAt >= 0 ? argv[envAt + 1] : 'staging') as Environment;
  const folder = argv.find((arg, index) => !arg.startsWith('--') && !(envAt >= 0 && index === envAt + 1)) ?? '';
  if (!ENVIRONMENTS.includes(environment)) throw new Error(`--env must be one of ${ENVIRONMENTS.join(', ')}`);
  loadJobs();
  await waitForDb(10_000);
  const context = await appContext(folder, environment);
  console.log(formatContext(context));
  if (argv.includes('--write')) {
    const written = await writeEnvFile(context.projectDir, context.env);
    console.log(`\nWrote ${path.relative(APPS_DIR, written.path)} (${written.count} values${written.gitignoreUpdated ? ', added .env* to .gitignore' : ''}).`);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
