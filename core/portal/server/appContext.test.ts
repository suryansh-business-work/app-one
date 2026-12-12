import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { formatContext } from './appContext.ts';
import { writeEnvFile } from './appEnv.ts';
import { getDef, runtimeFields } from './catalog/index.ts';
import { isPreparedAppFolder } from './jobs.ts';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'app-context-'));

test('MongoDB is required in every app; SSH values are deployment-only and never runtime variables', () => {
  const mongodb = getDef('mongodb');
  assert.ok(mongodb?.requiredBy);
  assert.deepEqual(runtimeFields(mongodb).map((field) => field.envVar), ['MONGODB_URI', 'MONGODB_DB_NAME']);
  const ssh = getDef('ssh');
  assert.ok(ssh);
  assert.ok(ssh.fields.every((field) => field.deployOnly));
  assert.deepEqual(runtimeFields(ssh), []);
});

test('local .env files leave out deployment-only values', async () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'server'));
  const result = await writeEnvFile(dir, {
    environment: 'staging',
    variables: { APP_ENV: 'staging', DEPLOY_SSH_HOST: '203.0.113.10' },
    secrets: { MONGODB_URI: 'mongodb://db/app', DEPLOY_SSH_KEY: 'key' },
    missing: [],
  });
  const written = fs.readFileSync(result.path, 'utf8');
  assert.match(written, /^APP_ENV=staging$/m);
  assert.match(written, /^MONGODB_URI=mongodb:\/\/db\/app$/m);
  assert.doesNotMatch(written, /DEPLOY_SSH/);
  assert.equal(result.count, 2);
  assert.match(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^\.env\*$/m);
});

test('a folder with app.md and nothing built is a prepared app folder', () => {
  const dir = tempDir();
  assert.equal(isPreparedAppFolder(dir), false, 'no app.md');
  fs.writeFileSync(path.join(dir, 'app.md'), '# Test app');
  fs.mkdirSync(path.join(dir, 'resource'));
  assert.equal(isPreparedAppFolder(dir), true);
  fs.mkdirSync(path.join(dir, 'server'));
  assert.equal(isPreparedAppFolder(dir), false, 'already built');
});

test('the context report lists variable names and missing values, never secret values', () => {
  const report = formatContext({
    folder: 'test-app', projectDir: '/apps/test-app', projectId: null, integrations: ['postal', 'mongodb', 'ssh', 'google-maps'],
    env: { environment: 'staging', variables: { APP_ENV: 'staging' }, secrets: { MONGODB_URI: 'mongodb://user:hunter2@db/app' }, missing: [{ integration: 'Postal (email)', field: 'Server API key' }] },
  });
  assert.match(report, /- mongodb \(MongoDB \(app database\)\): MONGODB_URI MONGODB_DB_NAME/);
  assert.match(report, /- ssh \(Server \(SSH deploy\)\): deployment only/);
  assert.match(report, /GOOGLE_MAPS_\w+\+EXPO_PUBLIC_GOOGLE_MAPS_/);
  assert.match(report, /Deployment over SSH: enabled/);
  assert.match(report, /Missing values: Postal \(email\) → Server API key/);
  assert.match(report, /Portal project: none yet/);
  assert.doesNotMatch(report, /hunter2/);
});
