# Tests portal

`tests.dashapp.cloud`: how good a business's software is. Its CI sends test results and coverage; its people run manual
test cases step by step; the portal says how ready each project is for release, which tests are flaky, what broke since
the last run, and which bugs are open.

The portal never runs tests, never executes code and never opens a link it is given. Nothing about any repository is
built in: projects, suites, kinds of tests, case types, board columns and environments are the organization's own.

- `portal.json`: 8 modules, 4 option lists, KPIs, charts and sections.
- `server/`: the engine plus an `Extension`. `intake.rs` is the public API a CI posts to, with `tokens.rs`, `report.rs`
  (the JSON shape), `junit.rs` on `xml.rs` (a small XML reader without DTDs or entities of its own) and `coverage.rs`.
  `code.rs` keeps what a code scanner found, `load.rs` the figures of load tests, `errors.rs` turns errors of the
  organization's apps into bugs and crashed screens, `scenarios.rs` lists every automated test with its last result,
  `case_log.rs` says who changed what on a case, `overview.rs` answers the front page.
  `runs.rs` reads, compares and finds flaky tests, `confidence.rs` scores, `manual.rs` and `steps.rs` run cases by hand,
  `desk.rs` has a case's page and comments, `bugs.rs`, `settings.rs`, `routes.rs`, `mcp.rs`. End-to-end tests are in
  `src/tests.rs` and `src/story_tests.rs`.
- `web/`: the generated app plus pages of its own (`src/custom.tsx`), each with a vitest test next to it.

## Modules

