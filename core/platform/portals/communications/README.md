# Communications portal

`communications.dashapp.cloud`: everything the organization says to people (email, SMS, WhatsApp, Slack, sign-in
codes and calls) and the logs of it. Nothing is sent from here: a message, Slack message or OTP request is saved
with status `queued`, Integrations sends it through the organization's connection, and a reaction copies the result
(status, provider, reference, error, link) back onto the record.

## Sections

| Group | Section | Kind | What it does |
| --- | --- | --- | --- |
| Messaging | Dashboard | custom (`dashboard`) | Everything sent on every channel over days someone chooses, against the period before: delivered, read, failed, cost, templates, why messages failed, monthly targets, and warnings about a channel that is stuck or keeps failing. Each person arranges the widgets. |
| Messaging | Sending rules | custom (`sending-rules`) | Per channel: stop everything, the most messages in 24 hours and per person in 7 days, a monthly target, and what each kind of message costs when the provider does not say. Admins change them. |
| Messaging | Announcements, Outbox, All templates | module | Plain records; the Outbox is the `messages` module. |
| Email | Email dashboard | custom (`email-dashboard`) | Attempts, recipients, sent, skipped and failed over 1, 7 or 30 days; why nothing went out; templates that did not deliver; addresses failing again and again; warnings about email that waits or fails. |
| Email | Email templates | custom (`email-templates`) | HTML templates with a header/footer fragment, footer note, variables with samples, live preview, save while typing, an AI writer, test send to one address, use counted from the log. Ready-made templates can be added and put back as they were. |
| Email | Fragments | custom (`fragments`) | Reusable headers and footers, with a preview and the templates that use each (and a dialog to choose them). One in use cannot be deleted. |
| Email | Email logs | custom (`email-logs`) | Every email by status, with its steps, what a failure means and what to do, its HTML and values; failed, skipped and held ones can be queued again, one or many. |
| Email | Mail preferences | custom (`mail-preferences`) | Opt-outs by category and source, one person's preferences today, a change recorded by hand, the change log. |
| Email | Mail automation | module (`mailboxes`) | Mailboxes and the queue their mail opens; the mailbox itself is connected in Integrations. |
| WhatsApp | WhatsApp dashboard | custom (`whatsapp-dashboard`) | The same dashboard for WhatsApp alone. |
| WhatsApp | WhatsApp templates | custom (`whatsapp-templates`) | Header, message, footer and buttons with samples, seen as a phone shows them in light and dark; a test to one number. Approval happens at the provider. |
| WhatsApp | WhatsApp logs | custom (`whatsapp-logs`) | Every message with its steps and cost, seen as the person saw it. |
| Slack | Slack workspace | custom (`slack`) | Channels, each channel's messages and a composer that queues a post. |
| Slack | Slack logs | custom (`slack-logs`) | Everything posted or tried, and where it came from. |
| OTP | OTP logs, OTP analytics | custom (`otp-logs`, `otp-analytics`) | Each code asked for; per-day traffic over up to 31 days. |
| Calls | Calls dashboard | custom (`calls-dashboard`) | Each carrier's calls, answer rate, talk time and cost; the AI agent's latency (average and 95th percentile). |
| Calls | All calls, Event log | custom (`calls`, `call-events`) | Calls in and out, by direction and carrier, with recording, searchable transcript and what happened step by step; a running call updates by itself. Placed calls are created by a reaction to Integrations' call deliveries, and each change of a call writes an event. |

Every log page has tabs with counts, a time window, search, saved views, a column chooser and export. Owners and admins can
delete rows, or everything older than an age; rows still on their way always stay.

