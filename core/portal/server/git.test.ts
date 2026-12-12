import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { nestedGitDirs, parseGithubRepo, sensitivePaths } from './git.ts';

test('secret-looking files are blocked from publishing, .env.example is allowed', () => {
  const blocked = sensitivePaths([
    'apps/pet-care/server/.env',
    'apps/pet-care/server/.env.staging',
    'apps/pet-care/server/.env.example',
    'apps/pet-care/ui/.secrets/asc.p8',
    'apps/pet-care/ui/release.keystore',
    'apps/pet-care/AuthKey_ABC123.p8',
    'apps/pet-care/server/google-service-account.json',
    'apps/pet-care/ui/app.json',
    'apps/pet-care/server/src/env.ts',
    'apps/pet-care/.envrc.md',
  ]);
  assert.deepEqual(blocked, [
    'apps/pet-care/server/.env',
    'apps/pet-care/server/.env.staging',
    'apps/pet-care/ui/.secrets/asc.p8',
    'apps/pet-care/ui/release.keystore',
    'apps/pet-care/AuthKey_ABC123.p8',
    'apps/pet-care/server/google-service-account.json',
  ]);
});

test('GitHub remotes are parsed to owner/repository', () => {
  assert.equal(parseGithubRepo('https://github.com/acme/app-one.git\n'), 'acme/app-one');
  assert.equal(parseGithubRepo('https://github.com/acme/app-one'), 'acme/app-one');
  assert.equal(parseGithubRepo('git@github.com:acme/app.one.git'), 'acme/app.one');
  assert.equal(parseGithubRepo('https://gitlab.com/acme/app-one.git'), null);
});

test('nested Git folders inside an app are found, node_modules is skipped', () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-git-'));
  try {
    fs.mkdirSync(path.join(app, 'website', '.git'), { recursive: true });
    fs.mkdirSync(path.join(app, 'ui', 'node_modules', 'pkg', '.git'), { recursive: true });
    fs.mkdirSync(path.join(app, 'server', 'src'), { recursive: true });
    assert.deepEqual(nestedGitDirs(app), [path.join(app, 'website', '.git')]);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});
