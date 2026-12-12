import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { buildAgentCommand, findAgentBinary, isSkillLinked } from './agents.ts';
import { promptSchema } from './integrationSchemas.ts';
import { isDeletableProjectDir, jobDetail, startJob, type JobSummary } from './jobs.ts';
import { autoPublish, briefDirs, commitMessage, writeBrief } from './pipeline.ts';
import { readSettings } from './settings.ts';
import { HttpError, parseInput } from './validate.ts';

const changeSchema = z.object({ prompt: promptSchema, agent: z.enum(['claude', 'codex']) });

/**
 * Applies a prompt to an existing app with the update-app skill: the agent plans the change against the standards,
 * updates code, tests and docs inside apps/<slug>, and the app is then published like a new one.
 */
export async function startChange(projectId: string, body: unknown): Promise<JobSummary> {
  const project = jobDetail(projectId);
  if (project.kind !== 'create') throw new HttpError(404, 'Project not found');
  if (!project.projectExists) throw new HttpError(409, `${project.projectDir} does not exist`);
  if (!isDeletableProjectDir(project.projectDir)) throw new HttpError(409, 'Only apps inside the apps/ folder can be changed from the portal');
  const input = parseInput(changeSchema, body);

  const settings = await readSettings();
  const binary = findAgentBinary(input.agent, input.agent === 'claude' ? settings.claudeBinary : settings.codexBinary);
  if (!binary) throw new HttpError(400, `The ${input.agent} CLI was not found. Set its path in Configuration → Portal settings.`);
  if (!isSkillLinked(input.agent, 'update-app')) throw new HttpError(400, `The update-app skill is not linked for ${input.agent}. Link the skills from the Dashboard.`);

  const id = randomUUID();
  const brief = writeBrief(id, { displayName: project.displayName, kind: 'change', prompt: input.prompt });
  const command = buildAgentCommand(input.agent, binary, { skill: 'update-app', args: `${project.slug} (brief ${brief})` }, project.projectDir, settings.claudePermissionMode, briefDirs());
  return startJob({
    id, kind: 'change', parentId: project.id, agent: input.agent, displayName: project.displayName, slug: project.slug,
    projectDir: project.projectDir, command, prompt: input.prompt, label: `/update-app ${project.slug}`,
    afterSuccess: (log) => autoPublish(project.id, commitMessage(project.slug, 'change', project.displayName, input.prompt), log),
  });
}
