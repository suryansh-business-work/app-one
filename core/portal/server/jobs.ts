import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { AgentCommand, AgentKind } from './agents.ts';
import { APPS_DIR, BRIEF_DIR, DATA_DIR } from './config.ts';
import { parseClaudeLine, type LogKind, type LogLine } from './logParser.ts';
import { HttpError } from './validate.ts';

export type JobStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';
/** `create` runs make a project (they are the projects list); `change` runs apply a prompt to an existing project. */
export type JobKind = 'create' | 'change';

/** What happened after a successful run: commit and push of apps/<slug> (see pipeline.ts). */
export type PublishState = {
  status: 'pushed' | 'up-to-date' | 'failed' | 'off';
  at: number;
  sha?: string;
  branch?: string;
  repo?: string;
  error?: string;
};

export type JobSummary = {
  id: string;
  kind: JobKind;
  /** The project a change run belongs to; null for create runs. */
  parentId: string | null;
  agent: AgentKind;
  displayName: string;
  slug: string;
  projectDir: string;
  /** The request sent to the agent. Empty for runs created before prompts existed. */
  prompt: string;
  status: JobStatus;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  publish: PublishState | null;
};

export type JobDetail = JobSummary & { projectExists: boolean; insideApps: boolean; logs: LogLine[] };
export type JobEvent = { type: 'log'; line: LogLine } | { type: 'status'; job: JobSummary };
export type RunLogger = (kind: LogKind, text: string) => void;

type Job = JobSummary & { listeners: Set<(event: JobEvent) => void>; child: ChildProcess | null; cancelRequested: boolean };

const JOBS_FILE = path.join(DATA_DIR, 'projects.json');
const LOG_DIR = path.join(DATA_DIR, 'logs');
const BUILT_PARTS = ['server', 'ui', 'website', 'marketing', 'docs'];
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const jobs = new Map<string, Job>();

function summary(job: Job): JobSummary {
  const { listeners: _listeners, child: _child, cancelRequested: _cancel, ...rest } = job;
  return rest;
}

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(JOBS_FILE, JSON.stringify([...jobs.values()].map(summary), null, 2), 'utf8');
}

function logFile(id: string): string {
  return path.join(LOG_DIR, `${id}.jsonl`);
}

/** Loads earlier runs; any run still marked running belonged to a previous portal process. */
export function loadJobs(): void {
  try {
    const stored = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8')) as Array<Partial<JobSummary> & Pick<JobSummary, 'id' | 'status'>>;
    for (const item of stored) {
      if (!JOB_ID.test(item.id)) continue;
      const status = item.status === 'running' ? 'failed' : item.status;
      const defaults = { kind: 'create' as const, parentId: null, prompt: '', publish: null, endedAt: null, exitCode: null };
      jobs.set(item.id, { ...defaults, ...(item as JobSummary), status, endedAt: item.endedAt ?? Date.now(), listeners: new Set(), child: null, cancelRequested: false });
    }
  } catch {
    // No earlier runs.
  }
}

function getJob(id: string): Job {
  const job = JOB_ID.test(id) ? jobs.get(id) : undefined;
  if (!job) throw new HttpError(404, 'Run not found');
  return job;
}

function readLogs(id: string): LogLine[] {
  try {
    return fs.readFileSync(logFile(id), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as LogLine);
  } catch {
    return [];
  }
}

function emit(job: Job, event: JobEvent): void {
  for (const listener of job.listeners) listener(event);
}

function addLog(job: Job, kind: LogKind, text: string): void {
  writeLine(job, { t: Date.now(), kind, text });
}

function writeLine(job: Job, line: LogLine): void {
  fs.appendFileSync(logFile(job.id), `${JSON.stringify(line)}\n`, 'utf8');
  emit(job, { type: 'log', line });
}

function finish(job: Job, status: JobStatus, exitCode: number | null): void {
  if (job.status !== 'running') return;
  Object.assign(job, { status, exitCode, endedAt: Date.now(), child: null });
  persist();
  emit(job, { type: 'status', job: summary(job) });
}

function detail(job: Job, logs: LogLine[] = []): JobDetail {
  return { ...summary(job), projectExists: fs.existsSync(job.projectDir), insideApps: isDeletableProjectDir(job.projectDir), logs };
}

const APP_SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** The app's display name: the first `# ` heading of app.md, or the folder name. */
function appTitle(projectDir: string, slug: string): string {
  try {
    const heading = /^#\s+(.+)$/m.exec(fs.readFileSync(path.join(projectDir, 'app.md'), 'utf8'));
    return heading?.[1]?.trim() || slug;
  } catch {
    return slug;
  }
}

