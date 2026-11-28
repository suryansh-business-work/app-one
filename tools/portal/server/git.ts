import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APPS_DIR, REPO_ROOT } from './config.ts';
import { HttpError } from './validate.ts';

/**
 * Commits and pushes one app of the monorepo. Every app lives in apps/<slug>/ of this repository; only that folder is
 * staged and committed, so other work in the checkout (staged or not) is left as it is.
 */

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** Paths that must never reach the (possibly public) repository. `.env.example` is allowed. */
const SENSITIVE: RegExp[] = [
  /(^|\/)\.env(\.(?!example$)[^/]*)?$/i,
  /(^|\/)\.secrets\//,
  /\.(p8|p12|pfx|pem|key|jks|keystore|mobileprovision)$/i,
  /(^|\/)[^/]*service[-_]?account[^/]*\.json$/i,
];

export function sensitivePaths(paths: string[]): string[] {
  return paths.filter((file) => SENSITIVE.some((pattern) => pattern.test(file)));
}

/** Parses owner/repository from a GitHub HTTPS or SSH remote URL. */
export function parseGithubRepo(url: string): string | null {
  const match = /github\.com[:/]([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

function git(args: string[], timeout = 120_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: REPO_ROOT, windowsHide: true, timeout, maxBuffer: 20 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (error, stdout, stderr) => {
      if (error) reject(new Error((stderr || error.message).trim()));
      else resolve(stdout);
    });
  });
}

/** owner/repository of the `origin` remote, or null when the repository has no GitHub remote. */
export async function originRepo(): Promise<string | null> {
  try {
    return parseGithubRepo(await git(['remote', 'get-url', 'origin'], 10_000));
  } catch {
    return null;
  }
}

/** Git folders inside an app (for example, created by a scaffolding tool) would turn it into a nested repository. */
export function nestedGitDirs(appDir: string): string[] {
  const found: string[] = [];
  const visit = (directory: string, depth: number) => {
    if (fs.existsSync(path.join(directory, '.git'))) found.push(path.join(directory, '.git'));
    if (depth === 0) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') visit(path.join(directory, entry.name), depth - 1);
    }
  };
  visit(appDir, 2);
  return found;
}

export type PublishResult = { committed: boolean; files: number; sha: string; branch: string };

let queue: Promise<unknown> = Promise.resolve();

/** Commits apps/<slug> on the current branch and pushes it. Runs one at a time so parallel runs never race on the index. */
export function publishApp(input: { slug: string; branch: string; message: string }): Promise<PublishResult> {
  const task = queue.then(() => publish(input));
  queue = task.catch(() => undefined);
  return task;
}

async function publish({ slug, branch, message }: { slug: string; branch: string; message: string }): Promise<PublishResult> {
  if (!SLUG.test(slug)) throw new HttpError(400, 'Invalid app folder name');
  const appDir = path.join(APPS_DIR, slug);
  if (!fs.existsSync(appDir)) throw new HttpError(404, `${appDir} does not exist`);
  try {
    await git(['rev-parse', '--is-inside-work-tree'], 10_000);
  } catch {
    throw new HttpError(400, `${REPO_ROOT} is not a Git repository. Initialize it and add the GitHub remote as origin.`);
  }
  const current = (await git(['branch', '--show-current'], 10_000)).trim();
  if (current !== branch) {
    throw new HttpError(409, `The repository is on "${current || 'a detached HEAD'}", but apps publish to "${branch}". Run "git switch ${branch}" in ${REPO_ROOT} (add -c to create it), or change the branch in the app's Release settings, then publish again.`);
  }
  const nested = nestedGitDirs(appDir);
  if (nested.length) throw new HttpError(409, `Remove these nested Git folders so the app can live in this repository: ${nested.join(', ')}`);

  const pathspec = `apps/${slug}`;
  await git(['add', '-A', '--', pathspec]);
  const staged = (await git(['diff', '--cached', '--name-only', '-z', '--', pathspec])).split('\0').filter(Boolean);
  const blocked = sensitivePaths(staged);
  if (blocked.length) {
    await git(['reset', '-q', '--', pathspec]);
    throw new HttpError(409, `Not published: these files look like secrets. Add them to the app's .gitignore: ${blocked.slice(0, 10).join(', ')}`);
  }
  if (staged.length) await git(['commit', '-q', '--only', '-m', message, '--', pathspec]);

  try {
    await git(['push', '-u', 'origin', `HEAD:refs/heads/${branch}`], 180_000);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (/rejected|non-fast-forward|fetch first/i.test(text)) {
      throw new HttpError(409, `GitHub has newer commits on ${branch}. Run "git pull --rebase" in ${REPO_ROOT}, then select Publish again. The commit is saved locally.`);
    }
    throw new HttpError(502, `git push failed: ${text.split('\n').find(Boolean) ?? text}`);
  }
  const sha = (await git(['rev-parse', 'HEAD'], 10_000)).trim();
  return { committed: staged.length > 0, files: staged.length, sha, branch };
}
