# AI portal

`ai.dashapp.cloud`: every place the organization uses AI, what it costs, who may spend how much, and the automation
built on it.

## What it holds (`portal.json`)

| Module | What it is |
| --- | --- |
| `features` | AI features: a key calls report (`support.reply`), an On/Off switch, the model, the system and user prompts (links to `prompts`) and what people miss while it is off. |
| `prompts` | The prompt library: feature prompts (with their default text, so edits show) and shared library prompts with category, status and owner. |
| `agents` | AI agents and their budgets. |
| `usage` | Model calls: task, feature, model, provider, person, channel, app, device, tokens, cost (USD to a millionth), duration and result. Skipped calls are calls a switch or a limit stopped. |
| `rate-cards` | USD per million input and output tokens per model; calls are priced on it when recorded. |
| `flows`, `flow-runs` | Email and WhatsApp automation flows (the graph is JSON in `graph`) and their runs, test runs included. |
| `limits`, `limit-requests`, `limit-settings` | Allowances per person, channel and app; requests for more; the defaults, period and time zone. |
| `limit-alerts` | Emails saying an allowance is used up: to the person (`emailPeople`) and to `alertEmails` (`emailAdmins`), once per recipient, allowance and period. Communications sends them (`ai.limit-alerts.created`) and the reaction on `communications.messages.updated` copies the result back. |
| `checks`, `monitoring-settings` | Upload checks (risk, action) and the notice people see about them, with the image prompt. |

## API (`server/`, under `/api/o/{org}`)

Owners and admins only unless marked.

