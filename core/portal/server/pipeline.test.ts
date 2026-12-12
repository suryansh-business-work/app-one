import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.PORTAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-pipeline-'));
after(() => fs.rmSync(process.env.PORTAL_DATA_DIR ?? '', { recursive: true, force: true }));
const { REPO_ROOT } = await import('./config.ts');
const { buildAgentCommand } = await import('./agents.ts');
const { briefDirs, commitMessage, writeBrief } = await import('./pipeline.ts');

test('commit messages are Conventional Commits scoped to the app', () => {
  assert.equal(commitMessage('pet-care', 'create', 'Pet Care', ''), 'feat(pet-care): create Pet Care');
  assert.match(commitMessage('pet-care', 'create', 'Pet Care', 'Book vet visits'), /^feat\(pet-care\): create Pet Care\n\nRequest:\nBook vet visits$/);
  const change = commitMessage('pet-care', 'change', 'Pet Care', '\n  Add a booking calendar\nwith reminders');
  assert.equal(change.split('\n')[0], 'feat(pet-care): add a booking calendar');
  const long = commitMessage('pet-care', 'change', 'Pet Care', 'A'.repeat(100));
  assert.ok((long.split('\n')[0] ?? '').length <= 'feat(pet-care): '.length + 60);
});

test('the request is written to a brief file, never put on the command line', () => {
  const prompt = 'Build a "quoted" app; with $vars & newlines\nsecond line';
  const brief = writeBrief('11111111-2222-4333-8444-555555555555', { displayName: 'Pet Care', kind: 'create', prompt });
  assert.ok(fs.readFileSync(brief, 'utf8').includes(prompt));
  const command = buildAgentCommand('claude', 'claude.exe', { skill: 'create-app', args: `Pet Care (brief ${brief})` }, REPO_ROOT, 'auto', briefDirs());
  assert.ok(command.args.every((arg) => !arg.includes('quoted')));
  assert.equal(command.args[1], `/create-app Pet Care (brief ${brief})`);
  // The test data folder is outside the repository, so the agent is given access to it.
  assert.ok(command.args.includes(path.dirname(brief)));
  const codex = buildAgentCommand('codex', 'codex.exe', { skill: 'update-app', args: 'pet-care (brief x.md)' }, REPO_ROOT, 'auto');
  assert.equal(codex.args.at(-1), '$update-app pet-care (brief x.md)');
});
