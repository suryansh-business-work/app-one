import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClaudeLine } from './logParser.ts';

const now = 1;

test('parses assistant text and tool calls', () => {
  const line = JSON.stringify({
    type: 'assistant',
    message: { content: [{ type: 'text', text: ' Creating folders ' }, { type: 'tool_use', name: 'Bash', input: { command: 'npm ci' } }] },
  });
  assert.deepEqual(parseClaudeLine(line, now), [
    { t: now, kind: 'text', text: 'Creating folders' },
    { t: now, kind: 'tool', text: 'Bash: npm ci' },
  ]);
});

test('reports failed tool results and the final result', () => {
  const failed = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', is_error: true, content: 'denied' }] } });
  assert.deepEqual(parseClaudeLine(failed, now), [{ t: now, kind: 'error', text: 'denied' }]);

  const result = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done', total_cost_usd: 1.234 });
  assert.deepEqual(parseClaudeLine(result, now), [{ t: now, kind: 'result', text: 'Done (cost: $1.23)' }]);
});

test('passes through plain text and ignores unknown events', () => {
  assert.deepEqual(parseClaudeLine('plain output', now), [{ t: now, kind: 'text', text: 'plain output' }]);
  assert.deepEqual(parseClaudeLine(JSON.stringify({ type: 'stream_event' }), now), []);
  assert.deepEqual(parseClaudeLine('   ', now), []);
});