- `GET overview?days=` — totals against the previous period, cost per day, by model, feature, person, app, channel and provider, latest calls and failures, upload checks and automation runs.
- `GET features/dashboard?days=`, `GET features/{id}?days=`, `POST features/{id}/switch {enabled}`.
- `GET calls?days=&status=&feature=&model=&person=&channel=&app=&provider=&unpriced=&q=&sort=&dir=&page=&pageSize=` (pages count from 0), `GET calls/{id}` — the call log, and one call with its prompt and answer when they are kept.
- `POST calls` — record a call by hand; it is priced on the rate card (a model with no rate is marked unpriced).
- `POST limits/check {person, channel, app, feature}` — may this call run? A switched-off feature or a used-up allowance refuses it and logs a skipped call. Exempt features and a person's own AI apps are never stopped.
- `GET limits`, `POST limits/set|extra|block|reset` — nobody changes their own allowance except a platform admin.
- `GET limits/me` (any member), `POST limit-requests {amountUsd, reason}` (any member, one waiting at a time), `POST limit-requests/{id}/decide {approve, amountUsd, mode, note}`.
- `GET limits/person?email=&days=` — what one person used: allowance, spend, features, models, apps, requests and latest calls.
- `GET limits/history?days=&person=&channel=&app=`, `GET limits/subscriptions?days=` (people's own AI apps and the tools they used), `GET models?days=`.
- Prompts, any member unless marked: `GET prompts?tab=&category=&role=&q=&sort=&page=`, `GET prompts/{id}?days=` (costs for admins), `GET prompts/{id}/versions`, `GET prompts/{id}/analytics?days=`, `POST prompts/{id}/preview {vars}`, `POST prompts/{id}/duplicate`, `POST prompts/{id}/events {action, target}`; who may change the prompt: `POST prompts/{id}/restore {version}`, `archive {archived}`, `review {again}`; admins: `GET prompts/dashboard?days=`, `POST prompts/{id}/reset`, `POST prompts/{id}/share {days}`.
- `POST flows/{id}/validate`, `POST flows/{id}/graph {graph, trigger}`, `POST flows/{id}/status {status}` (refused while the flow has problems), `POST flows/{id}/test {text, contactName, …, replies}`.
- `GET|PUT monitoring/settings`, `POST checks/{id}/verdict {content | failed, error, model, durationMs}`.

Public: `GET /api/t/{token}` is a shared library prompt (title, description, text; never who wrote it), `POST /api/t/{token}
{target}` counts a copy. The page is `/s/{token}`. Links are listed and closed with the engine's `links` routes; archiving a
prompt closes them.

Allowances are counted per period (day, ISO week or month) in the organization's fixed UTC offset
(`limit-settings.utcOffsetMinutes`, 330 by default). A call counts against its person, its channel and its app; the
first one used up stops the next call.

## Where the calls come from (`server/src/intake.rs`)

Nobody has to report calls by hand. The portal listens to:

| Event | What it does |
| --- | --- |
| `integrations.deliveries.created` | Every AI call the Integrations portal made for a portal becomes a `usage` record: priced, counted against the allowances, and its feature is added to `features` when it is new. |
| `*.ai-requests.created`, `integrations.ai-answers.created` | The prompt and the answer, kept only while `limit-settings.keepTexts` is on. |
| `platform.snapshot.requested` from Integrations | That portal started: the switches, allowances and limit settings of every organization are said again (`ai.rules.snapshot`), so that it knows rules made before it existed. |
| `*.mcp-calls.created` | Tool calls of the AI apps people bring themselves: counted, never limited, no cost here. |

Calls are deleted after `limit-settings.keepCallsDays` (180 by default, 35 to 730), prompt events after 400 days: the
daily schedule `ai.tidy-calls`.

The switch of a feature and the allowances stop every call that goes through the Integrations portal, and calls of apps that
ask `limits/check` first. A stopped call is logged as skipped, at no cost. A call that did not ask is still logged and
counted afterwards.

No AI provider is called by this portal, and no provider key lives here: a prompt review goes through the Integrations
portal (`records.ai()`). Test runs of flows walk the graph without sending anything: AI steps write a
marked placeholder, waits are skipped, web calls are only described.

## MCP tools (`server/src/mcp.rs`)

On top of the record tools every module has. Writes need a reason; those marked * also need a confirmation.

| About | Tools |
| --- | --- |
| Reports (admins) | `get_ai_overview`, `list_ai_features`, `switch_ai_feature`*, `list_ai_calls`, `get_ai_call`, `get_ai_spend`, `get_own_ai_app_usage` |
| Limits | `get_ai_limits`, `get_ai_person_usage`, `set_ai_limit`, `give_extra_ai_usage`, `block_ai_usage`*, `reset_ai_limit`*, `decide_ai_request`* (admins); `get_my_ai_usage`, `request_more_ai_usage` (any member) |
| Prompts | `list_ai_prompts`, `get_ai_prompt`, `get_ai_prompt_versions`, `get_ai_prompt_analytics`, `preview_ai_prompt`, `review_ai_prompt`, `restore_ai_prompt`*, `archive_ai_prompt`* (any member, within their rights); `reset_ai_prompt`* (admins) |
| Flows (admins) | `check_ai_flow`, `set_ai_flow_status`*, `test_ai_flow` |

## Pages (`web/src/`)

| Page | File |
| --- | --- |
| Dashboard, arranged by each person | `Dashboard.tsx` |
| AI features: ranking, list, one feature with its calls, the switch | `FeaturesDashboard.tsx` |
| Prompt library dashboard | `LibraryDashboard.tsx` |
| Prompts: the library, one prompt (text and try-out, quality, history, use, public links) | `Prompts.tsx`, `PromptDetail.tsx`, `promptTabs.tsx`, `promptForm.tsx` |
| A shared prompt, without signing in | `PublicPrompt.tsx` |
| The call log and one call | `calls.tsx` |
| Usage and limits, one person | `Limits.tsx`, `Person.tsx` |
| History and own AI apps, requests, limit settings, spend and prices, monitoring | `History.tsx`, `Requests.tsx`, `LimitSettings.tsx`, `Models.tsx`, `MonitoringSettings.tsx` |
| Flows: list, builder on the shared `FlowEditor`, test and latest runs | `Flows.tsx`, `flowKinds.tsx` |

Pieces they share are in `common.tsx`. Areas of features and categories of prompts are option lists the organization
changes itself. Each page has a `*.test.tsx` beside it.

## Checks

From `core/platform`: `cargo clippy -p portal-ai --all-targets -- -D warnings`, `npx vitest run --root portals/ai/web`,
`npm run build -w portals/ai/web`. The API tests (`server/src/tests.rs`) need MongoDB (`TEST_MONGODB_URI`).
