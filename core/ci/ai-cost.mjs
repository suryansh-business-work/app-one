#!/usr/bin/env node
// Adds the AI tokens and cost behind a pull request to its one comment. Run it on the developer's machine after a push:
// the transcripts it measures are only there. A second run measures only newer commits.
//   node core/ci/ai-cost.mjs [--branch staging] [--dry-run] [--again]   --again measures the whole pull request anew
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { addModels, attribute, buildWindows, collectMessages, loadPricing, modelNames } from './lib/ai-cost.mjs';
import { pullRequest, readComment, run, writeComment } from './lib/github.mjs';

const flag = (name) => process.argv.includes(name);
const branch = flag('--branch') ? process.argv[process.argv.indexOf('--branch') + 1] : run('git', ['branch', '--show-current']);
const projects = path.join(os.homedir(), '.claude', 'projects');

/** Transcript folders of this checkout: Claude Code names them after the path, other characters turned into "-". */
function transcriptFolders() {
  const own = run('git', ['rev-parse', '--show-toplevel']).replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
  return fs.readdirSync(projects).filter((d) => d.toLowerCase() === own || d.toLowerCase().startsWith(`${own}-`)).map((d) => path.join(projects, d));
}

function measure(commits) {
  const parent = Number(run('git', ['log', '-1', '--format=%ct', `${commits[0].sha}^`])) * 1000;
  const windows = buildWindows(commits, parent);
  const messages = new Map();
  for (const dir of transcriptFolders()) {
    for (const file of fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f)))) {
      if (file.endsWith('.jsonl') && fs.statSync(file).mtimeMs >= windows[0].startMs) collectMessages(fs.readFileSync(file, 'utf8'), messages);
    }
  }
  const models = {};
  for (const totals of attribute([...messages.values()], windows, loadPricing()).values()) addModels(models, totals.models);
  return models;
}

const pr = pullRequest(branch);
if (!pr) {
  console.log(`${branch} has no open pull request.`);
  process.exit(0);
}
const commits = run('git', ['log', '--reverse', '--format=%H %ct', `origin/${pr.baseRefName}..${pr.headRefOid}`]).split('\n').filter(Boolean)
  .map((line) => ({ sha: line.split(' ')[0], committedMs: Number(line.split(' ')[1]) * 1000 }));
const { id, state } = readComment(pr.number);
const seen = flag('--again') ? -1 : commits.findIndex((c) => c.sha === state.ai?.lastSha);
const pending = commits.slice(seen + 1);
if (!pending.length) {
  console.log('The AI cost is up to date.');
  process.exit(0);
}
const models = addModels(seen >= 0 ? state.ai.models : {}, measure(pending));
for (const usage of Object.values(models)) usage.usd = Number(usage.usd.toFixed(4));
const sum = (key) => Object.values(models).reduce((n, u) => n + u[key], 0);
state.ai = { lastSha: commits.at(-1).sha, models, names: modelNames(models, loadPricing()), input: sum('input'), output: sum('output'), usd: sum('usd') };
console.log(`#${pr.number}: ${sum('input')} tokens in, ${sum('output')} out, $${sum('usd').toFixed(2)} (${state.ai.names.join(', ')}), ${pending.length} new commits.`);
if (!flag('--dry-run')) writeComment(pr.number, id, state);
