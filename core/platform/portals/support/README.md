# Support portal

`support.dashapp.cloud`: customer tickets with their conversation and first-reply times, callback requests, live
chat, FAQs and the questions people ask, learnings (help videos) with insights, reported problems, mail automation
and alerts.

- `portal.json`: 16 modules, KPIs, charts, sections and reactions.
- `server/`: the engine plus an `Extension` (`src/routes.rs`, logic and its unit tests in `src/rules.rs`,
  end-to-end tests in `src/tests.rs`).
- `web/`: the generated app plus pages of its own (`src/custom.tsx`), each with a vitest test next to it.

## Modules

| Module | What it holds |
| --- | --- |
| `tickets` | One per customer conversation: number (`ST-XXXXXX`), status, priority, category, channel, assignee, first-reply due time, rating. |
| `ticket-replies` | The conversation: customer messages, agent replies, internal notes and system lines. |
| `articles` | Knowledge base articles. |
| `callbacks` | Callback requests (`CB-XXXXXX`) and the call outcome (length, what was agreed). |
| `faqs`, `faq-submissions` | Published FAQs, and questions people asked (new, converted, ignored). |
| `learnings`, `learning-topics`, `learning-activity` | Help videos by topic, their counters, and every view, play, like, comment, save, share, download and rating. |
| `problems` | Report a Problem submissions (`RPT-000001`), device details and screenshots. |
| `mailboxes` | Support mailboxes and their rule: reply template, ticket or problem, reply time. |
| `outbox` | Every message Support wants sent: automatic replies, agent replies, updates, alerts. |
| `alert-rules` | Which event alerts which Slack channel, email, WhatsApp or SMS destination. |
| `chats`, `chat-messages` | Live chat sessions (`CH-XXXXXX`) and their messages. |
| `settings` | One record: first-reply hours by priority, reopen window and its time zone, the Report a Problem form, learning rules. |

## API of its own (`/api/o/:org/support/...`)

| Route | Does |
| --- | --- |
| `GET/PUT settings` | Read (everyone) or change (owners and admins) the settings, checked. |
| `POST tickets` | Opens a ticket: number, first-reply due time from the priority, first message, `ticket-created` alert. |
| `GET tickets/:id` | Ticket, conversation, first-reply state (`met`, `late`, `overdue`, `due-soon`, `on-track`) and reopen window. |
| `POST tickets/:id/replies` | `agent` reply (waits on the customer, stamps the first reply, queues an email), `note`, or `customer` message (reopens within the window). |
| `POST tickets/:id/status`, `/triage`, `/reopen`, `/feedback` | Status with a system line and customer update; priority (recomputes the due time), category, assignee; reopen with a reason; rating once, after resolution (2 or less alerts). |
| `GET tickets/:id/transcript` | Plain-text transcript. |
| `POST callbacks`, `callbacks/:id/outcome` | New request; `contacted` or `close` with minutes and conclusion. |
| `POST chats`, `GET chats/:id`, `POST chats/:id/{messages,claim,close,reopen,read,ticket}`, `GET chats/:id/transcript` | The live chat inbox: the first agent message picks the chat up, a visitor reopens a closed chat within the window, a chat becomes a ticket. |
| `POST faq-submissions`, `/:id/convert`, `/:id/ignore` | Ask, publish as an FAQ, set aside. |
| `POST problems` | Report a problem with the Settings categories and minimum length. |
| `POST learnings`, `PUT learnings/:id`, `POST learnings/:id/activity`, `GET insights?from&to&learning` | Learnings checked against the Settings rules; activity counted; insights over at most 366 days. |
| `PUT mailboxes/:id/rule`, `POST mail/preview`, `POST mail/inbound` | Mailbox rule (owners and admins), reply preview, and an email that arrived (new thread: ticket or problem plus auto-reply; known thread: added to its ticket). |

## Events

- Listens to `website.submissions.created` (contact and other forms): the reaction opens a ticket, the extension
  numbers it and puts the message in its thread.
- Listens to `communications.messages.updated` and `communications.slack-messages.updated` (sent or failed): the
  outbox record it came from gets the result.
- Sends `support.outbox.created` for every queued message. Communications' reactions deliver them: email, SMS and
  WhatsApp become `messages`, Slack becomes `slack-messages`, and the result comes back as above.

## Limits

- The reopen window counts calendar days in a fixed offset from UTC (Settings), not a named time zone.
- Video size and orientation cannot be checked for linked videos; length and format are.
- AI-worded replies are not available; the template is always used.
- Transcripts are plain text.
