import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { maybeLoadIntegration } from '../integrations.ts';
import { HttpError } from '../validate.ts';
import { fetchService, text } from './http.ts';

const run = promisify(execFile);
const API = 'https://api.github.com';

/** Locates the GitHub CLI from PATH or its default Windows install folder. */
function ghBinary(): string | null {
  const exe = process.platform === 'win32' ? 'gh.exe' : 'gh';
  const candidates = [
    ...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, exe)),
    path.join(process.env.ProgramFiles ?? String.raw`C:\Program Files`, 'GitHub CLI', exe),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

/** The configured token, or the token of the signed-in GitHub CLI user. */
async function githubToken(): Promise<string> {
  const config = await maybeLoadIntegration('github');
  if (config?.token) return config.token;
  const gh = ghBinary();
  if (!gh) throw new HttpError(400, 'Add a GitHub token in Integrations, or install and sign in to the GitHub CLI (gh auth login)');
  try {
    const { stdout } = await run(gh, ['auth', 'token'], { windowsHide: true, timeout: 10_000 });
    return stdout.trim();
  } catch {
    throw new HttpError(400, 'The GitHub CLI is not signed in. Run "gh auth login" or add a token in Integrations.');
  }
}

async function github(pathname: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetchService('GitHub', `${API}${pathname}`, {
    ...init,
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', authorization: `Bearer ${await githubToken()}`, ...init.headers },
  });
  if (response.ok || response.status === 404) return response;
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  throw new HttpError(502, `GitHub: ${body?.message ?? `HTTP ${response.status}`}`);
}

export async function testGithub(): Promise<string> {
  const config = await maybeLoadIntegration('github');
  const user = (await (await github('/user')).json()) as { login?: string };
  const owner = config?.owner;
  if (!owner) return `Signed in as ${user.login ?? 'unknown'}.`;
  const ownerResponse = await github(`/users/${encodeURIComponent(owner)}`);
  return ownerResponse.status === 404 ? `Signed in as ${user.login}, but the owner ${owner} was not found.` : `Signed in as ${user.login}. Owner ${owner} found.`;
}

export async function repoExists(repo: string): Promise<boolean> {
  return (await github(`/repos/${repo}`)).status !== 404;
}

export async function dispatchWorkflow(repo: string, workflow: string, ref: string, inputs: Record<string, string>): Promise<void> {
  const response = await github(`/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ref, inputs }),
  });
  if (response.status === 404) throw new HttpError(404, `${repo} has no ${workflow} workflow on ${ref}, or the token cannot access the repository. Push .github/workflows/${workflow} to ${ref} first.`);
}

export type WorkflowRun = { id: number; title: string; status: string; conclusion: string | null; branch: string; event: string; createdAt: string; url: string; actor: string };

export async function workflowRuns(repo: string, workflow: string, perPage = 10): Promise<WorkflowRun[] | null> {
  const response = await github(`/repos/${repo}/actions/workflows/${workflow}/runs?per_page=${perPage}`);
  if (response.status === 404) return null;
  const data = (await response.json()) as { workflow_runs?: Array<Record<string, unknown> & { actor?: { login?: string } }> };
  return (data.workflow_runs ?? []).map((item) => ({
    id: Number(item.id), title: text(item.display_title ?? item.name), status: text(item.status),
    conclusion: item.conclusion ? text(item.conclusion) : null, branch: text(item.head_branch), event: text(item.event),
    createdAt: text(item.created_at), url: text(item.html_url), actor: item.actor?.login ?? '',
  }));
}

/**
 * Creates a deployment environment if it does not exist (existing protection rules are kept). With `protect`, a new
 * environment requires approval from the signed-in GitHub user, so production releases wait for a reviewer. GitHub
 * refuses reviewers on some private-repository plans; the environment is then created without them.
 */
export async function ensureEnvironment(repo: string, name: string, protect = false): Promise<void> {
  const url = `/repos/${repo}/environments/${encodeURIComponent(name)}`;
  const existing = await github(url);
  if (existing.status !== 404) return;
  const put = (body: unknown) => github(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  let created: Response | null = null;
  if (protect) {
    const user = (await (await github('/user')).json()) as { id?: number };
    if (user.id) created = await put({ reviewers: [{ type: 'User', id: user.id }] }).catch(() => null);
  }
  created ??= await put({});
  if (created.status === 404) throw new HttpError(404, `${repo} was not found, or the token cannot manage its environments`);
}

/** Sets repository (or environment) secrets and variables with the GitHub CLI, which encrypts secrets with the repository public key. */
export async function setRepoValues(repo: string, secrets: Record<string, string>, variables: Record<string, string>, environment?: string): Promise<{ secrets: string[]; variables: string[] }> {
  const gh = ghBinary();
  if (!gh) throw new HttpError(400, 'Install the GitHub CLI to sync secrets (https://cli.github.com)');
  const env = { ...process.env, GH_TOKEN: await githubToken() };
  const setOne = async (kind: 'secret' | 'variable', name: string, value: string) => {
    await new Promise<void>((resolve, reject) => {
      const child = execFile(gh, [kind, 'set', name, '--repo', repo, ...(environment ? ['--env', environment] : [])], { env, windowsHide: true, timeout: 30_000 }, (error) =>
        error ? reject(new HttpError(502, `Could not set ${kind} ${name} on ${repo}: ${error.message.split('\n')[0]}`)) : resolve());
      child.stdin?.end(value); // The value goes through stdin, never the command line.
    });
  };
  for (const [name, value] of Object.entries(secrets)) await setOne('secret', name, value);
  for (const [name, value] of Object.entries(variables)) await setOne('variable', name, value);
  return { secrets: Object.keys(secrets), variables: Object.keys(variables) };
}
