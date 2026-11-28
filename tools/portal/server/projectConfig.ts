import { existsSync } from 'node:fs';
import path from 'node:path';
import { getDb } from './db.ts';
import { jobDetail, type JobSummary } from './jobs.ts';

// Apps have no workflows of their own: the repository's .github/workflows/apps-*.yml check and release every app.
const PROJECT_FOLDERS = ['website', 'ui', 'server', 'marketing', 'docs'] as const;

export type ProjectConfig = {
  project: JobSummary & { projectExists: boolean; insideApps: boolean };
  folders: Array<{ name: string; path: string; exists: boolean }>;
};

/** The project record and which scaffold folders exist. Integrations and releases have their own endpoints. */
export function getProjectConfig(id: string): ProjectConfig {
  const { logs: _logs, ...project } = jobDetail(id);
  return {
    project,
    folders: PROJECT_FOLDERS.map((name) => {
      const folder = path.join(project.projectDir, ...name.split('/'));
      return { name, path: folder, exists: existsSync(folder) };
    }),
  };
}

/** Deletes stored release settings and history when a project is deleted. */
export async function removeProjectConfig(id: string): Promise<void> {
  await getDb().collection<{ _id: string }>('projectConfigs').deleteOne({ _id: id });
}
