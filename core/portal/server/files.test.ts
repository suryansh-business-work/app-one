import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listEditableFiles, readEditable, resolveEditable } from './files.ts';
import { HttpError } from './validate.ts';

test('resolveEditable allows markdown and workflow files inside the repository', () => {
  assert.equal(resolveEditable('agent.md').relative, 'agent.md');
  assert.equal(resolveEditable('standards/GRAPHQL.md').relative, 'standards/GRAPHQL.md');
  assert.equal(resolveEditable('skills/create-app/workflows/ios.yml').relative, 'skills/create-app/workflows/ios.yml');
});

test('resolveEditable rejects traversal, other file types and excluded folders', () => {
  for (const bad of [
    '../outside.md', '..\\outside.md', 'C:/Windows/win.ini', '/etc/passwd', 'standards/../../x.md',
    'core/react-remotion/render.mjs', 'core/react-remotion/package-lock.json',
    'core/portal/package.json', 'core/react-remotion/node_modules/x/README.md', '', 'a\0.md',
  ]) {
    assert.throws(() => resolveEditable(bad), HttpError, bad);
  }
});

test('listEditableFiles groups standards and skips the portal itself', async () => {
  const files = await listEditableFiles();
  assert.ok(files.some((file) => file.path === 'standards/GRAPHQL.md' && file.group === 'Standards' && file.title === 'GraphQL'));
  assert.ok(files.some((file) => file.path === 'skills/create-app/SKILL.md' && file.group === 'Create-app skill'));
  assert.ok(!files.some((file) => file.path.startsWith('core/portal/') || file.path.startsWith('core/dashapp/')));
  assert.ok(files.some((file) => file.path === 'skills/update-app/SKILL.md' && file.group === 'Update-app skill'));
});

test('readEditable strips the byte order mark and returns a content hash', async () => {
  const file = await readEditable('agent.md');
  assert.ok(!file.content.startsWith('\uFEFF'));
  assert.match(file.hash, /^[0-9a-f]{64}$/);
});
