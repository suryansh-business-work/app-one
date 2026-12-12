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

- `GET overview?days=` — totals against the previous period, cost per day, by model, feature and person, latest failures, upload checks and automation runs.
- `GET features/dashboard?days=`, `GET features/{id}?days=`, `POST features/{id}/switch {enabled}`.
- `POST calls` — record a call; it is priced on the rate card (a model with no rate is marked unpriced).
- `POST limits/check {person, channel, app, feature}` — may this call run? A switched-off feature or a used-up allowance refuses it and logs a skipped call. Exempt features and a person's own AI apps are never stopped.
- `GET limits`, `POST limits/set|extra|block|reset` — nobody changes their own allowance except a platform admin.
- `GET limits/me` (any member), `POST limit-requests {amountUsd, reason}` (any member, one waiting at a time), `POST limit-requests/{id}/decide {approve, amountUsd, mode, note}`.
- `GET limits/history?days=&person=&channel=&app=`, `GET limits/subscriptions?days=`, `GET models?days=`.
- `GET prompts/dashboard?days=`, `POST prompts/{id}/preview {vars}` (any member).
- `POST flows/{id}/validate`, `POST flows/{id}/graph {graph, trigger}`, `POST flows/{id}/status {status}` (refused while the flow has problems), `POST flows/{id}/test {text, contactName, …, replies}`.
- `GET|PUT monitoring/settings`, `POST checks/{id}/verdict {content | failed, error, model, durationMs}`.

Allowances are counted per period (day, ISO week or month) in the organization's fixed UTC offset
(`limit-settings.utcOffsetMinutes`, 330 by default). A call counts against its person, its channel and its app; the
first one used up stops the next call.

No AI provider is called by this portal. Test runs of flows walk the graph without sending anything: AI steps write a
marked placeholder, waits are skipped, web calls are only described.

## Pages (`web/src/`)

Dashboard, AI features dashboard (with a feature's detail and its switch), prompt library dashboard, flows (list and
builder on the shared `FlowEditor`), usage and limits, history and own subscriptions, requests, limit settings, model
spend and prices, and monitoring settings. Each has a `*.test.tsx` beside it.

## Checks

From `core/platform`: `cargo clippy -p portal-ai --all-targets -- -D warnings`, `npx vitest run --root portals/ai/web`,
`npm run build -w portals/ai/web`. The API tests (`server/src/tests.rs`) need MongoDB (`TEST_MONGODB_URI`).
