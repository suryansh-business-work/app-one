import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.PORTAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-jobs-'));
const { APPS_DIR, REPO_ROOT } = await import('./config.ts');
const { importExistingApps, isDeletableProjectDir, listJobs } = await import('./jobs.ts');

const child = path.join(APPS_DIR, `__delete-test-${process.pid}`);
fs.mkdirSync(path.join(child, 'nested'), { recursive: true });
const importable = path.join(APPS_DIR, `import-test-${process.pid}`);
const untitled = path.join(APPS_DIR, `import-untitled-${process.pid}`);
const notAnApp = path.join(APPS_DIR, `import-no-app-md-${process.pid}`);
const template = path.join(APPS_DIR, `_import-template-${process.pid}`);
for (const dir of [importable, untitled, notAnApp, template]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(importable, 'app.md'), '<!-- note -->\n# Import Test\n\nText.\n');
fs.writeFileSync(path.join(untitled, 'app.md'), 'No heading here.\n');
fs.writeFileSync(path.join(template, 'app.md'), '# Template\n');
after(() => {
  for (const dir of [child, importable, untitled, notAnApp, template]) fs.rmSync(dir, { recursive: true, force: true });
});

test('existing app folders are imported once as finished projects', () => {
  const imported = importExistingApps();
  const bySlug = new Map(imported.map((job) => [job.slug, job]));
  const job = bySlug.get(path.basename(importable));
  assert.ok(job, 'the folder with app.md is imported');
  assert.equal(job.displayName, 'Import Test');
  assert.equal(job.status, 'succeeded');
  assert.equal(job.kind, 'create');
  assert.equal(bySlug.get(path.basename(untitled))?.displayName, path.basename(untitled));
  assert.equal(bySlug.has(path.basename(notAnApp)), false, 'folders without app.md are not apps');
  assert.equal(bySlug.has(path.basename(template)), false, '_-prefixed folders are templates');
  assert.equal(bySlug.has(path.basename(child)), false);
  assert.ok(listJobs().some((listed) => listed.slug === path.basename(importable)));
  assert.equal(importExistingApps().length, 0, 'a second start imports nothing new');
});

test('only direct children of apps/ can be deleted', () => {
  assert.equal(isDeletableProjectDir(child), true);
  assert.equal(isDeletableProjectDir(APPS_DIR), false);
  assert.equal(isDeletableProjectDir(REPO_ROOT), false);
  assert.equal(isDeletableProjectDir(path.join(child, 'nested')), false);
  assert.equal(isDeletableProjectDir(path.join(APPS_DIR, '..', 'standards')), false);
  assert.equal(isDeletableProjectDir(path.join(APPS_DIR, 'does-not-exist')), false);
  assert.equal(isDeletableProjectDir(os.homedir()), false);
});