| Module | What it holds |
| --- | --- |
| `projects` | An app, website or service: its main branch, owner, and whether it is archived (then its CI is refused). |
| `suites` | Groups of test cases of a project. |
| `cases` | Manual test cases: what to do and what should happen per step, priority, type, stage (the board's column), assignee, files, and the automated test that covers it. |
| `plans` | A saved choice of cases (suite, types, priorities, stages, tags). |
| `manual-runs`, `case-results` | A run of chosen cases and the result of each: steps as they were when the run began, a mark and note per step, evidence, who and when. |
| `test-runs` | An automated run in short. Its tests, files and metrics are in collections of the portal's own. |
| `bugs` | Bugs, by severity and status. One failure has one open bug: raising it again counts it. |

`manual-runs`, `case-results` and `test-runs` are `"writes": "extension"`: only the routes below write them.

## Sending results (`/api/ci/...`, public, with a token)

A token belongs to one project, is shown once, is kept only as a hash, can expire and be revoked, and says when it was
last used. Send it as `Authorization: Bearer dtt_...` or `x-api-key`. The portal's page "Connect your CI" has a GitHub
Actions step and curl commands to copy.

| Route | Does |
| --- | --- |
| `GET ci/check` | Says whether the token works, and for which project. |
| `POST ci/results` | JUnit XML, or `{ "tests": [{ name, suite, file, status, durationMs, message, details, flaky }], "metrics": { "p95Ms": 320 }, "status", "startedAt", "durationMs" }`. A test may also have `steps: [{ name, status }]` and `links: [{ label, url }]` (video, screenshots, trace). |
| `POST ci/quality` | What SonarQube or another scanner found: see below. |
| `POST ci/coverage` | An lcov report, Istanbul's `coverage-summary.json`, or `{ "lines": 87.5, "branches": 70, "functions": 91 }`. |

A **load test** may add, to the same JSON, how its figures went and every address it called:
`"timeline": { "seconds": [0, 10], "series": { "users": [10, 50], "p95Ms": [120, 180] } }` and
`"endpoints": [{ "name": "GET /orders", "count": 900, "errors": 4, "p50Ms": 40, "p95Ms": 320, "p99Ms": 700 }]`. They show
inside the run, in the trend over runs, and on "API speed".

A **code report** (`POST ci/quality`) is JSON. Only `gate` or one count is needed:
`{ "tool": "SonarQube", "gate": "OK", "bugs": 0, "vulnerabilities": 1, "hotspots": 2, "smells": 40, "duplicationPercent": 1.2,
"coveragePercent": 88, "lines": 52000, "debtMinutes": 240, "issues": [{ "type", "severity", "message", "rule", "file", "line", "link" }] }`.
`tool` may be called `kind`, the gate is `OK`, `passed`, `ERROR` or `failed`, and at most 200 issues are kept. The
scanner's own address and token stay in the CI. A failed gate on the main branch stands in the way of a release unless
Settings says otherwise.

The query says what the report is about: `run`, `kind`, `branch`, `commit`, `link`, `environment`, `author`, `name`;
`part` for one shard of several; `chunk` and `chunks` for a report cut into pieces. A run is known by project, kind and
`run` (else the commit, else the report itself), so sending it again updates it and never adds a second one. Answers: 201
for a new run, 200 for a known one, 202 for a piece that waits for the rest.

Limits: 250 KB a request and 40 pieces a report, 10,000 tests a part, 50 parts and 50,000 tests a run; 240 requests a
minute from one address and 600 for one organization. Past a limit the answer says which.

## API of its own (`/api/o/:org/...`)

Anyone who can open Tests in the organization reads, runs cases and raises bugs. Tokens, settings and deleting automated
runs are for owners and admins; finishing, reopening and deleting a manual run also for the person who started it.

| Route | Does |
| --- | --- |
| `GET quality?project=` | Release confidence: score, level, signals with their weights, and what stands in the way. Without `project`, of every project in use. |
| `GET run-choices`, `trend?project&kind&branch&days`, `flaky?project&kind&branch`, `history/:test?project` | Branches and kinds with runs; runs over time; flaky tests and why; one test over its runs. |
| `GET front` | The overview: runs, failures, crashed screens, open bugs, manual runs and scans lately. |
| `GET scenarios?project&kind&branch` | Every automated test with its last result, steps, links and the case it covers; and cases whose test never ran. |
| `GET figures?project&kind&branch&days`, `speed?project&kind&branch` | Figures the runs sent, run by run; every address from the newest load test beside the one before. |
| `GET code-quality?project&branch` | The newest code report of each tool, and the ones before it. |
| `GET screens?app&crashed&days` | Screens of the organization's apps that had errors, the most first. |
| `GET cases/:id/changes` | Who changed which field of a case, and when. |
| `GET runs/:id`, `runs/:id/tests?status&q&suite&sort&page`, `runs/:id/compare?with=`; `DELETE runs/:id` | One run, its tests, and what newly fails, is fixed, slower, added or gone since the run before (or any other run). |
| `POST runs/:id/bugs`, `case-results/:id/bug` | Raises a bug for a failure, or answers the open one it has. |
| `GET/POST ci/tokens`, `DELETE ci/tokens/:id` | Tokens: list, make (the secret is in this answer only), revoke. |
| `GET/PUT tests-settings` | Weights, levels, the coverage a release needs, bugs by themselves, after how many times an error is a bug, whether the scanner's gate counts, how many cards a board column holds, days to keep runs. |
| `GET cases/:id/page`, `POST cases/:id/comments`, `DELETE cases/:id/comments/:comment` | A case with its history, bugs, automated test and comments. |
| `POST manual-runs`, `GET/PUT/DELETE manual-runs/:id`, `POST manual-runs/:id/{assign,finish,reopen}` | A manual run from a project, a plan, chosen cases or the failed cases of an earlier run; its detail has the report. |
| `PUT case-results/:id` | Marks and notes per step, the result, a note and evidence. A failed or blocked case needs a note. |

Every six hours, runs older than the organization's limit (180 days unless changed, 0 keeps them) are deleted with their tests.
Bugs stay. Release confidence reads the newest run of each kind on a project's main branch.

## Events

Out: the engine's record events of every module, such as `tests.test-runs.created` and `tests.bugs.created`, for Workflows
and other portals. In: `tech.bug-requests.created` ("Create a bug" on an error in Tech) raises a bug in the project named like the
app, made when there is none; the same error is counted on its bug until that is closed. `logs.bug-requests.created` ("Open a
bug" on an error group in Logs) does the same. `logs.error-reports.created` counts each error group, and one seen as often
as Settings says (5 times unless changed, 0 never, at most 20 bugs a day) becomes a bug by itself: one per group, with its
count and people. `logs.error-decisions.created` moves that bug: resolved makes it fixed, ignored not a bug, and an error
that comes back opens it again. Every handler may hear an event twice and counts it once. The portal also hears its own
`tests.cases.*`, for the history of a case.

## MCP tools

Every tool checks the same permissions as its route. The ones that change something ask for a reason; those marked * also
need a person's yes.

| Tools | For |
| --- | --- |
| `tests_overview`, `tests_error_screens`, `tests_scenarios`, `tests_figures`, `tests_api_speed`, `tests_code_quality`, `tests_case_changes` | What the pages of the same names show. |
| `tests_release_confidence`, `tests_get_run`, `tests_list_run_tests`, `tests_compare_runs`, `tests_flaky`, `tests_history`, `tests_trend` | Reading results. |
| `tests_raise_bug`, `tests_delete_run`* | Acting on an automated run. |
| `tests_get_case`, `tests_comment_case`, `tests_start_manual_run`, `tests_get_manual_run`, `tests_assign_cases`, `tests_record_result`, `tests_finish_manual_run`, `tests_reopen_manual_run`, `tests_delete_manual_run`* | Manual testing. |
| `tests_list_ci_tokens`, `tests_create_ci_token`, `tests_revoke_ci_token`*, `tests_get_settings`, `tests_save_settings` | Setup. |

The engine's record tools cover projects, suites, cases, plans and bugs.
