#!/usr/bin/env node
// Writes the results of a run into the pull request's one comment and into the run summary.
//   REPORT_DIR=<folder with *.json> JOBS='<needs context>' SHA=<commit> BRANCH=<branch> node core/ci/report.mjs
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { applyRun, emptyState, render } from './lib/comment.mjs';
import { pullRequest, readComment, writeComment } from './lib/github.mjs';

const { REPORT_DIR, JOBS, SHA, BRANCH, GITHUB_STEP_SUMMARY } = process.env;
const files = existsSync(REPORT_DIR) ? readdirSync(REPORT_DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.json')) : [];
const results = files.map((f) => JSON.parse(readFileSync(join(REPORT_DIR, f), 'utf8')));
const pr = pullRequest(BRANCH);
const { id, state } = pr ? readComment(pr.number) : { id: null, state: emptyState() };
const next = applyRun(state, { sha: SHA, results, jobs: JSON.parse(JOBS) });
if (pr) writeComment(pr.number, id, next);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${render(next)}\n`);
console.log(pr ? `Comment written on #${pr.number}.` : `${BRANCH} has no open pull request: only the run summary was written.`);
