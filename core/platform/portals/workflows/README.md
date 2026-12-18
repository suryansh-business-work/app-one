# Workflows portal

Work that runs by itself (workflows.dashapp.cloud): a drawing of steps, started by hand, at set times or by what happens in any portal, with every run kept.

- `portal.json`: workflows, AI decisions, lessons and messages. All but the lessons are `"writes": "extension"`.
- `server/`: the `portal-workflows` crate, the engine plus this portal's extension. Drawings, versions, runs, steps, questions, schedules and settings are collections of its own.
- `web/`: the pages (`web/src/custom.tsx`).

## Pages

| Page | What it does |
| --- | --- |
| Dashboard | Runs, how many succeeded, time, AI tokens, what waits for a person and the latest failures. |
| Workflows | The list with each one's last 30 days. A new one starts from a template, from a description that AI draws, or empty. |
| A workflow | The builder (drag, connect, undo, zoom, tidy up, change with AI, figures on the steps), its runs, figures and trust, versions, and details. |
| Runs | Every run one may see. A run shows each step's input, output, time and error, follows along live, can be replayed on the drawing, paused, stopped, retried, run again, undone and rated. |
| Approvals | Questions runs ask people, answered with a press. |
| Schedules | Live workflows on a clock, in a time zone, with the next times shown before saving. |
| AI decisions, Lessons | What AI chose and how sure it was; whether it was right; the rules the next decisions hear. |
| Settings | Limits, safety, emails, and "Pause everything". |

## How a run works

A run is a record in `flow_runs`, its steps in `flow_steps`. The background job `workflow-run` takes the steps that are ready, writes each one down before and after, and starts the steps behind it. A job that is cut off (a restart) is picked up again by the tick every 15 seconds: finished steps are not repeated. A step that was cut off in the middle of something that cannot be repeated safely is not repeated either.

Steps:

- **Portals**: change a record, send a message, run a workflow.
- **AI**: write text or data, decide (one of the choices, with how sure it is; below the limit it asks a person, takes the "not sure" exit or stops).
- **Logic**: condition, switch, for each, merge, wait.
- **Data**: set values, change a list, web request.
- **People**: ask a person (with a time limit), tell the team. **Finish** ends a run early.

A step reads values as `{{input.key}}`, `{{event.values.key}}`, `{{steps.id.key}}`, `{{vars.key}}`, `{{item}}`, with pipes such as `{{ input.name | upper }}`. Steps that reach outside can be tried again, skipped or led to an error exit when they fail.

A **test** runs the latest version and sends or changes nothing.

### Safety

- The web request goes to public https addresses only. Every address of the host is checked and the connection goes to exactly those; no redirects, a time limit, at most 256 KB. Headers that carry keys are refused: keys live in Integrations.
- A record is changed with the rights of the person the run acts for: whoever started it by hand, else whoever made the workflow live.
- Settings name the portals that always ask an owner or admin first, the ones never changed, and the hosts that may be called.
- Limits, per workflow and per organization: steps and AI tokens in a run, runs in 24 hours, runs at the same time.
- Loops: an event passes on its `hops` and a chain ends at four. A workflow never starts on its own traffic, and workflows that run each other go three deep.
- Values of fields marked `private` in any `portal.json` are neither offered in the builder nor kept from events (`server/src/known.rs` reads them from the definitions when it is built).

`server/src/known.json` (the modules and fields offered in the builder) is copied from the portals' definitions. It only feeds suggestions: any other module can be typed, and the target portal checks every write. Refresh it when portals change.

## Who may do what

- **Owners and admins**: everything. Only they make a workflow live or pause it, keep schedules, review decisions, write lessons and change settings.
- **Members**: draw drafts, change and test their own, run live ones by hand (when the workflow allows it), and see their own runs and those of their workflows. Decisions and messages they see are those of runs that acted for them.
- A question is answered by the people the step names, else by owners and admins. Whoever started the run does not approve it when someone else can.

## API (`/api/o/:org/...`)

