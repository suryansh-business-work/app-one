# Communications portal

`communications.dashapp.cloud`: everything the organization says to people (email, SMS, WhatsApp, Slack, sign-in
codes and calls) and the logs of it. Nothing is sent from here: a message, Slack message or OTP request is saved
with status `queued`, Integrations sends it through the organization's connection, and a reaction copies the result
(status, provider, reference, error, link) back onto the record.

## Sections

| Group | Section | Kind | What it does |
| --- | --- | --- | --- |
| Messaging | Announcements, Outbox, All templates | module | Plain records; the Outbox is the `messages` module. |
| Email | Email dashboard | custom (`email-dashboard`) | Attempts, recipients, sent, skipped and failed over 1, 7 or 30 days; why nothing went out; templates that did not deliver; addresses failing again and again. |
| Email | Email templates | custom (`email-templates`) | HTML templates with a header/footer fragment, footer note, variables with samples, live preview, test send to one address, use counted from the log. |
| Email | Fragments | custom (`fragments`) | Reusable headers and footers, with a preview and the templates that use each. |
| Email | Email logs | custom (`email-logs`) | Every email by status, with its rendered HTML and values; a failed or skipped one can be queued again. |
| Email | Mail preferences | custom (`mail-preferences`) | Opt-outs by category and source, one person's preferences today, a change recorded by hand, the change log. |
| Email | Mail automation | module (`mailboxes`) | Mailboxes and the queue their mail opens; the mailbox itself is connected in Integrations. |
| Slack | Slack workspace | custom (`slack`) | Channels, each channel's messages and a composer that queues a post. |
| Slack | Slack logs | module (`slack-messages`) | Everything posted or tried. |
| OTP | OTP logs, OTP analytics | module, custom (`otp-analytics`) | Each code asked for; per-day traffic over up to 31 days. |
| Calls | Calls dashboard | custom (`calls-dashboard`) | Each carrier's calls, answer rate, talk time and cost; the AI agent's latency (average and 95th percentile). |
| Calls | All calls, Event log | module | Calls placed through Integrations (created by a reaction to its call deliveries) and their timelines. |

Every message obeys the mail preferences on its way to `queued`, whoever queues it (a person, a retry, another
portal's campaign): people who switched its category off are taken out of the recipients, and a message nobody is left
for is logged as `skipped` with the reason, which the source portal's reaction copies back. Email goes by the address,
WhatsApp by the number on the change (with or without the country code); required categories are always sent.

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

The calculations live in `rules.rs` with unit tests; `tests.rs` runs the routes end to end against MongoDB
(`TEST_MONGODB_URI`).

## Web (`web/src`)

One file per custom page with a `*.test.tsx` next to it; `schemas.ts` holds the form rules (the same messages the
server uses) and `api.ts` the calls. Run the tests with `npx vitest run --root portals/communications/web` from
`core/platform`.
