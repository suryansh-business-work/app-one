import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { AgentCommand, AgentKind } from './agents.ts';
import { APPS_DIR, DATA_DIR } from './config.ts';
import { parseClaudeLine, type LogKind, type LogLine } from './logParser.ts';
import { HttpError } from './validate.ts';

export type JobStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';

export type JobSummary = {
  id: string;
  agent: AgentKind;
  displayName: string;
  slug: string;
  projectDir: string;
  status: JobStatus;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
};

export type JobDetail = JobSummary & { projectExists: boolean; insideApps: boolean; logs: LogLine[] };
export type JobEvent = { type: 'log'; line: LogLine } | { type: 'status'; job: JobSummary };

type Job = JobSummary & { listeners: Set<(event: JobEvent) => void>; child: ChildProcess | null; cancelRequested: boolean };

const JOBS_FILE = path.join(DATA_DIR, 'projects.json');
const LOG_DIR = path.join(DATA_DIR, 'logs');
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
    const stored = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8')) as JobSummary[];
    for (const item of stored) {
      if (!JOB_ID.test(item.id)) continue;
      const status = item.status === 'running' ? 'failed' : item.status;
      jobs.set(item.id, { ...item, status, endedAt: item.endedAt ?? Date.now(), listeners: new Set(), child: null, cancelRequested: false });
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

export function listJobs(): JobDetail[] {
  return [...jobs.values()]
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((job) => ({ ...summary(job), projectExists: fs.existsSync(job.projectDir), insideApps: isDeletableProjectDir(job.projectDir), logs: [] }));
}

export function jobDetail(id: string): JobDetail {
  const job = getJob(id);
  return { ...summary(job), projectExists: fs.existsSync(job.projectDir), insideApps: isDeletableProjectDir(job.projectDir), logs: readLogs(id) };
}

export function subscribe(id: string, listener: (event: JobEvent) => void): () => void {
  const job = getJob(id);
  job.listeners.add(listener);
  return () => job.listeners.delete(listener);
}

export function startJob(input: { agent: AgentKind; displayName: string; slug: string; command: AgentCommand }): JobSummary {
  const projectDir = path.join(input.command.cwd, input.slug);
  if (fs.existsSync(projectDir)) throw new HttpError(409, `${projectDir} already exists. Choose another name or folder.`);
  if ([...jobs.values()].some((job) => job.status === 'running' && job.projectDir === projectDir)) {
    throw new HttpError(409, 'A run for this project is already in progress');
  }

  fs.mkdirSync(LOG_DIR, { recursive: true });
  const job: Job = {
    id: randomUUID(), agent: input.agent, displayName: input.displayName, slug: input.slug, projectDir,
    status: 'running', startedAt: Date.now(), endedAt: null, exitCode: null,
    listeners: new Set(), child: null, cancelRequested: false,
  };
  jobs.set(job.id, job);
  persist();
  addLog(job, 'info', `Running ${input.agent} in ${input.command.cwd}: ${input.agent === 'claude' ? '/' : '$'}create-app ${input.displayName}`);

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
    if (job.cancelRequested) {
      addLog(job, 'info', 'Run cancelled');
      finish(job, 'cancelled', code);
    } else if (code === 0 && fs.existsSync(projectDir)) {
      addLog(job, 'result', `Project created at ${projectDir}`);
      finish(job, 'succeeded', code);
    } else {
      addLog(job, 'error', code === 0 ? `The agent finished but ${projectDir} was not created. Read the log above for questions or errors.` : `The agent exited with code ${code}`);
      finish(job, 'failed', code);
    }
  });

  return summary(job);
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
 * Removes a project from the portal (its run log and list entry). With `deleteFolder`, also deletes the project folder,
 * which is allowed only for folders directly inside apps/.
 */
export async function deleteJob(id: string, deleteFolder: boolean): Promise<{ removed: true; folderDeleted: boolean }> {
  const job = getJob(id);
  if (job.status === 'running') throw new HttpError(409, 'Cancel the run before deleting the project');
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
  fs.rmSync(logFile(id), { force: true });
  jobs.delete(id);
  persist();
  return { removed: true, folderDeleted };
}

export function cancelJob(id: string): JobSummary {
  const job = getJob(id);
  if (job.status !== 'running' || !job.child?.pid) throw new HttpError(409, 'This run is not in progress');
  job.cancelRequested = true;
  if (process.platform === 'win32') {
    spawn(path.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', 'taskkill.exe'), ['/pid', String(job.child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    job.child.kill('SIGTERM');
  }
  return summary(job);
}