| Route | What it does |
| --- | --- |
| `GET`, `POST flows` | The list; a new draft (`name`, and `template`, `copyOf` or `drawing`). |
| `GET`, `PUT`, `DELETE flows/:id` | One with its drawing and problems; its details; delete (not while live). |
| `PUT flows/:id/drawing` | Saves a new version. `base` is the version it was drawn on; a newer one answers 409. |
| `GET flows/:id/revisions`, `revisions/:n`, `POST flows/:id/restore` | Versions, and bringing one back as the newest. |
| `POST`, `DELETE flows/:id/live` | Makes the newest version live; pauses it. |
| `POST flows/:id/run` | Runs the live version, or tests the newest (`test: true`), with `inputs`. |
| `GET flows/:id/figures?days=` | Runs, success, trust, and the same per step. |
| `GET flow-catalog`, `flow-templates`, `POST flow-drafts` | What the builder offers; templates; a drawing by AI (new, or a change of `drawing`). |
| `GET flow-dashboard?days=&offset=` | The dashboard; `offset` is the viewer's minutes from UTC. |
| `GET flow-runs`, `flow-runs/:id` | Runs (`workflow`, `status`, `trigger`, `test`, `page`, `pageSize`); one with its steps. |
| `POST flow-runs/:id/:action` | `pause`, `resume`, `stop`, `retry`, `rerun`, `undo`, `rate`. |
| `GET flow-approvals?status=`, `POST flow-approvals/:id` | Questions, `open` or `closed`; an answer (`choice`, `comment`). |
| `POST flow-decisions/:id` | A verdict (`right`, `better`, `lesson`). |
| `GET`, `POST flow-schedules`, `PUT`, `DELETE flow-schedules/:id`, `GET flow-schedules/preview` | Schedules; the next times of a `cron` in a `zone`. |
| `GET`, `PUT flow-settings`, `POST flow-settings/pause-all`, `resume-all` | Settings; stop and resume everything. |

Live push: `workflows.run` and `workflows.approval` on the organization's stream.

## Events

Out:

- `workflows.messages.created`: `channel` (email, sms, whatsapp), `recipient`, `subject`, `body`, `template`, `status: "queued"`. Integrations sends it.
- `workflows.record-actions.created`: `portal`, `module`, `action` (create, update), `record`, `values`, `person`, `platformAdmin`, `run`. The portal named in it does it with that person's rights.

In:

- `integrations.deliveries.created`, `.updated` with `source: "workflows.messages:<id>"`: how the sending went. The step goes on.
- `<portal>.record-action-results.created` with `source: "workflows.record-actions:<id>"`: `status`, `record`, `before`, `after`, `error`. Only the portal that was asked is believed. `before` is kept, so a run can be undone; a record it created stays.
- `*.*.created`, `.updated`, `.deleted`, `.restored` of every portal: start the live workflows that wait for them, when their rules fit. The same event never starts a workflow twice.

## MCP tools

- Read: `workflow_figures`, `list_workflows`, `get_workflow`, `workflow_building_blocks`, `list_workflow_templates`, `draw_workflow`, `list_workflow_versions`, `list_workflow_runs`, `get_workflow_run`, `list_workflow_approvals`, `list_workflow_schedules`, `workflow_settings`.
- Write: `create_workflow`, `save_workflow_drawing`, `restore_workflow_version`, `rate_workflow_run`, `review_ai_decision`, `save_workflow_schedule` and the ones below.
- Write, asked again first: `pause_workflow`, `delete_workflow`, `run_workflow`, `control_workflow_run`, `answer_workflow_approval`, `delete_workflow_schedule`, `pause_all_workflows`.

No tool makes a workflow live: that is for a person, in the portal.

## Tests

- Rust (`server/src/tests/` and beside the code): every step, waits and restarts, starts, schedules, limits, who may do what, versions, undo, AI answers, the web request guard and the tools.
- Web (`web/src/*.test.tsx`): every page and state, and the drawing's geometry and history.
