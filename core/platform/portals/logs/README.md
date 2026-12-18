# Logs portal

An audit trail of every change in every portal, the apps' telemetry and errors, blocked requests, message and payment logs, and alerts when something happens too often (logs.dashapp.cloud).

- `portal.json`: the records. It subscribes to every event (`subscribe: ["#"]`, `store: "audit"`), so the Events page shows every change in every portal. Modules: telemetry logs, blocked requests, message logs, payment logs, alert rules and raised alerts.
- `server/`: the `portal-logs` crate. The engine plus an extension: `find.rs` (search and delete), `intake.rs` (keys and the public API), `settings.rs` (what is kept, the daily clean-up), `alerts.rs` (the rules, every minute), `figures.rs` and `monitor.rs` (Monitoring), `import.rs` (a logs file), `mcp.rs` (tools).
- `web/`: the portal's pages. The custom sections are in `web/src/`; every list of logs is one table, `LogsTable.tsx`.

## Reactions

- `integrations.deliveries.created` / `.updated` (email, SMS, WhatsApp): a message log row, kept up to date with the delivery's status.
- `finance.invoices.updated` to `paid`: a payment log row.
- Communications: what became of a raised alert's message (its status, when it was sent, the error).

## Extension API (`/api/o/:org/...`)

| Route | What it does |
| --- | --- |
| `GET monitoring?days=` or `?from=&to=` | Telemetry by level and day with the noisiest errors, delivery rates per channel, payment success, blocked requests per rule, events per portal, how often each enabled alert rule matched and told somebody, the period before, and the targets. At most 366 days. Any member. |
| `POST logs/{module}/search` | `telemetry`, `message-logs` or `payment-logs` by words (`q`), `filters` on any field, `sort`, `page` and `pageSize`. Answers `{ items, total, page, pageSize, at }`, and `totals` per status for payments. Any member. |
| `POST logs/{module}/delete` | `{ ids }` (at most 1,000), or the words and filters of a search with its `at` as `before`: logs that came in later stay. Payments cannot be deleted. Owners and admins. |
| `POST telemetry/import` | Load a logs file (the explorer's export, `{ dashapp_logs_export: 1, ... }`, or a plain list) into telemetry. Logs keep their `logId`, so the same file loads once; a file with one unreadable log is refused whole. Owners and admins. |
| `GET log-settings`, `PUT log-settings` | Which levels are kept and for how many days (0 is for ever), how long message logs stay, and the targets of Monitoring. Members read; owners and admins save. |
| `GET log-keys`, `POST log-keys`, `DELETE log-keys/{id}` | The organization's API keys, at most 25. A key is shown once, when it is made; only its hash is kept. Owners and admins. |
| `GET alerts/now` | Every rule with what it counts now, what is usual and when it last told somebody. Any member. |
| `POST alerts/{id}/test` | Sends one rule's message now, marked as a test. Owners and admins. |

## Public API (with a key)

The key goes in `x-api-key` or `Authorization: Bearer`. It decides the organization.

| Route | What it does |
| --- | --- |
| `POST /api/logs/v1/ingest` | `{ logs: [...] }` from an app or a web page, with a key that sends. Answers 202 `{ saved, skipped, refused }`. Values that look like secrets (passwords, tokens, card numbers) in the structured data and the web address are struck out, a `logId` is saved once, and levels that are off are dropped. |
| `GET /api/logs/v1/logs` | Logs for another tool, with a key that reads: `q`, `level`, `environment`, `app`, `since`, `until`, `limit` and `after` (the `next` of the answer before). |

## What is kept

Until an organization saves its own settings, logs of the apps stay 365 days and message logs stay for ever. The clean-up runs once a day. Payment logs are never removed.

## Alerts

A rule watches events that fit a pattern, logs of the apps (by level, environment and app), or messages that fail. It tells when it counts so many within 5 minutes to a day, or when the count rises by so many percent over the average of the 24 periods before. Then it stays quiet for as long as the rule says. An alert is an `alert-messages` row in the state `queued`, one for each address (`copy` marks all but the first): the Communications portal sends it and reports back. The portal's own alert events are never counted.

## Events it publishes

- `logs.error-reports.created`: a kind of error an app sent, once per fingerprint in a call.
- `logs.alert-messages.created`: an alert to send.
- `logs.cleanups.created`: who deleted how many logs, and which.
- `logs.settings.created`: somebody changed what is kept.
- On the organization's live stream, `logs.arrived`: how many logs an app just sent.

## MCP tools

| Tool | Who |
| --- | --- |
| `search_logs`, `log_figures`, `alerts_now`, `log_settings` | Every member |
| `send_test_alert`, `log_keys`, `make_log_key` | Owners and admins |
| `delete_logs`, `save_log_settings`, `revoke_log_key` | Owners and admins, with `confirm: true` |

## Who writes what

Telemetry, message logs, payment logs and raised alerts are `"writes": "extension"`: only the import, the public API, the reactions and the extension write them. The generic records API and MCP refuse (403). Blocked requests and alert rules are plain records.

## Tests

- Rust (`server/src/tests.rs`, `service_tests.rs`): importing, monitoring and its periods, searching and deleting (filters, other organizations, members), keys and the public API, settings and the clean-up, alert rules, their quiet time and tests, and the MCP tools.
- Web: every page and state, 100% covered (`npx vitest run --coverage`).
