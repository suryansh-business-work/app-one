import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { buildAgentCommand, findAgentBinary, isSkillLinked } from './agents.ts';
import type { PublicUser } from './auth.ts';
import { catalogFor, getDef, runtimeFields } from './catalog/index.ts';
import { notifySlack } from './clients/slack.ts';
import { APPS_DIR } from './config.ts';
import { createAppExtrasSchema, promptSchema } from './integrationSchemas.ts';
import { saveEnv, setEnabled } from './integrations.ts';
import { startJob, type JobSummary } from './jobs.ts';
import { autoPublish, briefDirs, commitMessage, writeBrief } from './pipeline.ts';
import { initRelease, releaseDefaults } from './releases.ts';
import { readSettings } from './settings.ts';
import { assertUsableSlug, displayNameSchema, HttpError, parseInput, toSlug } from './validate.ts';

const inputSchema = z.object({ displayName: displayNameSchema, agent: z.enum(['claude', 'codex']), prompt: promptSchema }).extend(createAppExtrasSchema.shape);

/**
 * The details sent to the create-app skill: identifiers, and for each chosen integration the environment variables
 * the generated server and app must read. Built only from validated values and catalog constants, never free text.
 */
function skillDetails(ids: { iosBundleId: string; androidPackage: string }, integrations: string[]): string {
  const parts = [`iOS bundle ID ${ids.iosBundleId}`, `Android package ${ids.androidPackage}`, 'environments staging and production'];
  const described = integrations.map((id) => {
    const def = getDef(id);
    const vars = (def ? runtimeFields(def) : []).map((f) => (f.public ? `${f.envVar}+EXPO_PUBLIC_${f.envVar}` : f.envVar));
    return vars.length ? `${id}: ${vars.join(' ')}` : '';
  }).filter(Boolean);
  if (described.length) parts.push(`integrations ${described.join('; ')}`);
  // Deployment-only integrations have no runtime variables; the server must still be deployable to them.
  if (integrations.includes('ssh')) parts.push('server deployed over SSH');
  return parts.join(', ');
}

/** Starts create-app and saves the app's release settings, enabled integrations and domains. */
export async function createApp(body: unknown, user: PublicUser): Promise<JobSummary> {
  const input = parseInput(inputSchema, body);
  const slug = assertUsableSlug(toSlug(input.displayName));
  const appIntegrations = new Set(catalogFor('app').map((def) => def.id));
  const unknown = input.integrations.filter((id) => !appIntegrations.has(id));
  if (unknown.length) throw new HttpError(400, `integrations: Unknown integration ${unknown.join(', ')}`);
  // Required by the standards (for example, Postal per EMAIL.md) even if not ticked.
  const integrations = [...new Set([...input.integrations, ...catalogFor('app').filter((d) => d.requiredBy).map((d) => d.id)])];

  const settings = await readSettings();
  const binary = findAgentBinary(input.agent, input.agent === 'claude' ? settings.claudeBinary : settings.codexBinary);
  if (!binary) throw new HttpError(400, `The ${input.agent} CLI was not found. Set its path in Configuration → Portal settings.`);
  if (!isSkillLinked(input.agent)) throw new HttpError(400, `The portal skills are not linked for ${input.agent}. Link them from the Dashboard.`);

  fs.mkdirSync(APPS_DIR, { recursive: true });
  const ids = await releaseDefaults(slug);
  const id = randomUUID();
  const brief = writeBrief(id, { displayName: input.displayName, kind: 'create', prompt: input.prompt });
  const command = buildAgentCommand(
    input.agent, binary, { skill: 'create-app', args: `${input.displayName} (${skillDetails(ids, integrations)}, brief ${brief})` },
    APPS_DIR, settings.claudePermissionMode, briefDirs(),
  );
  const job = startJob({
    id, kind: 'create', agent: input.agent, displayName: input.displayName, slug, projectDir: path.join(APPS_DIR, slug), command,
    prompt: input.prompt, label: `/create-app ${input.displayName}`,
    afterSuccess: (log) => autoPublish(id, commitMessage(slug, 'create', input.displayName, input.prompt), log),
  });

  await initRelease(job.id, slug, input.slackChannelId);
  for (const id of integrations) await setEnabled('app', job.id, id, true);
  if (input.domains && integrations.includes('dns')) {
    for (const env of ['staging', 'production'] as const) {
      const domains = input.domains[env];
      if (domains.appDomain || domains.apiDomain) {
        await saveEnv('app', job.id, 'dns', env, { ...domains, target: '', proxied: '', records: '[]' }, user);
      }
    }
  }
  await notifySlack(input.slackChannelId, `:hammer_and_wrench: ${user.name} is creating *${input.displayName}* in apps/${slug} with ${integrations.length} integrations.`);
  return job;
}
