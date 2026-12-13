# Logs portal

An audit trail of every change in every portal, the apps' telemetry and errors, blocked requests, message and payment logs, and alert rules (logs.dashapp.cloud).

- `portal.json`: the records. It subscribes to every event (`subscribe: ["#"]`, `store: "audit"`), so the Events page shows every change in every portal. Modules: telemetry logs, blocked requests, message logs, payment logs and alert rules.
- `server/`: the `portal-logs` crate. The engine plus an extension for the Monitoring figures and importing a logs file.
- `web/`: the portal's pages. The custom sections (logs explorer, monitoring, message logs) are in `web/src/`.

## Reactions

- `integrations.deliveries.created` / `.updated` (email, SMS, WhatsApp): a message log row, kept up to date with the delivery's status.
- `finance.invoices.updated` to `paid`: a payment log row.

## Extension API (`/api/o/:org/...`)

| Route | What it does |
| --- | --- |
| `GET monitoring?days=` | Telemetry by level and day with the noisiest errors, delivery rates per channel, payment success, blocked requests per rule, events per portal, and how many events each enabled alert rule matched. Any member. |
| `POST telemetry/import` | Load a logs file (the explorer's export, `{ dashapp_logs_export: 1, ... }`, or a plain list) into telemetry. Logs keep their `logId`, so the same file loads once; a file with one unreadable log is refused whole. Owners and admins. |

## Who writes what

Telemetry, message logs and payment logs are `"writes": "extension"`: only the import, the reactions and the extension write them. The generic records API and MCP refuse (403). Blocked requests and alert rules are plain records.

## Tests

- Rust (`server/src/tests.rs`): a logs file imports once; a bad file imports nothing and members cannot import; monitoring counts logs, messages, payments, blocks, events and alerts; deliveries from Integrations fill the message log.
- Web: the explorer, the logs file reader and monitoring.