/**
 * Adds a project for every app in apps/ that no portal run made, for example an app built with /create-app on a laptop
 * and pushed. Only folders with app.md count, and `_`-prefixed folders are skipped. Runs at startup, after the
 * repository is updated; a project removed in the portal comes back at the next start while its folder exists.
 */
export function importExistingApps(): JobSummary[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(APPS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }
  const creates = [...jobs.values()].filter((job) => job.kind === 'create');
  const knownDirs = new Set(creates.map((job) => path.resolve(job.projectDir)));
  const knownSlugs = new Set(creates.map((job) => job.slug));
  const imported: JobSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !APP_SLUG.test(entry.name) || knownSlugs.has(entry.name)) continue;
    const projectDir = path.join(APPS_DIR, entry.name);
    if (knownDirs.has(path.resolve(projectDir)) || !fs.existsSync(path.join(projectDir, 'app.md'))) continue;
    const at = Math.round(fs.statSync(projectDir).mtimeMs);
    const job: Job = {
      id: randomUUID(), kind: 'create', parentId: null, agent: 'claude', displayName: appTitle(projectDir, entry.name), slug: entry.name,
      projectDir, prompt: '', status: 'succeeded', startedAt: at, endedAt: at, exitCode: 0, publish: null,
      listeners: new Set(), child: null, cancelRequested: false,
    };
    jobs.set(job.id, job);
    fs.mkdirSync(LOG_DIR, { recursive: true });
    addLog(job, 'info', `Imported ${projectDir}. It was built outside the portal, so its build log is not here.`);
    imported.push(summary(job));
  }
  if (imported.length > 0) persist();
  return imported;
}

/** Projects: one per create run, newest first. Change runs are listed per project with listRuns. */
export function listJobs(): JobDetail[] {
  return [...jobs.values()].filter((job) => job.kind === 'create').sort((a, b) => b.startedAt - a.startedAt).map((job) => detail(job));
}

/** A project's runs, newest first: its change runs and the create run that made it. */
export function listRuns(projectId: string): JobDetail[] {
  const project = getJob(projectId);
  return [...jobs.values()].filter((job) => job.id === project.id || job.parentId === project.id).sort((a, b) => b.startedAt - a.startedAt).map((job) => detail(job));
}

export function runningCount(): number {
  return [...jobs.values()].filter((job) => job.status === 'running').length;
}

export function jobDetail(id: string): JobDetail {
  const job = getJob(id);
  return detail(job, readLogs(id));
}

export function subscribe(id: string, listener: (event: JobEvent) => void): () => void {
  const job = getJob(id);
  job.listeners.add(listener);
  return () => job.listeners.delete(listener);
}

export type StartJobInput = {
  id?: string;
  kind: JobKind;
  parentId?: string | null;
  agent: AgentKind;
  displayName: string;
  slug: string;
  projectDir: string;
  command: AgentCommand;
  prompt: string;
  /** Shown in the first log line, for example "/create-app Pet Care". */
  label: string;
  /** Runs after the agent succeeds (commit, push, sync). The run stays "running" until it finishes. */
  afterSuccess?: (log: RunLogger) => Promise<PublishState | null>;
};

/**
 * A folder the user prepared for create-app (skills/create-app/README.md): it has app.md and nothing built yet. Projects are created
 * in place in such a folder; any other existing folder is refused so a build never overwrites an app.
 */
export function isPreparedAppFolder(projectDir: string): boolean {
  if (!fs.existsSync(path.join(projectDir, 'app.md'))) return false;
  return !BUILT_PARTS.some((part) => fs.existsSync(path.join(projectDir, part)));
}