Every message obeys the mail preferences on its way to `queued`, whoever queues it (a person, a retry, another
portal's campaign): people who switched its category off are taken out of the recipients, and a message nobody is left
for is logged as `skipped` with the reason, which the source portal's reaction copies back. Email goes by the address,
WhatsApp by the number on the change (with or without the country code); required categories are always sent.

It also obeys the sending rules of its channel (`outbox.rs`): a stopped channel or a full day puts it on `held` with the
reason, and a schedule lets held messages go, oldest first, once there is room. A sign-in code never waits: it passes the
daily limit, and is skipped when the channel is stopped. A person over the weekly limit is taken out of the recipients.
A message stays at the furthest step it reached (read never goes back to sent), and gets its cost from the rates when the
provider gives none.

An email to one person gets that person's own unsubscribe link: where the template writes `{{unsubscribe_url}}`, and as a
line at the end of a marketing email that has none. The link opens the public page below.

Carrier, WhatsApp, MSG91 OTP and Slack credentials are connections in Integrations, not settings here.

## The outbox of every portal

Other portals never send. They queue a record, and a reaction here turns it into a `messages` (or `slack-messages`)
record with status `queued`; Integrations sends it, and the source portal's own reaction on
`communications.messages.updated` / `communications.slack-messages.updated` finds its record through the message's
`source` and copies the result back.

| Queued in | Becomes |
| --- | --- |
| `support.outbox` (status queued) | email, SMS, WhatsApp: `messages` (category support); Slack: `slack-messages` |
| `legal.notices` | an email in `messages` (category legal) |
| `analytics.deliveries` | an email in `messages` (reports and alerts) |
| `finance.alert-messages` | email, WhatsApp: `messages` (category billing); Slack: `slack-messages` |
| `ai.limit-alerts` | an email in `messages` |
| `crm.broadcast-messages` | `messages` on the broadcast's channel (category marketing, origin campaign) |
| `marketing.tasks` (kind email or whatsapp, status queued: sequence steps) | `messages` to `toEmail` / `toPhone` (category marketing, origin automation); the result sets the task's status, `doneAt` and `note` |

## API (`server/src/routes.rs`, under `/api/o/{org}`)

Every route needs a member of the organization in this portal.

| Route | Does |
| --- | --- |
| `GET email/dashboard?days=` | The dashboard over 1 to 90 days (default 7) from the `messages` log. |
| `GET email/usage` | Sent, skipped and failed per template, with the last send and attempt. |
| `POST email/render` | `{ body, subject, fragment, footerNote, vars }`: the HTML through the fragment, with errors and warnings. |
| `POST email/templates/{id}/test` | `{ to, vars }`: one address only (422 otherwise); queues `[Test] subject` with origin `test`. |
| `POST email/send` | `{ template, to, vars, language }`: queues the email, or logs it skipped (template off, opted out) or failed (no template, no address, render error, over 10,000 characters). |
| `POST preferences` | Records a change; a WhatsApp one needs the `phone` it is about, required categories cannot be switched off, a mangled ref is dropped. |
| `GET preferences/summary?days=&channel=` | Opt-outs and opt-ins by category and source over 1 to 365 days (default 30). |
| `GET preferences/person?email=&channel=` | One person's categories today and their changes, newest first. |
| `GET otp/analytics?start=&end=&today=` | Per-day OTP counts and totals; the window is checked (field errors). |
| `GET calls/stats?days=` | Per-carrier stats and AI latency over 1 to 366 days (default 30). |
| `GET slack/summary` | Slack messages by status and origin. |

The logs, dashboards, rules and ready-made templates (`desk.rs`):

| Route | Does |
| --- | --- |
| `GET logs/{module}` | A page of `messages`, `slack-messages`, `otp-logs`, `calls` or `call-events`: `q`, `f.<field>`, `eq.<text field>`, `from`, `to`, `sort`, `dir`, `page`, `pageSize`, with the count of each status. |
| `POST logs/{module}/delete` | Owners and admins: `{ ids }` or `{ before, channel }`, at most 200 a call; answers `{ deleted, kept, remaining }`. |
| `POST messages/retry` | `{ ids }`: queues failed, skipped and held messages again, and says why one cannot go. |
| `GET messages/{id}/delivery` | Its steps, what a failure means, and whether it can be queued again. |
| `GET traffic?channel=&from=&to=` | The dashboard's numbers, the period before, and warnings. |
| `GET sending-rules`, `PUT sending-rules/{channel}` | The rules; admins save them with the version they read. |
| `GET library`, `POST library` | The ready-made templates and which are here; adds the missing ones. |
| `POST library/templates/{id}/reset`, `POST library/fragments/{id}/reset` | Puts a ready-made one back as it was. |
| `POST library/fragments/{id}/connect` | `{ templates, allWithout, dryRun }`: which email templates use it. |
| `POST library/draft` | The AI writer: a subject and body; saves nothing. |
| `POST library/templates/{id}/test-message` | A WhatsApp or SMS template to one number. |

Public, without signing in: `GET` and `POST /api/t/{token}` (kind `preferences`, `preferences.rs`), shown at
`/s/{token}` by `PublicPreferences.tsx`: a person switches each kind of email on or off and may say why.

## MCP tools (`mcp.rs`)

Reads: `search_message_log`, `get_message_delivery`, `get_messaging_dashboard`, `get_email_deliverability`,
`get_email_template_usage`, `preview_email`, `get_sending_rules`, `list_starter_templates`, `get_person_preferences`,
`get_preference_summary`, `get_otp_analytics`, `get_call_statistics`, `get_slack_summary`.

Writes (with a reason): `install_starter_templates`, `connect_fragment`, `draft_email`, `record_preference_change`; and, only
after the person confirms, `retry_messages`, `delete_log_rows`, `send_template_email`, `send_template_test`,
`update_sending_rules`, `reset_to_original`. The records of every module have the engine's own tools.

The calculations live in `rules.rs` with unit tests; `tests.rs` runs the routes end to end against MongoDB
(`TEST_MONGODB_URI`).

## Web (`web/src`)

One file per custom page with a `*.test.tsx` next to it; `schemas.ts` holds the form rules (the same messages the
server uses), `api.ts` and `deskApi.ts` the calls, and `LogTable.tsx` the table every log page shares. Run the tests with `npx vitest run --root portals/communications/web` from
`core/platform`.
