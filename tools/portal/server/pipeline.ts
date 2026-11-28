import fs from 'node:fs';
import path from 'node:path';
import { syncGithubEnvironments } from './appEnv.ts';
import { BRIEF_DIR, REPO_ROOT } from './config.ts';
import { publishApp } from './git.ts';
import { jobDetail, recordPublish, type JobKind, type PublishState, type RunLogger } from './jobs.ts';
import { CI_WORKFLOW, requireRelease, syncRepoSecrets } from './releases.ts';
import { readSettings } from './settings.ts';

/**
 * What happens after the agent finishes: the app's GitHub environments are synced, then apps/<slug> is committed and
 * pushed to the release branch. GitHub Actions (apps-ci.yml) checks the app and, when its ui/ changed, sends test
 * builds to Google Play internal testing and TestFlight.
 */

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error');

/** Writes the user's request to a file the agent reads, so free text never goes on the command line. */
export function writeBrief(id: string, input: { displayName: string; kind: JobKind; prompt: string }): string {
  fs.mkdirSync(BRIEF_DIR, { recursive: true });
  const file = path.join(BRIEF_DIR, `${id}.md`);
  const title = input.kind === 'create' ? `Create ${input.displayName}` : `Change ${input.displayName}`;
  fs.writeFileSync(file, `# ${title}\n\nRequested on ${new Date().toISOString().slice(0, 10)} from the Standards Portal.\n\n## Request\n\n${input.prompt}\n`, { encoding: 'utf8', mode: 0o600 });
  return file;
}

/** The brief folder, when the agent cannot already read it through the repository. */
export function briefDirs(): string[] {
  const relative = path.relative(REPO_ROOT, BRIEF_DIR);
  return relative.startsWith('..') || path.isAbsolute(relative) ? [BRIEF_DIR] : [];
}

/** Conventional Commit message scoped to the app, for example "feat(pet-care): add a booking screen". */
export function commitMessage(slug: string, kind: JobKind, displayName: string, prompt: string): string {
  const body = prompt ? `\n\nRequest:\n${prompt.slice(0, 2000)}` : '';
  if (kind === 'create') return `feat(${slug}): create ${displayName}${body}`;
  const firstLine = prompt.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? 'apply prompt';
  const subject = firstLine.length > 60 ? `${firstLine.slice(0, 59).trimEnd()}…` : firstLine;
  return `feat(${slug}): ${subject.charAt(0).toLowerCase()}${subject.slice(1)}${body}`;
}

/** Syncs the app's GitHub values, then commits and pushes apps/<slug>. Sync problems are logged; push problems fail. */
export async function publishProject(projectId: string, message: string, log: RunLogger): Promise<PublishState> {
  const at = Date.now();
  const { slug } = jobDetail(projectId);
  let release: Awaited<ReturnType<typeof requireRelease>>;
  try {
    release = await requireRelease(projectId);
  } catch (error) {
    log('error', `Publish skipped: ${errorText(error)}`);
    return { status: 'failed', at, error: errorText(error) };
  }

  try {
    await syncRepoSecrets(projectId);
    log('info', `Synced the shared store credentials to ${release.githubRepo} and this app's identifiers to ${slug}-staging and ${slug}-production.`);
  } catch (error) {
    log('error', `Store credentials not synced: ${errorText(error)}. Test builds need Expo, App Store Connect and Google Play in Integrations.`);
  }
  try {
    const results = await syncGithubEnvironments(projectId);
    const total = results.reduce((sum, result) => sum + result.secrets.length + result.variables.length, 0);
    log('info', `Synced ${total} integration values to ${results.map((result) => result.githubEnvironment).join(' and ')}.`);
  } catch (error) {
    log('error', `Integration values not synced: ${errorText(error)}`);
  }

  try {
    const result = await publishApp({ slug, branch: release.branch, message });
    const short = result.sha.slice(0, 7);
    log('result', result.committed
      ? `Committed ${result.files} files in apps/${slug} (${short}) and pushed to ${release.githubRepo}@${release.branch}.`
      : `apps/${slug} had no new changes; pushed ${release.branch} (${short}).`);
    log('info', `GitHub Actions now checks the app and, when ui/ changed, sends test builds to Google Play internal testing and TestFlight: https://github.com/${release.githubRepo}/actions/workflows/${CI_WORKFLOW}`);
    return { status: result.committed ? 'pushed' : 'up-to-date', at, sha: result.sha, branch: release.branch, repo: release.githubRepo };
  } catch (error) {
    log('error', `Publish failed: ${errorText(error)}`);
    return { status: 'failed', at, error: errorText(error), branch: release.branch, repo: release.githubRepo };
  }
}

/** Runs after a successful agent run when Auto publish is on (Configuration → Portal settings). */
export async function autoPublish(projectId: string, message: string, log: RunLogger): Promise<PublishState> {
  if (!(await readSettings()).autoPublish) {
    log('info', 'Auto publish is off. Use Publish on the Prompts tab to commit and push this app.');
    return { status: 'off', at: Date.now() };
  }
  log('info', 'Publishing: syncing GitHub environments, then committing and pushing the app.');
  return publishProject(projectId, message, log);
}

/** Publishes a finished run again, for example after fixing the branch or pulling newer commits. */
export function republish(runId: string): Promise<PublishState> {
  const run = jobDetail(runId);
  const projectId = run.kind === 'change' && run.parentId ? run.parentId : run.id;
  return recordPublish(runId, (log) => publishProject(projectId, commitMessage(run.slug, run.kind, run.displayName, run.prompt), log));
}