export function startJob(input: StartJobInput): JobSummary {
  const { projectDir } = input;
  if (input.kind === 'create' && fs.existsSync(projectDir) && !isPreparedAppFolder(projectDir)) {
    throw new HttpError(409, `${projectDir} already exists. Choose another name, or keep only app.md, notes and resource/ in it.`);
  }
  if (input.kind === 'change' && !fs.existsSync(projectDir)) throw new HttpError(409, `${projectDir} does not exist`);
  if ([...jobs.values()].some((job) => job.status === 'running' && job.projectDir === projectDir)) {
    throw new HttpError(409, 'A run for this project is already in progress');
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  const job: Job = {
    id: input.id ?? randomUUID(), kind: input.kind, parentId: input.parentId ?? null, agent: input.agent, displayName: input.displayName,
    slug: input.slug, projectDir, prompt: input.prompt, status: 'running', startedAt: Date.now(), endedAt: null, exitCode: null, publish: null,
    listeners: new Set(), child: null, cancelRequested: false,
  };
  if (!JOB_ID.test(job.id) || jobs.has(job.id)) throw new HttpError(400, 'Invalid run ID');
  jobs.set(job.id, job);
  persist();
  addLog(job, 'info', `Running ${input.agent} in ${input.command.cwd}: ${input.label}`);

  const child = spawn(input.command.command, input.command.args, { cwd: input.command.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  job.child = child;

  createInterface({ input: child.stdout }).on('line', (line) => {
    if (input.agent === 'claude') parseClaudeLine(line).forEach((parsed) => writeLine(job, parsed));
    else if (line.trim()) addLog(job, 'text', line);
  });
  createInterface({ input: child.stderr }).on('line', (line) => {
    if (line.trim()) addLog(job, input.agent === 'claude' ? 'error' : 'text', line);
  });

  child.on('error', (error) => {
    addLog(job, 'error', `Could not start ${input.agent}: ${error.message}`);
    finish(job, 'failed', null);
  });
  child.on('close', (code) => {
    job.child = null;
    if (job.cancelRequested) {
      addLog(job, 'info', 'Run cancelled');
      finish(job, 'cancelled', code);
    } else if (code === 0 && fs.existsSync(projectDir)) {
      addLog(job, 'result', input.kind === 'create' ? `Project created at ${projectDir}` : `Change applied in ${projectDir}`);
      if (!input.afterSuccess) {
        finish(job, 'succeeded', code);
        return;
      }
      void input.afterSuccess((kind, text) => addLog(job, kind, text))
        .then((publish) => {
          job.publish = publish;
        })
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : 'unknown error';
          addLog(job, 'error', `Publish failed: ${message}`);
          job.publish = { status: 'failed', at: Date.now(), error: message };
        })
        .finally(() => finish(job, 'succeeded', code));
    } else {
      const missing = input.kind === 'create' ? `The agent finished but ${projectDir} was not created. Read the log above for questions or errors.` : `The agent finished but ${projectDir} is missing.`;
      addLog(job, 'error', code === 0 ? missing : `The agent exited with code ${code}`);
      finish(job, 'failed', code);
    }
  });

  return summary(job);
}

/** Publishes a finished run again (for example, after fixing a push error) and records the result on the run. */
export async function recordPublish(id: string, task: (log: RunLogger) => Promise<PublishState>): Promise<PublishState> {
  const job = getJob(id);
  if (job.status !== 'succeeded') throw new HttpError(409, job.status === 'running' ? 'Wait for the run to finish' : 'Only successful runs can be published');
  const publish = await task((kind, text) => addLog(job, kind, text));
  job.publish = publish;
  persist();
  emit(job, { type: 'status', job: summary(job) });
  return publish;
}

/** True only for a direct child folder of apps/, after resolving symbolic links and junctions. */
export function isDeletableProjectDir(projectDir: string): boolean {
  try {
    const appsReal = fs.realpathSync(APPS_DIR);
    const real = fs.realpathSync(projectDir);
    return path.dirname(real) === appsReal && path.basename(real) !== '';
  } catch {
    return false;
  }
}

/**
 * Removes a project from the portal (its runs, logs and list entry). With `deleteFolder`, also deletes the project
 * folder, which is allowed only for folders directly inside apps/.
 */
export async function deleteJob(id: string, deleteFolder: boolean): Promise<{ removed: true; folderDeleted: boolean }> {
  const job = getJob(id);
  const runs = [...jobs.values()].filter((run) => run.id === job.id || run.parentId === job.id);
  if (runs.some((run) => run.status === 'running')) throw new HttpError(409, 'Cancel the run before deleting the project');
  let folderDeleted = false;
  if (deleteFolder && fs.existsSync(job.projectDir)) {
    if (!isDeletableProjectDir(job.projectDir)) {
      throw new HttpError(403, `Only folders inside ${APPS_DIR} can be deleted from the portal. Remove ${job.projectDir} manually, or remove the project from the list only.`);
    }
    await fs.promises.rm(job.projectDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }).catch((error: unknown) => {
      throw new HttpError(500, `Could not delete ${job.projectDir}: ${error instanceof Error ? error.message : 'unknown error'}. Close programs using its files and try again.`);
    });
    folderDeleted = true;
  }
  for (const run of runs) {
    fs.rmSync(logFile(run.id), { force: true });
    fs.rmSync(path.join(BRIEF_DIR, `${run.id}.md`), { force: true });
    jobs.delete(run.id);
  }
  persist();
  return { removed: true, folderDeleted };
}

export function cancelJob(id: string): JobSummary {
  const job = getJob(id);
  if (job.status !== 'running' || !job.child?.pid) throw new HttpError(409, job.status === 'running' ? 'The agent has finished; the app is being published' : 'This run is not in progress');
  job.cancelRequested = true;
  if (process.platform === 'win32') {
    spawn(path.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', 'taskkill.exe'), ['/pid', String(job.child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    job.child.kill('SIGTERM');
  }
  return summary(job);
}
