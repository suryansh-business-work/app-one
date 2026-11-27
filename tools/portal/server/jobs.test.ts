import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.PORTAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-jobs-'));
const { APPS_DIR, REPO_ROOT } = await import('./config.ts');
const { isDeletableProjectDir } = await import('./jobs.ts');

const child = path.join(APPS_DIR, `__delete-test-${process.pid}`);
fs.mkdirSync(path.join(child, 'nested'), { recursive: true });
after(() => fs.rmSync(child, { recursive: true, force: true }));

test('only direct children of apps/ can be deleted', () => {
  assert.equal(isDeletableProjectDir(child), true);
  assert.equal(isDeletableProjectDir(APPS_DIR), false);
  assert.equal(isDeletableProjectDir(REPO_ROOT), false);
  assert.equal(isDeletableProjectDir(path.join(child, 'nested')), false);
  assert.equal(isDeletableProjectDir(path.join(APPS_DIR, '..', 'standards')), false);
  assert.equal(isDeletableProjectDir(path.join(APPS_DIR, 'does-not-exist')), false);
  assert.equal(isDeletableProjectDir(os.homedir()), false);
});
