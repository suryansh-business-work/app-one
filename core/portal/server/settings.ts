import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { DATA_DIR } from './config.ts';

export const settingsSchema = z.object({
  defaultAgent: z.enum(['claude', 'codex']),
  claudePermissionMode: z.enum(['auto', 'acceptEdits', 'bypassPermissions']),
  claudeBinary: z.string().trim().max(400),
  codexBinary: z.string().trim().max(400),
  /** After a successful run, commit and push apps/<slug> and sync its GitHub environments (CI then sends test builds). */
  autoPublish: z.boolean(),
});

export type Settings = z.infer<typeof settingsSchema>;

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

export const DEFAULT_SETTINGS: Settings = {
  defaultAgent: 'claude',
  claudePermissionMode: 'auto',
  claudeBinary: '',
  codexBinary: '',
  autoPublish: true,
};

export async function readSettings(): Promise<Settings> {
  try {
    const stored: unknown = JSON.parse(await fs.readFile(SETTINGS_FILE, 'utf8'));
    const parsed = settingsSchema.partial().safeParse(stored);
    return { ...DEFAULT_SETTINGS, ...(parsed.success ? parsed.data : {}) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function writeSettings(settings: Settings): Promise<Settings> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  return settings;
}
