# Support portal

`support.dashapp.cloud`: customer tickets with their conversation and first-reply times, callback requests, live
chat, FAQs and the questions people ask, learnings (help videos) with insights, reported problems, mail automation
and alerts. Two kinds of page open without sign-in: `/s/<token>` (a customer rates a closed ticket) and
`/help/<organization>` (the public help page, once it is turned on in Settings).

- `portal.json`: 16 modules, KPIs, charts, sections and reactions.
- `server/`: the engine plus an `Extension`. `src/routes.rs` has the routes, `src/rules.rs` the logic and its unit
  tests, `table.rs` the server side tables, `transcripts.rs` and `docx.rs` the transcripts, `customers.rs` the
  customer history, `rating.rs` and `help.rs` the public pages, `ask.rs` the AI prompts, `mcp.rs` the MCP tools.
  End-to-end tests are in `src/tests.rs` and `src/more_tests.rs`.
- `web/`: the generated app plus pages of its own (`src/custom.tsx`), each with a vitest test next to it.

## Modules

| Module | What it holds |
| --- | --- |
| `tickets` | One per customer conversation: number (`ST-XXXXXX`), status, priority, category, channel, assignee, first-reply due time, rating. |
| `ticket-replies` | The conversation: customer messages, agent replies, internal notes and system lines. |
| `articles` | Knowledge base articles. |
| `callbacks` | Callback requests (`CB-XXXXXX`) and the call outcome (length, what was agreed). |
| `faqs`, `faq-submissions` | Published FAQs with a category, a topic and who they are for (the organization's own lists), and questions people asked (new, converted, ignored). |
| `learnings`, `learning-topics`, `learning-activity` | Help videos by topic, their counters, and every view, play, like, comment, save, share, download and rating. |
| `problems` | Report a Problem submissions (`RPT-000001`), device details and screenshots. |
| `mailboxes` | Support mailboxes and their rule: reply template, ticket or problem, reply time. |
| `outbox` | Every message Support wants sent: automatic replies, agent replies, updates, alerts. |
| `alert-rules` | Which event alerts which Slack channel, email, WhatsApp or SMS destination. |
| `chats`, `chat-messages` | Live chat sessions (`CH-XXXXXX`) and their messages. |
| `settings` | One record: first-reply hours by priority, reopen window and its time zone, the Report a Problem form, learning rules, and three switches that start off: WhatsApp updates to customers, the AI check of callback reasons, the public help page. |

## API of its own (`/api/o/:org/support/...`)

| Route | Does |
| --- | --- |
| `POST table/:module` | One page of the `tickets`, `callbacks` or `problems` table: search, column filters, sort and, for tickets, urgent and overdue first. |
| `GET/PUT settings` | Read (everyone) or change (owners and admins) the settings, checked. |
| `POST tickets` | Opens a ticket: number, first-reply due time from the priority, first message, `ticket-created` alert. |
| `GET tickets/:id` | Ticket, conversation, first-reply state (`met`, `late`, `overdue`, `due-soon`, `on-track`) and reopen window. |
| `POST tickets/:id/replies` | `agent` reply (waits on the customer, stamps the first reply, queues an email), `note`, or `customer` message (reopens within the window). |
| `POST tickets/:id/status`, `/triage`, `/reopen`, `/feedback` | Status with a system line and customer update; priority (recomputes the due time), category, assignee; reopen with a reason; rating once, after resolution (2 or less alerts). |
| `POST tickets/bulk` | One status, priority or assignee for many tickets: chosen ones, everything a table query matches, or a row range of it. Answers how many changed and why others could not. |
| `POST tickets/:id/rating-link` | A link the customer can rate a resolved or closed ticket with, once, within 30 days. |
| `GET tickets/:id/transcript?format=txt\|docx`, `POST tickets/:id/transcript/email` | The transcript without internal notes, as a text or Word file, or emailed to `to`. The same two exist for `chats/:id`. |
| `GET customer?email&phone` | Everything one customer asked: tickets, callbacks, chats, reported problems and questions, newest first, with their open tickets and average rating. |
| `POST callbacks`, `callbacks/:id/outcome` | New request; `contacted` or `close` with minutes and conclusion. |
| `POST callbacks/check` | AI says whether a callback reason is clear, and what to ask when it is not. |
| `POST chats`, `GET chats/:id`, `POST chats/:id/{messages,claim,close,reopen,read,ticket}` | The live chat inbox: the first agent message picks the chat up, a visitor reopens a closed chat within the window, a chat becomes a ticket. |
| `POST faq-submissions`, `/:id/convert`, `/:id/ignore` | Ask, publish as an FAQ, set aside. |
| `POST problems` | Report a problem with the Settings categories and minimum length. |
| `POST learnings`, `PUT learnings/:id`, `POST learnings/:id/activity`, `GET insights?from&to&learning` | Learnings checked against the Settings rules; activity counted; insights over at most 366 days. |
| `PUT mailboxes/:id/rule`, `POST mail/preview`, `POST mail/inbound`, `GET mail/threads?mailbox` | Mailbox rule (owners and admins), reply preview (worded by AI when the rule says so; the template when AI does not answer), the latest emails with what became of each, and an email that arrived (new thread: ticket or problem plus auto-reply; known thread: added to its ticket). |

### Without sign-in

| Route | Does |
| --- | --- |
| `GET/POST /api/t/:token` | The rating page behind `/s/:token`: the ticket's number and subject; 1 to 5 and a comment, once. |
| `GET /api/public/o/:org/support` | The help page's name and its Report a Problem form. Every route here answers 404 until Settings opens the page. |
| `GET .../faqs?q&audience&category`, `GET .../articles?q`, `GET .../articles/:id` | Shown FAQs and published articles. |
| `POST .../questions`, `.../problems`, `.../callbacks` | A visitor's question, problem report or callback request. |

Forms take 5 a minute from one address and 300 for one organization, reads 60 and 6000; past that the answer is 429.
A form whose hidden `website` box is filled is thanked and dropped.

## MCP tools

Every tool checks the same permissions as its route. The ones that change something ask for a reason; those marked *
also need a person's yes.

| Tools | For |
| --- | --- |
| `support_list`, `support_get_ticket`, `support_customer_history`, `support_transcript`, `support_mail_threads` | Reading a queue, one ticket, one customer, a transcript, the latest emails. |
| `support_open_ticket`, `support_reply_to_ticket`, `support_set_ticket_status`, `support_triage_ticket`, `support_reopen_ticket`, `support_change_tickets`*, `support_rating_link`, `support_email_transcript`* | Working on tickets. |
| `support_request_callback`, `support_check_callback_reason`, `support_record_call` | Callbacks. |
| `support_get_chat`, `support_reply_to_chat`, `support_close_chat`, `support_chat_to_ticket` | Live chat. |
| `support_publish_question`, `support_ignore_question`, `support_report_problem` | Questions and problem reports. |

The engine's record tools cover the other modules.

## Live updates

Pages listen to `/api/o/:org/live`: queues, the open ticket and the open chat reload when their records change, a new
chat plays a sound, and `support.assigned` tells one person they were given a ticket (they also get an email).

## Events

- Listens to `website.submissions.created` (contact and other forms): the reaction opens a ticket, the extension
  numbers it and puts the message in its thread.
- Listens to `communications.messages.updated` and `communications.slack-messages.updated` (sent or failed): the
  outbox record it came from gets the result. When a message to a ticket's customer failed or was skipped, the
  ticket's conversation says so once.
- Sends `support.outbox.created` for every queued message. Communications' reactions deliver them: email, SMS and
  WhatsApp become `messages`, Slack becomes `slack-messages`, and the result comes back as above.

## Limits

- The reopen window counts calendar days in a fixed offset from UTC (Settings), not a named time zone.
- Video size and orientation cannot be checked for linked videos; length and format are.
- Files in a reply are kept with the ticket. The customer's email says they were added but does not carry them.
- The help page has no captcha; the hidden box and the limits above stand in for it. Visitors cannot send screenshots.
- AI uses the organization's own connection in Integrations. Without one, replies use the template and callback reasons
  are taken as they are.
- Nothing reads a mailbox by itself yet: `POST mail/inbound` has to be called with each email.
