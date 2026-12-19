// The pull request of a branch and its one comment, through the `gh` CLI.
import { execFileSync } from 'node:child_process';
import { emptyState, parseState, render } from './comment.mjs';

export const run = (cmd, args, input) => execFileSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 1 << 28 }).trim();

/** The open pull request of `branch`, or null. */
export function pullRequest(branch) {
  return JSON.parse(run('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--limit', '1', '--json', 'number,baseRefName,headRefOid']))[0] ?? null;
}

export function readComment(pr) {
  const lines = run('gh', ['api', `repos/{owner}/{repo}/issues/${pr}/comments?per_page=100`, '--paginate', '--jq', '.[] | {id, body} | @json']).split('\n').filter(Boolean);
  for (const c of lines.map((l) => JSON.parse(l))) {
    const state = parseState(c.body);
    if (state) return { id: c.id, state };
  }
  return { id: null, state: emptyState() };
}

export function writeComment(pr, id, state) {
  const target = id ? ['PATCH', `repos/{owner}/{repo}/issues/comments/${id}`] : ['POST', `repos/{owner}/{repo}/issues/${pr}/comments`];
  run('gh', ['api', '-X', ...target, '--input', '-'], JSON.stringify({ body: render(state) }));
}
