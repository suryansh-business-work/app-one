import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT, SKILL_DIR } from './config.ts';
import { HttpError } from './validate.ts';

export type AgentKind = 'claude' | 'codex';
export type ClaudePermissionMode = 'auto' | 'acceptEdits' | 'bypassPermissions';
export type AgentCommand = { command: string; args: string[]; cwd: string };

const EXE = process.platform === 'win32' ? '.exe' : '';

function safeReaddir(directory: string): string[] {
  try {
    return fs.readdirSync(directory);
  } catch {
    return [];
  }
}

export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function fromPath(name: AgentKind): string | null {
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!directory) continue;
    const candidate = path.join(directory, name + EXE);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const EXTENSIONS: Record<AgentKind, { pattern: RegExp; binaries: (directory: string) => string[] }> = {
  claude: {
    pattern: /^anthropic\.claude-code-(\d+(?:\.\d+)*)/,
    binaries: (directory) => [path.join(directory, 'resources', 'native-binary', `claude${EXE}`)],
  },
  codex: {
    pattern: /^openai\.chatgpt-(\d+(?:\.\d+)*)/,
    binaries: (directory) => {
      const binDirectory = path.join(directory, 'bin');
      return safeReaddir(binDirectory).map((platform) => path.join(binDirectory, platform, `codex${EXE}`));
    },
  },
};

/** Finds the newest CLI bundled with the VS Code extension of each agent. */
function fromVsCodeExtensions(kind: AgentKind): string | null {
  const extensionsRoot = path.join(os.homedir(), '.vscode', 'extensions');
  const found: Array<{ version: string; binary: string }> = [];
  for (const entry of safeReaddir(extensionsRoot)) {
    const version = EXTENSIONS[kind].pattern.exec(entry)?.[1];
    if (!version) continue;
    for (const binary of EXTENSIONS[kind].binaries(path.join(extensionsRoot, entry))) {
      if (fs.existsSync(binary)) found.push({ version, binary });
    }
  }
  found.sort((a, b) => compareVersions(b.version, a.version));
  return found[0]?.binary ?? null;
}

export function findAgentBinary(kind: AgentKind, override: string): string | null {
  if (override) return fs.existsSync(override) ? override : null;
  return fromPath(kind) ?? fromVsCodeExtensions(kind);
}

export function skillLinkPath(kind: AgentKind): string {
  return path.join(os.homedir(), kind === 'claude' ? '.claude' : '.codex', 'skills', 'create-app');
}

export function isSkillLinked(kind: AgentKind): boolean {
  return fs.existsSync(path.join(skillLinkPath(kind), 'SKILL.md'));
}

/** Links the create-app skill into the agent's user skill folder with a junction (no admin rights needed). */
export function linkSkill(kind: AgentKind): void {
  if (isSkillLinked(kind)) return;
  const linkPath = skillLinkPath(kind);
  if (fs.existsSync(linkPath)) {
    throw new HttpError(409, `${linkPath} exists but does not contain SKILL.md. Remove or rename it, then try again.`);
  }
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  fs.symlinkSync(SKILL_DIR, linkPath, 'junction');
}

export function buildAgentCommand(
  kind: AgentKind,
  binary: string,
  displayName: string,
  parentDir: string,
  permissionMode: ClaudePermissionMode,
  details = '',
): AgentCommand {
  // details carries validated identifiers only (bundle ID, package, Slack channel), never free text.
  const prompt = details ? `${displayName} (${details})` : displayName;
  if (kind === 'claude') {
    return {
      command: binary,
      args: ['-p', `/create-app ${prompt}`, '--permission-mode', permissionMode, '--output-format', 'stream-json', '--verbose', '--add-dir', REPO_ROOT],
      cwd: parentDir,
    };
  }
  return {
    command: binary,
    args: [
      'exec', '--sandbox', 'workspace-write', '-c', 'sandbox_workspace_write.network_access=true',
      '--skip-git-repo-check', '--add-dir', REPO_ROOT, '-C', parentDir, `$create-app ${prompt}`,
    ],
    cwd: parentDir,
  };
}
