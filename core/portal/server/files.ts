import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT } from './config.ts';
import { HttpError, toStandardFileName } from './validate.ts';

const EDITABLE_EXTENSIONS = new Set(['.md', '.yml', '.yaml', '.json']);
const SKIPPED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'output', '.remotion', 'target']);
const SKIPPED_FILES = new Set(['package-lock.json']);
// The portal itself, the dashapp.cloud service and generated apps are not standards files.
const EXCLUDED_PREFIXES = [path.join('core', 'portal'), path.join('core', 'dashapp'), 'apps'];
const BOM = '﻿';

export type FileEntry = { path: string; group: string; title: string; mtimeMs: number };
export type FileContent = { path: string; absolutePath: string; content: string; hash: string };

const repoRealPath = realpathSync(REPO_ROOT);

function isInside(base: string, target: string): boolean {
  const relative = path.relative(base, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function toPosix(relative: string): string {
  return relative.split(path.sep).join('/');
}

function isExcluded(relative: string): boolean {
  if (EXCLUDED_PREFIXES.some((prefix) => relative === prefix || relative.startsWith(prefix + path.sep))) return true;
  return relative.split(path.sep).some((part) => SKIPPED_DIRS.has(part));
}

export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Resolves a repository-relative path, allowing only editable files inside the repository. */
export function resolveEditable(relativePath: unknown): { absolute: string; relative: string } {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.length > 400 || relativePath.includes('\0')) {
    throw new HttpError(400, 'Invalid file path');
  }
  const absolute = path.resolve(REPO_ROOT, relativePath);
  const relative = path.relative(REPO_ROOT, absolute);
  const extension = path.extname(absolute).toLowerCase();
  if (!isInside(REPO_ROOT, absolute) || isExcluded(relative) || !EDITABLE_EXTENSIONS.has(extension) || SKIPPED_FILES.has(path.basename(absolute))) {
    throw new HttpError(403, 'This file cannot be opened from the portal');
  }
  return { absolute, relative: toPosix(relative) };
}

/** Rejects paths that escape the repository through symbolic links or junctions. */
async function assertRealPathInside(absolute: string): Promise<void> {
  let real: string;
  try {
    real = await fs.realpath(absolute);
  } catch {
    // A new file: check its folder instead. A missing folder means there is no such file (for example an old link).
    const folder = await fs.realpath(path.dirname(absolute)).catch(() => {
      throw new HttpError(404, 'File not found');
    });
    real = path.join(folder, path.basename(absolute));
  }
  if (!isInside(repoRealPath, real)) throw new HttpError(403, 'This file is outside the standards repository');
}

function groupOf(relative: string): string {
  if (relative.startsWith('standards/')) return 'Standards';
  if (relative.startsWith('skills/create-app/')) return 'Create-app skill';
  if (relative.startsWith('skills/update-app/')) return 'Update-app skill';
  if (relative.startsWith('.github/')) return 'Workflows';
  return relative.includes('/') ? 'Shared code' : 'Root';
}

function titleOf(content: string, relative: string): string {
  const heading = /^# ([^\n]+)/m.exec(content.replace(BOM, ''));
  return heading?.[1]?.trim() ?? path.posix.basename(relative);
}

export async function listEditableFiles(): Promise<FileEntry[]> {
  async function walk(directory: string): Promise<FileEntry[]> {
    // A folder may go away while this walks (another program's build output).
    const dirents = await fs.readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const nested = await Promise.all(
      dirents.map(async (dirent): Promise<FileEntry[]> => {
        const absolute = path.join(directory, dirent.name);
        const relative = path.relative(REPO_ROOT, absolute);
        if (isExcluded(relative)) return [];
        if (dirent.isDirectory()) return walk(absolute);
        if (!dirent.isFile() || !EDITABLE_EXTENSIONS.has(path.extname(dirent.name).toLowerCase()) || SKIPPED_FILES.has(dirent.name)) return [];
        const [content, stat] = await Promise.all([fs.readFile(absolute, 'utf8'), fs.stat(absolute)]);
        const posix = toPosix(relative);
        return [{ path: posix, group: groupOf(posix), title: titleOf(content, posix), mtimeMs: stat.mtimeMs }];
      }),
    );
    return nested.flat();
  }
  return (await walk(REPO_ROOT)).sort((a, b) => a.path.localeCompare(b.path));
}

export async function readEditable(relativePath: unknown): Promise<FileContent> {
  const { absolute, relative } = resolveEditable(relativePath);
  await assertRealPathInside(absolute);
  const raw = await fs.readFile(absolute, 'utf8').catch(() => {
    throw new HttpError(404, 'File not found');
  });
  const content = raw.startsWith(BOM) ? raw.slice(1) : raw;
  return { path: relative, absolutePath: absolute, content, hash: hashContent(content) };
}

/** Saves a file only if it has not changed since the caller read it. */
export async function writeEditable(relativePath: unknown, content: string, baseHash: string): Promise<FileContent> {
  const current = await readEditable(relativePath);
  if (current.hash !== baseHash) {
    throw new HttpError(409, 'This file changed after you opened it. Reload it and apply your edits again.');
  }
  if (current.path.endsWith('.json')) {
    try {
      JSON.parse(content);
    } catch (error) {
      throw new HttpError(400, `Invalid JSON: ${error instanceof Error ? error.message : 'parse error'}`);
    }
  }
  const raw = await fs.readFile(current.absolutePath, 'utf8');
  const output = raw.startsWith(BOM) ? BOM + content : content;
  const temporary = `${current.absolutePath}.${process.pid}.tmp`;
  await fs.writeFile(temporary, output, 'utf8');
  await fs.rename(temporary, current.absolutePath);
  return { ...current, content, hash: hashContent(content) };
}

export type StandardStat = { path: string; title: string; words: number; sections: number };

/** Word and section counts per standard, used by the dashboard coverage chart. */
export async function standardsStats(): Promise<StandardStat[]> {
  const files = (await listEditableFiles()).filter((file) => file.group === 'Standards');
  return Promise.all(
    files.map(async (file) => {
      const content = await fs.readFile(path.join(REPO_ROOT, file.path), 'utf8');
      return {
        path: file.path,
        title: file.title,
        words: content.split(/\s+/).filter(Boolean).length,
        sections: (content.match(/^##\s/gm) ?? []).length,
      };
    }),
  );
}

/** Creates standards/<NAME>.md and links it from agent.md. */
export async function createStandard(title: string): Promise<FileEntry> {
  const fileName = toStandardFileName(title);
  const relative = `standards/${fileName}.md`;
  const { absolute } = resolveEditable(relative);
  await assertRealPathInside(absolute);
  const body = `# ${title}\n\n## ${title}\n\n`;
  await fs.writeFile(absolute, body, { encoding: 'utf8', flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'EEXIST' ? new HttpError(409, `${relative} already exists`) : error;
  });
  const agentFile = path.join(REPO_ROOT, 'agent.md');
  const agent = await fs.readFile(agentFile, 'utf8');
  await fs.writeFile(agentFile, `${agent.trimEnd()}\n- [${title}](${relative})\n`, 'utf8');
  return { path: relative, group: 'Standards', title, mtimeMs: Date.now() };
}
