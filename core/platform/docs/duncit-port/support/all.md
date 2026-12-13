# Support portal: every screen (Duncit parity checklist)

This file lists everything Duncit's Support console does, so the dashapp `support` portal can match it in depth:
Rust extension and engine, React + MUI pages, and MCP. Each `- [ ]` line is one thing to build or check. Each line
names the Duncit file it comes from. Plain bullets under "dashapp today" say what already exists.

Duncit is read-only. These lists were made by reading its source only. No Duncit code was built or run, and no
Duncit MCP tool was called.

## Path abbreviations

| Short | Full path |
| --- | --- |
| `SUP/` | `duncit-all/portals/support/src/` |
| `PG/` | `duncit-all/portals/support/src/pages/` |
| `SRV/` | `duncit-all/server/src/modules/support/` |
| `CHAT/` | `duncit-all/server/src/microservices/chat/support/` |
| `MA/` | `duncit-all/server/src/modules/platform/mailAutomation/` |
| `SA/` | `duncit-all/server/src/modules/platform/slack/alerts/` |
| `MCP/` | `duncit-all/server/src/microservices/mcp/` |
| `PKG/` | `duncit-all/packages/` |
| `DA/` | `dashapp.cloud/core/platform/` |
| `DS/` | `dashapp.cloud/core/platform/portals/support/` |

## Scope

Included: every file under `SUP/` (126 files): `App.tsx`, `apollo.ts`, `main.tsx`, `theme.ts`, `components/`,
`config/`, `graphql/`, `lib/`, and every page folder (`DashboardPage`, `sos`, `callbacks`, `tickets`, `live-chat`,
`mail-automation`, `reported-problems`, `slack-alerts`, `faqs`, `tutorials`). Also included: the shared packages
these pages use (`PKG/table`, `PKG/dashboard`, `PKG/rich-text`, `PKG/tutorial-form`, `PKG/slack`) and the server code
behind them (`SRV/`, `CHAT/`, `MA/`, `SA/`) and the MCP catalog that turns them into tools (`MCP/catalog/`).

Not included: the member app's own support screens (they live in the Duncit app, not this console). The dashapp
customer side is the `client` portal. Lines below say where a console screen depends on it.

## Renames and dropped Duncit-only parts

| Duncit | dashapp |
| --- | --- |
| Bouncer SOS alert (raised from inside a pod) | Urgent alert: a customer's call for help with a message, a phone and a map location. Module `sos-alerts` (to add). Pod, host, venue and club context dropped. |
| Bouncer callback request (`CB-`) | `callbacks` |
| Support ticket (`ST-`) and its embedded messages | `tickets` + `ticket-replies` |
| Chat with Us session (`CH-`) and messages | `chats` + `chat-messages` |
| Reported problem (`DUN-RPT-000001`) | `problems` (`reportNo`) |
| Report a Problem config (singleton) | `settings` (problem form fields) |
| FAQ audience `APP` / `PARTNERS` | `faqs.audience` (to add): `customers` / `partners` |
| Partner FAQ topic `VENUE` / `HOST` / `PRODUCTS` | `faqs.topic` (to add): a configurable list in `settings` |
| FAQ super category (Duncit category tree, level `SUPER`) | `faqs.category` select |
| Tutorial (Learnings) | `learnings` |
| Tutorial topic | `learning-topics` |
| Tutorial likes, comments, views, saves, ratings, daily activity | `learning-activity` |
| Tutorial settings (singleton) | `settings` (learning rules) |
| Upload storage `AUTO` / `VPS` / `IMAGEKIT` | The engine's file storage. Dropped as a per-feature choice. |
| Mail Automation account (Gmail grant made in the Tech portal) | `mailboxes` (the rule) + Communications `mailboxes` and Integrations (the connection) |
| Mail ticket type `SUPPORT` / `GRIEVANCE` / `REPORT_PROBLEM` | `mailboxes.ticketType` `support` / `grievance` (Legal portal `grievances`) / `problem` |
| Slack alert routes, portal `SUPPORT`, six events | `alert-rules` + Communications `slack-messages` |
| Ticket source `APP` / `WEBSITE` / `EMAIL` / `STORE` | `tickets.channel` `app` / `web-form` / `email`. `STORE` (pet store) dropped. |
| Ticket category `GENERAL` `PAYMENT` `BOOKING` `SAFETY` `TECHNICAL` `OTHER` | `tickets.category` `question` `billing` `booking` `safety` `bug` `other` (+ `account`, `feature-request`) |
| Ticket status `OPEN` `PENDING` `RESOLVED` `CLOSED` | `open` `waiting-on-customer` `resolved` `closed` |
| Priority `HIGH` `MEDIUM` `LOW` | `urgent` `high` `medium` `low` |
| Chat status `OPEN` / `CLOSED` (shown as "Resolved") | `chats.status` `waiting` / `active` / `closed` |
| `SUPPORT_MANAGER` (FAQs, Learnings admin, mail rules) | Organization owner or admin (`canManage`) |
| `SUPPORT_USER` | Member |
| Feature flags `SUPPORT_FLAG.*` | Per-org switches in `settings` (to add) |
| socket.io rooms `admin:bouncers`, support agents, `support:<session>` | Engine realtime channel (to add) |

## How the Duncit console works on every page in scope

- [ ] Nav (`SUP/config/app-config.ts`): Dashboard; SOS Alerts; Callback Requests; Tickets; Chat with Us; FAQs
  (App FAQs, Partner FAQs, FAQ Submissions); Learnings (Videos, Topics, Insights, Settings); Mail Automation;
  Reported Problems (Problems, Settings); Slack alerts. `requiredRoles` are `SUPPORT_MANAGER` and `SUPPORT_USER`.
  Accent `#10b981`. Token key `support_token` (`SUP/lib/session.ts`).
- [ ] Routes (`SUP/App.tsx`): `/`, `/sos`, `/sos/:id`, `/callbacks`, `/callbacks/:id`, `/reported-problems`,
  `/reported-problems/settings`, `/reported-problems/:id`, `/tickets`, `/tickets/:id`, `/live-chat`,
  `/mail-automation`, `/faqs`, `/faqs/submissions`, `/partners/faqs`, `/learnings`, `/learnings/topics`,
  `/learnings/insights`, `/learnings/settings`, `/slack-alerts`. Every detail page has its own URL, which is what
  the Slack alert button opens.
- [ ] Every server list uses `DuncitTable` (`PKG/table/src/DuncitTable/`): typed column filters (text, number,
  date range, boolean, enum multi-select) with chips, per-column sort, server paging, a search box, a column
  chooser stored per `tableId` in localStorage, density, CSV or JSON export of the page or all rows, a Table API
  dialog, a change-log drawer, row selection with bulk delete, `onRowClick`, `externalFilters`, `toolbarActions`
  and `refetchRef`.
- [ ] Support list variables (`SUP/lib/supportTable.ts`): `search`, `page`, `page_size`, `sort_by`, `sort_dir`,
  `filters`; `priority_first` is lifted out of `externalFilters`. `relativeTime()` renders "5 min ago" cells.
- [ ] Server paging contract (`SRV/support.pagination.ts`): page at least 1, `page_size` 1 to 100 (default 25), sort
  only on an allowlisted field else the list default, `_id` as a tiebreaker so rows never repeat across pages,
  column filters only on allowlisted fields, search through an escaped regex. A ranked variant puts one enum
  order first (`paginateDocsRanked`).
- [ ] Realtime (`SUP/lib/useSupportSocket.ts`): socket.io with the token. Listens to `bouncer:sos_new` (plays a
  beep), `bouncer:sos_update`, `bouncer:callback_new`, `bouncer:callback_update`, `ticket:new`, `ticket:update`,
  `support_chat:session_new`, `support_chat:session_update`, `support_chat:message`, `support_typing`. Emits
  `join_support_session`, `leave_support_session`, `support_typing`. Agents join `admin:bouncers` on connect
  (`SRV/bouncer/bouncer.socket.ts`); chat rooms are in `CHAT/supportChat.socket.ts`.
- [ ] Status colours (`SUP/lib/statusMaps.ts`): ticket OPEN primary, PENDING warning, RESOLVED success, CLOSED
  default; priority HIGH error, MEDIUM warning, LOW default; SOS ACTIVE error, ACKNOWLEDGED warning, RESOLVED
  success; callback PENDING warning, CONTACTED primary, CLOSED default (label "Resolved"); source labels App,
  Website, Connected Mailbox (Pet Store dropped).
- [ ] Reference numbers (`CHAT/unifiedTickets.service.ts` `ticketNo`): prefix plus the tail of the record id, so
  they never collide: `ST-`, `CH-`, `SOS-`, `CB-`, `FAQ-`. Reported problems use a counter instead
  (`DUN-RPT-000001`, `SRV/feedback/feedback.model.ts` `nextReportNo`).
- [ ] Reopen window (`SRV/reopenWindow.ts`): a resolved ticket or chat can be reopened by the customer through the
  resolution day plus 2 more calendar days, counted in the app's IANA time zone (default Asia/Kolkata). Staff are
  never limited.
- [ ] Feature switches checked on the server: `TICKET_OPEN` (staff and `PAYMENT` tickets exempt), `TICKET_REOPEN`
  (staff exempt), `TICKET_RATING`, `SOS`, `CALLBACK_REQUEST`, `FAQ` (public lists answer empty when off),
  `LIVE_CHAT` (staff exempt), `TUTORIALS` (member actions only) (`SRV/*/*.resolver.ts`, `CHAT/supportChat.resolver.ts`).
- [ ] Slack alert post (`SA/slackAlert.message.ts`): an emoji per event, a header with the reference, a two-column
  facts grid, one button into the console path, and the full URL. Posting never throws; the outcome is logged.
- [ ] Shared pieces: `SUP/components/TranscriptMenu.tsx` (kebab: Download .txt, Download .docx, Email…; the email
  dialog needs an address), `SUP/lib/downloadTranscript.ts` (base64 to file), `SUP/components/AttachmentList.tsx`
  (image thumbnail, video player card, document chip with name, type and download),
  `SUP/components/FeedbackPanel.tsx` with `SUP/lib/feedbackScale.ts` (five faces, Very dissatisfied to Very
  satisfied, the label and the quoted comment), `SUP/components/RichTextEditor.tsx` (re-exports `PKG/rich-text`),
  `SUP/components/FormDialogActions.tsx`, `SUP/components/SupportStatCard.tsx`, `SUP/components/AppShell.tsx`.
- [ ] Toasts for every success and failure; every string goes through `t()`.

---

## 1. Dashboard (`dashboard`)

**Route:** `/`.
**Source:** `PG/DashboardPage.tsx`, `SUP/components/SupportStatCard.tsx`, `PKG/dashboard/src/DuncitDashboard.tsx`.
**Size:** 2 Duncit components (plus the shared dashboard package).

### Screen

- [ ] `DuncitDashboard` with id `support.overview`: the person can rearrange, hide and reset widgets; the layout is
  stored per person on the server (`PKG/dashboard/src/DuncitDashboard.tsx`).
- [ ] Six count cards, each a link to its list (`SupportStatCard.tsx`): active SOS alerts (`bouncerSosAlerts`
  status ACTIVE, `total`), pending callbacks, open tickets, open chats (`supportChatSessions` OPEN), new FAQ
  submissions (`faqSubmissions(status: NEW)`), learning views (`tutorialStats.total_views`) (`PG/DashboardPage.tsx`).
- [ ] Counts refresh live on the socket events above (`PG/DashboardPage.tsx`, `useSupportSocket`).

### Server

- [ ] Counts come from the list queries' `total` and from `tutorialStats` (`SRV/tutorial/tutorial.service.ts`).

### MCP

- Duncit: no dashboard tool; the list tools give the counts.
- [ ] dashapp has `summary` (engine) for the portal's KPIs. Check that it returns every support KPI, including a
  new `sos-active` KPI.

### dashapp today: shallow

- The `overview` section shows KPIs `open`, `urgent`, `callbacks`, `chats-waiting`, `overdue`, `resolution-rate`,
  `satisfied`, `problems-open`, `faq-questions`, `learning-views`, `articles` and eight widgets
  (`DS/portal.json`).
- [ ] No SOS count (no module).
- [ ] KPI tiles must open their filtered list, as Duncit's cards do.
- [ ] No per-person layout (move, hide, reset) and no live refresh.

---

## 2. SOS alerts (`sos-alerts`)

**Routes:** `/sos`, `/sos/:id`.
**Source:** `PG/sos/SosListPage.tsx`, `PG/sos/SosTable.tsx`, `PG/sos/SosDetailsPage/index.tsx`,
`SosDetailsPage.tsx`, `SosAlertCard.tsx`, `SUP/graphql/bouncer.ts`.
**Size:** 5 components.
**Dropped:** the pod, host, venue and club on the alert, the host push, the "pod" column and fields. Kept: an
urgent alert from a customer, with message, phone and location, that support acknowledges and resolves.

### Screen: SOS list

- [ ] Columns: `ticket_no` (`SOS-XXXXXX`), user name, contact phone, status chip (ACTIVE, ACKNOWLEDGED,
  RESOLVED), created (relative). Pod column dropped (`PG/sos/SosTable.tsx`).
- [ ] Search "message or phone"; default sort `created_at` desc; sortable `created_at`, `status`, `ticket_no`,
  `contact_phone`; column filters `ticket_no`, `contact_phone`, `status`, `created_at` (`SRV/bouncer/bouncer.service.ts`
  `BOUNCER_SORTABLE`, `BOUNCER_FILTERABLE`).
- [ ] Row click opens `/sos/:id`. The list refetches on `bouncer:sos_new` / `bouncer:sos_update`, and a new alert
  plays a beep (`SUP/lib/useSupportSocket.ts`).

### Screen: SOS detail

- [ ] Card: user name, `ticket_no` chip, status chip, relative time, the message in italics, a `tel:` link, a
  "Google Maps" link built from `lat,lng` when the phone sent a fix (`PG/sos/SosDetailsPage/SosAlertCard.tsx`).
- [ ] Actions: **Acknowledge** (only while ACTIVE) and **Mark resolved** (while not RESOLVED). Back link; not-found
  state; live refresh (`PG/sos/SosDetailsPage/SosDetailsPage.tsx`).

### Server

- [ ] Fields (`SRV/bouncer/bouncer.model.ts`): `ticket_no`, `user_id`, `location {lat, lng, accuracy}`, `message`
  (at most 500), `contact_phone` (from the profile, extension plus number), `status` (default ACTIVE),
  `acknowledged_by/at`, `resolved_by/at`, timestamps.
- [ ] Raise (`raiseSos`): customer only; stamps `SOS-`; emits `bouncer:sos_new`; posts Slack `SUPPORT_SOS` with
  user, phone and map link (`SRV/bouncer/bouncer.slack.ts`). Gated by the `SOS` switch.
- [ ] Acknowledge: refused once RESOLVED ("Already resolved"); stamps who and when. Resolve: stamps who and when,
  and fills the acknowledgement if it was skipped. Both emit `bouncer:sos_update`.
- [ ] The customer can read their own open alert (`getMyActiveSos`: newest ACTIVE or ACKNOWLEDGED).
- [ ] Support phone for the app's "call us" button (`bouncerSupportTarget`, from branding `support_phone`).

### MCP

- Duncit (category `pods`, `MCP/catalog/categories.ts` `bouncerTypeDefs`): `pods_bouncer_sos_alerts`,
  `pods_bouncer_sos_alert`, `pods_acknowledge_bouncer_sos`, `pods_resolve_bouncer_sos`, `pods_raise_bouncer_sos`,
  `pods_my_active_bouncer_sos`, `pods_bouncer_support_target`.
- [ ] dashapp: `list_records` / `get_record` on `sos-alerts` once the module exists.
- [ ] dashapp needs `support_acknowledge_sos` and `support_resolve_sos` write tools (reason required), because the
  module must be `writes: extension`.

### dashapp today: missing

- [ ] No `sos-alerts` module, route, page, KPI or alert event. Add `sos-raised` to `rules::ALERT_EVENTS`
  (`DS/server/src/rules.rs`).
- [ ] A public or client-portal way to raise one (customer side, through an event from `client`).

---

## 3. Callback requests (`callbacks`)

**Routes:** `/callbacks`, `/callbacks/:id`.
**Source:** `PG/callbacks/CallbacksListPage.tsx`, `CallbacksTable.tsx`, `CallbackDetailsPage.tsx`, `SUP/graphql/bouncer.ts`.
**Size:** 3 components.
**Dropped:** the pod on the request and in the Slack post.

### Screen: callback list

- [ ] Columns: `ticket_no` (`CB-`), user, contact phone, reason (not sortable, not filterable), status (PENDING,
  CONTACTED, CLOSED shown as "Resolved"), created (relative) (`PG/callbacks/CallbacksTable.tsx`).
- [ ] Search "reason or phone"; default sort `created_at` desc; same sort and filter allowlists as SOS. Live
  refresh on `bouncer:callback_new` / `bouncer:callback_update`. Row click opens the detail.

### Screen: callback detail

- [ ] Header: user, `ticket_no`, status, relative time, `tel:` link, Reason, and the outcome line
  "N min · conclusion" (`PG/callbacks/CallbackDetailsPage.tsx`).
- [ ] Outcome form while not CLOSED: duration in minutes (number, at least 0) sent as seconds
  (`round(min × 60)` when above 0, else null); conclusion trimmed, or null when empty.
- [ ] **Mark contacted** (only while PENDING) and **Close**. Both send the outcome.

### Server

- [ ] Request (`requestCallback`): the profile must have a phone ("No phone number on profile"); the reason is
  optional (at most 500) but a typed one is checked by AI and refused with "Please enter a valid reason for your
  callback request." (`aiValidateCallbackReason`, `duncit-all/server/src/modules/moderation/moderation.ai.ts`);
  stamps `CB-`; emits `bouncer:callback_new`; Slack `SUPPORT_CALLBACK`. Gated by `CALLBACK_REQUEST`.
- [ ] Contacted: CONTACTED, stamps who and when, applies the outcome (seconds at least 0, rounded; conclusion
  trimmed, at most 1000). Close: CLOSED, stamps contacted if missing, applies the outcome
  (`SRV/bouncer/bouncer.service.ts` `applyCallbackOutcome`).
- [ ] The customer's own list, newest first, at most 200 (`listMyCallbacks`).

### MCP

- Duncit: `pods_bouncer_callback_requests`, `pods_bouncer_callback_request`, `pods_mark_bouncer_callback_contacted`,
  `pods_close_bouncer_callback`, `pods_request_bouncer_callback`, `pods_my_callback_requests`.
- [ ] dashapp has `list_records` / `get_record` on `callbacks`.
- [ ] dashapp needs `support_record_callback_outcome` (status contacted or closed, minutes, conclusion, reason)
  over `callbacks/{id}/outcome`, and `support_request_callback` over `POST callbacks`.

### dashapp today: shallow

- Module `callbacks`, `POST callbacks` (numbered `CB-`), `callbacks/{id}/outcome`, the alert event
  `callback-requested` (`DS/server/src/routes.rs` `request_callback`, `callback_outcome`). Page with a status
  filter, a new-request dialog, and a detail with minutes, conclusion, Mark contacted and Close
  (`DS/web/src/Callbacks.tsx`).
- [ ] The list has no server paging, column sort, column filters, phone or reason search, or relative time.
- [ ] No AI check on a typed reason (through the `ai` portal, by event).
- [ ] No live refresh; no MCP domain tools.

---

## 4. Ticket queue and new ticket (`tickets-queue`)

**Route:** `/tickets`.
**Source:** `PG/tickets/TicketsListPage/index.tsx`, `NewTicketDialog.tsx`, `TicketsTable/index.tsx`,
`TicketsTable/TicketsTable.tsx`, `TicketsTable/columns.tsx`, `SUP/graphql/tickets.ts`, `SUP/lib/supportTable.ts`.
**Size:** 5 components.
**Dropped:** source `STORE` (pet store) and `SRV/ticket/ticket.fromStore.ts`; `pod_id` / `pod_title`.

### Screen: ticket list

- [ ] Columns (`TicketsTable/columns.tsx`): `ticket_no` (monospace, not sortable), subject (text filter), user (not
  sortable), category (enum: GENERAL, PAYMENT, BOOKING, SAFETY, TECHNICAL, OTHER), source (enum: App, Website,
  Connected Mailbox), status (enum), priority (enum), last message (relative, default sort desc), created (date,
  hidden by default).
- [ ] Toolbar **Sort** select "priority first": none, HIGH, MEDIUM or LOW. The chosen priority leads, the others
  follow by severity, and the column sort applies inside each band (`SRV/ticket/ticket.service.ts`
  `PRIORITY_FIRST_ORDER`, `SRV/support.pagination.ts` `paginateDocsRanked`). It changes the display order only.
- [ ] Toolbar **New ticket** button. Row click opens `/tickets/:id`. Live refresh on `ticket:new` / `ticket:update`.

### Dialog: new ticket

- [ ] Subject (required); category select (default GENERAL); description in the rich-text editor (required: its
  plain text must not be empty); attachments (folder `/support/tickets`, images, video and documents). **Create** is
  disabled until subject and body are filled (`NewTicketDialog.tsx`).
- [ ] On success the dialog closes and the new ticket opens (`TicketsListPage/index.tsx` `onCreated`).

### Server

- [ ] List (`ticketService.list`): `status`, `assignee_id`, search on subject; sortable `last_message_at`,
  `created_at`, `status`, `priority`, `subject`, `category`, `source`; filterable subject, category, source,
  status, priority, `last_message_at`, `created_at`; default `last_message_at` desc. Staff only.
- [ ] Create (`createTicket`): subject and message required (trimmed); category default GENERAL; priority MEDIUM;
  status OPEN; first message stores `body_html`, `body_text` and attachments. A `payment_id` is kept only when it
  is one of the raiser's own payments (`ownPaymentId`); otherwise it is dropped, not refused.
- [ ] After create: emit `ticket:new`, post Slack `SUPPORT_TICKET` (subject plus first message; user, email,
  phone, category, priority, source) (`SRV/ticket/ticket.slack.ts`), and tell the raiser on WhatsApp and email
  (`SUPPORT_TICKET_CREATED`).
- [ ] Gated by `TICKET_OPEN`, except for staff and for `PAYMENT` tickets ("a money problem must always reach support").
- [ ] Website form to ticket (`SRV/ticket/ticket.fromContact.ts`): source WEBSITE, attached to the account whose
  email matches, else `guest_name` / `guest_email`; subject default "Message from the website"; Slack announce;
  returns the ticket id so the submission records it.

### MCP

- Duncit (category `support`): `support_tickets`, `support_create_ticket`, `support_my_tickets`.
- [ ] dashapp has `list_records` on `tickets` (filters, sort, paging) but no priority-first order.
- [ ] dashapp needs `support_open_ticket` over `POST tickets` (subject, category, priority, customer, email, body).

### dashapp today: shallow

- Queue with search, status, priority and all/mine; `NewTicketDialog`; `POST tickets` numbers `ST-`, sets SLA due
  times and writes the first reply; the website reaction opens a ticket (`DS/web/src/Tickets.tsx`,
  `DS/server/src/routes.rs` `open_ticket_route`, `start_ticket`, `DS/server/src/main.rs`).
- [ ] The queue is a plain table: no paging, column sort, column filters, column chooser, density or export.
- [ ] No priority-first ordering; no Source (`channel`) column; no relative "last message" column.
- [ ] The new-ticket dialog has no rich text and no attachments.
- [ ] No `payment` link on a ticket (set from Finance through an event, never a cross-portal read).
- [ ] Website tickets are not matched to an existing customer account by email.
- [ ] No acknowledgement to the raiser on create; no live refresh.

---

## 5. Ticket detail page (`ticket-detail`)

**Route:** `/tickets/:id`.
**Source:** `PG/tickets/TicketDetailPage/index.tsx`, `TicketHeader.tsx`, `TicketInfoPanel.tsx`,
`TicketUserDetails.tsx`, `TicketThread.tsx`, `MessageBubble.tsx`, `TicketComposerArea.tsx`,
`groupTicketMessages.ts`, `useTicketActions.ts`, plus `SUP/components/TranscriptMenu.tsx`, `AttachmentList.tsx`,
`FeedbackPanel.tsx`, `RichTextEditor.tsx`.
**Size:** 13 components.

### Screen

- [ ] Header (`TicketHeader.tsx`): `ticket_no` eyebrow and subject; **Reopen** icon when RESOLVED or CLOSED, else a
  **Mark resolved** icon behind a confirm dialog; the transcript menu; a priority select; a status select.
- [ ] Info panel (`TicketInfoPanel.tsx`): a 340 px right column on large screens, collapsible on narrow ones.
  Status, priority and category chips; payment id row (monospace) when linked; the raiser's details.
- [ ] Raiser details (`TicketUserDetails.tsx`): avatar, name, "Ticket raised by", email or `guest_email` with a
  Verified chip and an email-check button, phone with a Verified chip, city/state/country, joined date, user id, and
  a link to the person's admin page (dashapp: the customer record).
- [ ] Thread (`TicketThread.tsx`, `groupTicketMessages.ts`): day separators (Today, Yesterday, date);
  `role="log"`; a feedback panel at the top once resolved; a jump-to-latest button when more than 80 px from the
  bottom.
- [ ] Bubbles (`MessageBubble.tsx`): SYSTEM messages as a centred chip; staff on the right, the raiser on the left;
  rich-text body shown read-only; attachments through `AttachmentList`; Sent (one tick) or Seen (two ticks) on
  staff messages, against `user_last_read_at`.
- [ ] Composer (`TicketComposerArea.tsx`):
  - OPEN or PENDING: rich-text composer (min height 96, max 220, scrolls) with attachments and **Send**.
  - RESOLVED: a success notice and a full-width **Close ticket** button behind a confirm.
  - CLOSED: a lock notice; read-only.
- [ ] Opening the page marks it read (`markTicketRead`). Live refresh on `ticket:update`. Snackbar notices.
- [ ] Transcript menu: Download .txt, Download .docx, Email (address required, DOCX by default).

### MCP

See group 6.

### dashapp today: shallow

- `TicketPage`: conversation, a reply / internal note toggle, status, priority, category and assignee, details
  `KeyValues`, a reopen dialog with a reason, a feedback dialog and a plain-text transcript link
  (`DS/web/src/Tickets.tsx`). dashapp adds internal notes and SLA times, which Duncit lacks.
- [ ] No rich text in the composer or the bubbles; no attachments in the composer; no attachment cards.
- [ ] No day separators, Sent/Seen ticks, jump-to-latest or `role="log"`.
- [ ] No feedback panel with the five-face scale on the thread.
- [ ] No confirm before Resolve or Close; no composer states for resolved (only Close) and closed (read-only).
- [ ] No raiser side panel (avatar, verified flags, location, joined date, link to the customer).
- [ ] No payment row; no DOCX; no email-the-transcript; no live refresh; no toasts.
- [ ] The page is opened through a query parameter (`DS/web/src/common.tsx` `useParam`); it needs a stable URL
  for alert links.

---

## 6. Ticket rules, notifications and transcripts (`ticket-lifecycle`)

**Source:** `SRV/ticket/ticket.service.ts`, `ticket.resolver.ts`, `ticket.model.ts`, `ticket.schema.ts`,
`SRV/reopenWindow.ts`, `SRV/transcript.ts`, `MA/mailAutomation.outbound.ts`, `SUP/graphql/tickets.ts`,
`SUP/lib/downloadTranscript.ts`.
**Size:** 2 components (the query file and the download helper).

### Server

- [ ] Model (`ticket.model.ts`): subject at most 200; `guest_name` at most 120; `guest_email` lower-case, at most
  160; `payment_id`; `rating` 1 to 5; `feedback_comment` at most 1000; `feedback_at`; `user_last_read_at`,
  `agent_last_read_at`; `resolved_at`; messages (author id, role USER/AGENT/SYSTEM, `body_html`, `body_text`,
  attachments, time). Indexes `{status, last_message_at}` and `{payment_id, user_id}`.
- [ ] Access (`ticket.resolver.ts`): staff see every ticket; a customer only their own ("Ticket not found"
  otherwise).
- [ ] Reply (`replyToTicket`): text required. Staff always may; the raiser only on their own ticket, and not on a
  resolved one after the reopen window ("…the 3-day window has passed. Please raise a new ticket.").
- [ ] Status after a reply: a staff reply moves OPEN to PENDING; a raiser reply moves PENDING, RESOLVED or CLOSED
  back to OPEN and clears `resolved_at`.
- [ ] A support account that raised the ticket itself speaks as the customer on it (`actsAsAgent`,
  `authorRoleOf`).
- [ ] EMAIL tickets: the staff reply is sent from the same connected mailbox, threaded on the same conversation.
  If the send fails, a SYSTEM note says "This reply was saved to the ticket but could NOT be emailed to …: reason"
  (`emailAgentReply`, `MA/mailAutomation.outbound.ts`).
- [ ] App and website tickets: the raiser is told on WhatsApp and email (`SUPPORT_TICKET_UPDATED`) only for the
  first staff reply they have not seen; a burst of replies is one ping (`isFirstUnseenAgentReply`).
- [ ] Mark read: stamps the acting side's read time and pushes the update, so the other side's ticks flip live.
- [ ] Status change (`updateStatus`): RESOLVED or CLOSED stamps `resolved_at`, others clear it. RESOLVED emails
  "Resolved" (template `support-ticket-resolved`); CLOSED emails "How did we do" with a rating link
  (`support-feedback`). Links: `/support/tickets?ticket=ST-…` and `&rate=1`.
- [ ] Resolve (`resolve`): raiser or staff; SYSTEM bubble "Ticket marked resolved by NAME."; email.
- [ ] Reopen: staff any time; the raiser within the window; a message "Re-opened this ticket. Reason: …"; OPEN;
  email `support-ticket-reopened`. Gated by `TICKET_REOPEN` for customers.
- [ ] Assign: sets or clears the assignee; on assign the raiser is told "in progress" (`SUPPORT_TICKET_IN_PROGRESS`).
- [ ] Feedback: raiser only; ticket must be RESOLVED or CLOSED; once only; rating 1 to 5; comment trimmed. Gated
  by `TICKET_RATING`.
- [ ] System resolve (`systemResolve`): another module (a refund that landed) adds a SYSTEM bubble and resolves an
  open ticket; an already resolved one only gains the bubble, so the raiser is not mailed twice.
  `findOpenForPayment` reuses an open ticket about the same payment.
- [ ] Transcript (`SRV/transcript.ts`): title, header rows (Ticket, Subject, User with phone, Status, Started,
  Generated), lines `[time] who: body`, "[N attachment(s)]" for attachment-only messages; TXT or DOCX; file name
  `support-ST-XXXXXX.txt|.docx`. Email transcript checks the address and attaches the file (DOCX by default).
- [ ] Every change emits `ticket:update` to staff and to the raiser.

### MCP

- Duncit (category `support`, one tool per GraphQL field, `MCP/catalog/naming.ts`): `support_tickets`,
  `support_ticket`, `support_my_tickets`, `support_ticket_transcript`, `support_create_ticket`,
  `support_reply_to_ticket`, `support_update_ticket_status`, `support_update_ticket_priority`,
  `support_mark_ticket_read`, `support_reopen_ticket`, `support_resolve_ticket`, `support_submit_ticket_feedback`,
  `support_assign_ticket`, `support_email_ticket_transcript`.
- [ ] dashapp has `list_records` / `get_record` on `tickets` and `ticket-replies`. Generic writes are refused
  because `tickets` is `writes: extension`.
- [ ] dashapp needs: `support_get_ticket` (ticket, replies, customer), `support_reply_to_ticket` (reply or note),
  `support_set_ticket_status`, `support_triage_ticket` (priority, category, assignee), `support_reopen_ticket`,
  `support_mark_ticket_read`, `support_ticket_transcript` (txt or docx file link), `support_email_ticket_transcript`.

### dashapp today: shallow

- Reply rules, status moves after a reply, the reopen window, SLA first response and due times, reopen with a
  reason, feedback, triage, a plain-text transcript, and email to the raiser on every staff reply and on resolved
  and closed (`DS/server/src/routes.rs` `add_reply`, `ticket_status`, `ticket_reopen`, `ticket_feedback`,
  `ticket_transcript`; `DS/server/src/rules.rs`).
- [ ] The reopen window uses a fixed UTC offset (`settings.utcOffsetMinutes`); Duncit uses an IANA zone, so
  daylight saving is right.
- [ ] Every staff reply is emailed; Duncit sends only the first unseen one. No WhatsApp leg; no "in progress" on
  assign; the closed email has no rating link.
- [ ] A failed email for an EMAIL ticket does not come back as a note on the ticket.
- [ ] No read stamps (`agentLastReadAt`, `customerLastReadAt`) or mark-read route for tickets.
- [ ] No "resolve by system" event from Finance (refund landed); no reuse of an open ticket per payment.
- [ ] No DOCX and no email-the-transcript.
- [ ] No support MCP tools (the engine hook `Extension::mcp_tools` exists in `DA/engine/src/extension.rs`; the
  support extension registers none).

---

## 7. Live chat console (`live-chat`)

**Route:** `/live-chat` (tab and `?session=` in the URL).
**Source:** `PG/live-chat/LiveChatPage/index.tsx`, `SessionInbox.tsx`, `SessionFilter.tsx`, `ChatPane.tsx`,
`ChatHeader.tsx`, `ChatThread.tsx`, `JumpToLatestFab.tsx`, `useChatActions.ts`, `useDeepLinkedSession.ts`,
`useSessionList.ts`, `useSessionMessages.ts`, `PG/live-chat/SessionList.tsx`, `ChatComposer.tsx`,
`CreateUserDialog.tsx`, `ChatMessages/index.tsx`, `MessageBubble.tsx`, `MessageTicks.tsx`, `groupByDay.ts`.
**Size:** 18 components.

### Screen: inbox

- [ ] Two panes, height `calc(100dvh - 150px)` (`LiveChatPage/index.tsx`).
- [ ] Inbox 300 px wide (`SessionInbox.tsx`): title, a **Create user** icon, tabs OPEN and CLOSED ("Resolved") kept
  in the URL, a search box debounced 350 ms, the session list, and paging 10, 25 or 50.
- [ ] Session row (`SessionList.tsx`): avatar with an unread badge (max 9), name, last-message preview; unassigned
  or new sessions get a warning border and a NEW chip; resolved sessions a chip.
- [ ] Choosing a session joins its socket room and leaves the previous one, clears the NEW mark, claims it when
  nobody holds it and it is not closed, and marks it read (`useChatActions.ts`).
- [ ] Deep link `?session=<id>` (the Slack alert's button) opens that session (`useDeepLinkedSession.ts`).

### Screen: conversation

- [ ] Header (`ChatHeader.tsx`): avatar, name, `ticket_no` · phone; **Resolve** (with a confirm) or **Re-open**; the
  transcript menu.
- [ ] Thread (`ChatThread.tsx`, `useSessionMessages.ts`): loads the latest page (`CHAT_HISTORY_PAGE`), loads older
  pages on scroll-up with a `before` cursor; stays at the bottom unless the agent scrolled up (80 px), except for
  their own message; a resolved banner; the feedback panel; "typing…" for 2.5 s; a jump-to-latest button.
- [ ] Messages (`ChatMessages/`): day groups; SYSTEM chips; bubbles with an "AI" chip on assistant messages; ticks
  pending, sent, seen (`MessageTicks.tsx`).
- [ ] Composer (`ChatComposer.tsx`): attachments (at most 3, folder `/support/chat`); a microphone with a voice strip
  (speech to text); multi-line up to 4 rows; Enter sends; typing signal throttled to one per 1500 ms; hidden when
  closed. Send needs text or an attachment.
- [ ] Create user dialog (`CreateUserDialog.tsx`): first name (required), last name, email (required), phone
  extension, phone, temporary password (required, at least 8). Shows success and errors.

### MCP

See group 8.

### dashapp today: shallow

- Tabs waiting, active and closed; 15-second polling; `ChatPane` with pick up, close, reopen, make a ticket and a
  plain-text transcript (`DS/web/src/LiveChat.tsx`). "Make a ticket" is a dashapp extra.
- [ ] No realtime (rooms, typing, live messages); polling only.
- [ ] No search, paging, unread badge, NEW highlight or warning border; tab not in the URL; no `?session=` deep link.
- [ ] No day groups, ticks, AI chip, SYSTEM chips, jump-to-latest, scroll-up history or stick-to-bottom.
- [ ] Composer has no attachments, voice input, Enter-to-send rule or typing signal.
- [ ] No confirm on Resolve; no feedback panel; no DOCX or email transcript.
- [ ] No Create user dialog (an account is made in the Admin portal; the dialog must call it through an event or
  its API, not a cross-portal read).

---

## 8. Chat rules, AI first responder and notifications (`chat-lifecycle`)

**Source:** `CHAT/supportChat.service.ts`, `supportChat.resolver.ts`, `supportChat.schema.ts`, `supportChat.model.ts`,
`supportChat.ai.ts`, `supportChat.notify.ts`, `supportChat.socket.ts`, `supportChat.typing.ts`,
`supportChat.slack.ts`, `unifiedTickets.service.ts`, `SUP/graphql/supportChat.ts`, `SUP/lib/useSupportSocket.ts`.
**Size:** 2 components.

### Server

- [ ] Session fields (`supportChat.model.ts`): user, agent, status OPEN/CLOSED, `last_message_at`,
  `last_message_preview`, `unread_for_agent`, `unread_for_user`, both read times, `ai_active`, `handed_off`,
  rating 1 to 5, feedback comment (at most 1000), `feedback_at`, `resolved_at`. Message: session, sender, role
  USER/AGENT/SYSTEM, text, attachments, `is_ai`.
- [ ] Start (`start`): one OPEN session per customer is reused; a new one is AI-first only when an AI key is set,
  and then opens with the assistant's greeting; emits `support_chat:session_new`; Slack `SUPPORT_CHAT`. Gated by
  `LIVE_CHAT` for customers.
- [ ] Send (`sendMessage`): text or attachment required; owner or staff only. The first staff message claims the
  session with a SYSTEM bubble "Picked up by NAME". Unread goes up for the other side; while the AI is answering,
  staff unread is not raised. A customer message reopens a CLOSED session.
- [ ] AI reply (`generateAiReply`, `supportChat.ai.ts`): uses the last 40 messages, prompt `support.assistant`,
  temperature 0.3, at most 300 tokens, JSON `{reply, handoff}`. On error, an empty reply or `handoff: true`, it
  hands off: `ai_active` false, `handed_off` true, staff unread up, and a SYSTEM notice. Stops once a person holds
  the session.
- [ ] Claim (`claim`): no-op when someone already holds it.
- [ ] Resolve: CLOSED, `resolved_at`, SYSTEM "Chat marked resolved by support / the user." Close (staff only) is
  the same without the owner path.
- [ ] Reopen: customers within the reopen window ("…Please start a new chat."), staff any time; OPEN; clears
  `resolved_at`; raises staff unread when a person was involved; SYSTEM "Chat re-opened by X. Reason: …".
- [ ] Mark read zeroes the reader's unread and stamps their read time. Feedback: owner, closed only, once, 1 to 5.
- [ ] Lists: sessions by status, search on the last preview, sort `last_message_at` / `created_at` / `status`, paging;
  messages newest page with `limit` (at most 200) and a `before` cursor.
- [ ] The customer's latest session comes back only inside the reopen window (`getMine`).
- [ ] Push to the customer on a staff or AI reply, unless they are watching the session or muted it; one push per
  message; one notification per session on the phone (`supportChat.notify.ts`).
- [ ] Typing payload: session, user, role AGENT or USER, name (`supportChat.typing.ts`).
- [ ] Transcript and email transcript, as for tickets, numbered `CH-`.
- [ ] Unified history for the customer: tickets, SOS, callbacks and chats in one list (`unifiedTickets.service.ts`).
- [ ] Create user for a caller (`supportCreateUser`): its own validator (no WhatsApp code or birthday); the agent
  gets the profile, never a session.

### MCP

- Duncit (category `support`): `support_support_chat_sessions`, `support_support_chat_messages`,
  `support_my_support_chat`, `support_my_unified_support_tickets`, `support_support_chat_transcript`,
  `support_start_support_chat`, `support_send_support_chat_message`, `support_close_support_chat`,
  `support_resolve_support_chat`, `support_reopen_support_chat`, `support_submit_support_chat_feedback`,
  `support_email_support_chat_transcript`, `support_mark_support_chat_read`, `support_claim_support_chat`.
  `supportCreateUser` takes a password, which the catalog keeps out (`MCP/catalog/denylist.ts`).
- [ ] dashapp has `list_records` / `get_record` on `chats` and `chat-messages`.
- [ ] dashapp needs `support_send_chat_message`, `support_claim_chat`, `support_close_chat`, `support_reopen_chat`,
  `support_mark_chat_read`, `support_chat_to_ticket`, `support_chat_transcript`.

### dashapp today: shallow

- `POST chats`, messages, claim, close, reopen, read, escalate to a ticket, transcript; `unread`, `rating`,
  `feedback` fields (`DS/server/src/routes.rs` `start_chat` to `chat_transcript`).
- [ ] No AI first responder or hand-off (through the `ai` portal, by event), and no `ai`/`handedOff` fields.
- [ ] One `unread` count instead of one per side; no read times for ticks.
- [ ] No customer push; no "is watching" check; no mute.
- [ ] No cursor paging for messages; no attachments on chat messages in the page.
- [ ] No DOCX, no email transcript; no unified customer history (client portal).

---

## 9. Mail automation rules (`mail-automation`)

**Route:** `/mail-automation`.
**Source:** `PG/mail-automation/index.tsx`, `MailboxRulesTable.tsx`, `MailboxStep.tsx`, `ReplyMessageStep.tsx`,
`TicketTypeStep.tsx`, `RecentThreads.tsx`, `mail-automation-rule/index.ts`, `mail-automation-rule.form.tsx`,
`mail-automation-rule.types.ts`, `useMailAutomationRule.ts`, `SUP/graphql/mail-automation.ts`.
**Size:** 10 components.

### Screen: mailbox list

- [ ] Client-side table (`MailboxRulesTable.tsx`): email; state chip (Not connected = error, Paused = warning,
  Active = success); Opens (SUPPORT, GRIEVANCE, REPORT_PROBLEM); Replies in (`sla_label`); Writer (AI or template);
  **Configure**. Connecting a mailbox is not here (Tech portal).

### Dialog: rule wizard

- [ ] Opens from Configure; only Save or Close dismiss it (no backdrop close). A three-step stepper: Mailbox,
  Message, Ticket. Clicking a step only goes back; **Next** validates that step's fields; submit only on the
  last step (`mail-automation-rule.form.tsx`, `useMailAutomationRule.ts`).
- [ ] Step 1 (`MailboxStep.tsx`): the mailbox (read-only), a "not connected" alert, the Active switch, and the
  thread rule text (only the first message on a thread gets a ticket and a reply).
- [ ] Step 2 (`ReplyMessageStep.tsx`): reply template (multi-line, 7 rows) with token chips `{{ticket_no}}`
  (required), `{{sender_name}}`, `{{sla}}`, `{{subject}}`, `{{mailbox}}`; AI switch with a hint; **Preview**
  (validates the template only) shows the text and whether AI wrote it.
- [ ] Step 3 (`TicketTypeStep.tsx`): ticket type radios with hints; SLA minimum and maximum hours, 1 to 720, min at
  most max; a live label ("N hours" or "a-b hours").
- [ ] Recent threads (when editing, `RecentThreads.tsx`, limit 100): ticket number chip, from, subject with an AI
  icon, status (Replied at, "Reply failed: reason", Pending), received.

### Server

- [ ] Rule (`MA/mailAutomation.service.ts` `updateRule`): template not empty and must contain `{{ticket_no}}`;
  hours 1 to 720, min not above max; pausing is not disconnecting. Preview applies the unsaved input to a copy.
- [ ] Roles (`MA/mailAutomation.resolver.ts`): connect and disconnect are Communications; the rule is Support
  managers; both read the list.
- [ ] Polling every 2 minutes per active, connected mailbox; the first message on a thread claims the thread
  (unique mailbox + thread) and opens a SUPPORT ticket, a GRIEVANCE or a problem report; later messages on the
  thread are left for a person; one failing message is recorded on the thread row and does not stop the sweep
  (`MA/mailAutomation.poller.ts`, `MA/mailAutomation.tickets.ts`).
- [ ] Reply (`MA/mailAutomation.reply.ts`): render the template (unknown tokens left visible); with AI on, rewrite
  it into a reply to the actual email, and fall back to the template when AI fails or drops the ticket number.
- [ ] Problem reports opened by email say "Not announced — opened by Mail Automation" in the Slack column.

### MCP

- Duncit (category `communications`): `communications_mail_automation_configured`,
  `communications_mail_automation_accounts`, `communications_mail_automation_threads`,
  `communications_mail_automation_preview`, `communications_update_mail_automation_rule`.
- [ ] dashapp has `list_records` / `get_record` on `mailboxes` and `outbox`.
- [ ] dashapp needs `support_save_mail_rule` (over `mailboxes/{id}/rule`) and `support_preview_mail_reply`
  (over `mail/preview`).

### dashapp today: shallow

- Mailbox table, **Add mailbox**, a three-step rule wizard (mailbox and active and ticket type; reply, AI and
  preview; reply time), template and hour checks, inbound mail with the first-message-per-thread rule, and
  `{{ticket_no}}` rendering (`DS/web/src/MailAutomation.tsx`, `DS/server/src/routes.rs` `save_mail_rule`,
  `mail_preview`, `receive_mail`; `DS/server/src/rules.rs` `check_mail_rule`).
- [ ] No `grievance` ticket type; a grievance must be opened in Legal `grievances` through an event.
- [ ] No connection state (not connected, paused, active) from Communications/Integrations; no last-read time.
- [ ] No recent-threads panel (the `outbox` rows with `threadId` per mailbox can feed it).
- [ ] AI-worded replies are not available (`DS/README.md` limits); Preview cannot show `by_ai`.
- [ ] Wizard step rules: check back-only step clicks, per-step validation and no backdrop close.

---

## 10. Reported problems (`reported-problems`)

**Routes:** `/reported-problems`, `/reported-problems/:id`.
**Source:** `PG/reported-problems/ReportedProblemsPage.tsx`, `ReportedProblemDetailPage.tsx`,
`SUP/graphql/reported-problems.ts`.
**Size:** 3 components.

### Screen: list

- [ ] Server table: `report_no`, category chip, message, reporter (name and email), platform, status (OPEN,
  IN_REVIEW, RESOLVED, CLOSED), Slack (Sent or Not sent, with `slack_error` as the tooltip), created
  (`ReportedProblemsPage.tsx`).
- [ ] Search over `report_no`, name, email, category, message; sort and filter allowlists
  (`SRV/feedback/feedback.service.ts` `FEEDBACK_TABLE_CONFIG`); default newest first.

### Screen: detail

- [ ] Back, `report_no`, status; chips for category, platform and `v{app_version}`; the message; a screenshot grid
  (160 px tiles) (`ReportedProblemDetailPage.tsx`).
- [ ] Reporter snapshot as it was when reported: name, email, phone, city, locale and language, roles, user id or
  "no account".
- [ ] Where it happened: surface, app version, device OS, model, screen, reported at.
- [ ] A warning when Slack was not told; a status select.

### Server

- [ ] Submit (`feedbackService.submit`): category required; message at least the configured minimum; screenshots
  cut to `max_media`; the reporter snapshot is copied, not joined; then Slack is tried and the outcome (`slack_ts`
  or `slack_error`, or "switched off") is saved on the row. The report is saved first, so Slack can never lose it.
- [ ] Number from an atomic counter: `DUN-RPT-000001` (`SRV/feedback/feedback.model.ts`).
- [ ] Status set by support roles (`setFeedbackReportStatus`).

### MCP

- Duncit (category `pods`, `feedbackTypeDefs`): `pods_reported_problems_table`, `pods_reported_problem`,
  `pods_set_feedback_report_status`.
- [ ] dashapp has `list_records` / `get_record` / `update_record` on `problems` (generic writes).
- [ ] dashapp needs `support_problem_to_ticket` if "Open a ticket" stays an extension action.

### dashapp today: shallow

- `problems` module (report number, reporter, contact, category, message, screenshots, platform, app version,
  device, screen, city, status, ticket link); `POST problems`; list with search and status; report dialog; detail
  with message, screenshots, status, device and **Open a ticket** (`DS/web/src/Problems.tsx`,
  `DS/server/src/routes.rs` `file_problem`, `report_problem`).
- [ ] No locale, roles or user id in the snapshot; no "no account" state.
- [ ] No Slack delivery column or warning (needs the outcome from Communications `slack-messages` through an event).
- [ ] The list has no server paging, sort or column filters; no category chip column.

---

## 11. Report a Problem settings (`problem-settings`)

**Route:** `/reported-problems/settings`.
**Source:** `PG/reported-problems/ReportProblemSettingsPage/index.tsx`, `FormFieldsCard.tsx`, `CategoryList.tsx`,
`categories.ts`, plus `PKG/slack/src/mui/SlackAlertRouteCard.tsx`.
**Size:** 4 components.

### Screen

- [ ] Categories (`CategoryList.tsx`, `categories.ts`): rename in place, a Shown switch, delete, the key as a chip,
  **Add** (Enter adds). A new category has no key; the server makes one from the label.
- [ ] Prompt: question (`message_label`), helper (`message_hint`), minimum characters (`FormFieldsCard.tsx`).
- [ ] Screenshots: an allow switch and a maximum (disabled when off).
- [ ] **Save** disabled when no category is left; success snackbar.
- [ ] A Slack card for `SUPPORT_REPORTED_PROBLEM` (same card as group 12).

### Server

- [ ] Config singleton seeded on first read with Bug, Idea, Question, Other (`DEFAULT_CATEGORIES`). Defaults:
  label "What's going on?", hint "At least 10 characters.", minimum 10, screenshots allowed, at most 5.
- [ ] Save: key from the label (upper case, non-alphanumerics to `_`) when missing; rows without key or label, and
  repeated keys, are dropped; "Keep at least one category"; minimum at least 1; maximum screenshots 1 to 10.
- [ ] Every signed-in customer can read the config (the app builds its form from it); the Slack part is staff only.

### MCP

- Duncit: `pods_report_problem_config`, `pods_update_report_problem_config`, `pods_report_problem_slack_settings`,
  `pods_update_report_problem_slack` (deprecated for `updateSlackAlertRoutes`).
- [ ] dashapp: the `settings` record through `get_record` / `update_record`; check the extension still validates
  through `settings_put`.

### dashapp today: shallow

- `settings` holds the problem form fields and `PUT settings` validates them (`DS/web/src/Settings.tsx`,
  `DS/server/src/routes.rs` `settings_put`).
- [ ] Check every rule above (keys from labels, duplicate drop, at least one category, 1 to 10 screenshots).
- [ ] No in-place category list with Shown switch and key chips.
- [ ] No public read of the form config for the customer side (client portal or public route).

---

## 12. Slack alerts (`slack-alerts`)

**Route:** `/slack-alerts`.
**Source:** `PG/slack-alerts/SlackAlertsPage.tsx`, `PKG/slack/src/mui/SlackAlertRouteCard.tsx`,
`SA/slackAlert.service.ts`, `SA/slackAlert.events.ts`, `SA/slackAlert.notify.ts`, `SA/slackAlert.message.ts`.
**Size:** 2 components.

### Screen

- [ ] One card for portal SUPPORT with six events: SOS, Callback, Ticket, Chat, FAQ submission, Reported problem
  (`SA/slackAlert.events.ts`).
- [ ] Each row: label, hint, a channel select (Off, or `#channel` with a Private chip; a saved channel the bot can
  no longer see is kept in the list), **Test** (enabled only when the saved channel equals the picked one).
- [ ] Warnings: Slack not configured, channels unreadable, a missing channel, the bot not in the channel.
- [ ] Save sends only the changed rows.

### Server

- [ ] Save (`slackAlert.service.ts` `update`): at least one row; only this console's events; a channel id looks
  like `C0123ABCD`; each event once; Slack must be connected and the channel visible to the bot.
- [ ] Test posts a sample to the saved channel; refused until a channel is saved; a Slack error comes back as is.
- [ ] Posting never throws; every attempt is logged with its outcome (`slackAlertLogs`).

### MCP

- Duncit (category `communications`): `communications_slack_alert_settings`,
  `communications_update_slack_alert_routes` (needs a confirm, `MCP/catalog/risk.ts`),
  `communications_send_slack_alert_test`.
- [ ] dashapp: `alert-rules` through the generic tools.
- [ ] dashapp needs `support_test_alert` (queue a sample for one rule).

### dashapp today: shallow

- `alert-rules` (name, event, channel, destination, active, note) as a generic module; every matching rule queues
  an `outbox` row (`DS/server/src/routes.rs` `alert`).
- [ ] No per-event channel picker built from Communications `slack-channels` (Private chip, unseen channel kept).
- [ ] No **Test** button; no warnings about the bot or the connection.
- [ ] Events `sos-raised` and `chat-started` must both exist with the post facts Duncit shows.

---

## 13. FAQs (`faqs`)

**Routes:** `/faqs` (customer FAQs), `/partners/faqs` (partner FAQs).
**Source:** `PG/faqs/FaqsPage.tsx`, `PartnerFaqsPage.tsx`, `FaqsTableBase.tsx`, `FaqPageIntro.tsx`,
`faq-form/index.tsx`, `faq-form/faq.form.tsx`, `faq-form/faq.types.tsx`, `queries.ts`, `useFaqCrud.ts`.
**Size:** 9 components.
**Dropped:** the Duncit category tree (level SUPER) and the partner topics VENUE, HOST and PRODUCTS, both replaced
by configurable lists.

### Screen: list

- [ ] One table for both audiences (`FaqsTableBase.tsx`): question with the answer under it; the category column
  (customer FAQs: the category, "General" when empty; partner FAQs: the topic); order; Active/Hidden chip; created;
  edit and delete. Default sort `sort_order` asc.
- [ ] A page intro with a header and a hint (`FaqPageIntro.tsx`).

### Dialog: FAQ form

- [ ] Fields (`faq-form/faq.types.tsx`, zod): category (required for partner FAQs); question 5 to 300 characters;
  answer 5 to 4000; order whole number 0 to 9999; active switch.
- [ ] Delete asks first; toasts on every result (`useFaqCrud.ts`).

### Server

- [ ] Audience APP or PARTNERS; a PARTNERS FAQ needs a topic ("Partner FAQ topic is required"); APP also matches
  rows saved before the field existed (`SRV/faq/faq.service.ts`).
- [ ] Table: search question and answer; sort question, category, order, active, topic, created, updated; filter
  question, category, order, topic, active, created; default order asc then newest.
- [ ] Question and answer required and trimmed; active default true; order default 0. Writes are managers only
  (`FAQ_RW`).
- [ ] Public reads: customer FAQs grouped by category with uncategorised first; partner FAQs by topic; both empty
  when the `FAQ` switch is off.

### MCP

- Duncit (category `support`): `support_faqs`, `support_faqs_table`, `support_faq`, `support_public_faq_groups`,
  `support_public_partner_faqs`, `support_create_faq`, `support_update_faq`, `support_delete_faq`.
- [ ] dashapp has every generic tool on `faqs` (`writes` generic).

### dashapp today: shallow

- `faqs` module (question, answer, category, active, order) as a generic section (`DS/portal.json`).
- [ ] No `audience` field and no separate partner page; no `topic` list.
- [ ] No answer preview in the list; no length rules (5–300, 5–4000) or order range; no delete confirm.
- [ ] No public grouped read for a help page (client portal or website).

---

## 14. FAQ submissions (`faq-submissions`)

**Route:** `/faqs/submissions`.
**Source:** `PG/faqs/faq-submissions/index.tsx`, `FaqSubmissionsPage.tsx`, `queries.ts`.
**Size:** 3 components.

### Screen

- [ ] Columns: question, email, category slug, status (NEW primary, CONVERTED success, IGNORED default), received,
  actions **Mark converted** (disabled once converted) and **Ignore** (disabled once ignored)
  (`FaqSubmissionsPage.tsx`).

### Server

- [ ] Submit (`SRV/faq/faqSubmission.service.ts`): question 5 to 2000 (required), email optional and valid (at most
  160), category slug at most 80; captcha; gated by `FAQ`. Slack `SUPPORT_FAQ_SUBMISSION` with `FAQ-` number
  (`faqSubmission.slack.ts`). An acknowledgement email "We received your question" when an email was given; a
  failed email never fails the submission.
- [ ] Status update sets `converted_faq_id` (or null). Table search on question, email, slug; default newest first.

### MCP

- Duncit: `support_faq_submissions`, `support_faq_submissions_table`, `support_submit_faq_question`,
  `support_update_faq_submission_status`.
- [ ] dashapp has `list_records` / `get_record` on `faq-submissions`.
- [ ] dashapp needs `support_convert_question` and `support_ignore_question` over the existing routes.

### dashapp today: shallow (close)

- `faq-submissions` module; `POST faq-submissions` with an acknowledgement email; **Answer as FAQ** (creates the FAQ
  and links it) and **Ignore** (`DS/web/src/FaqSubmissions.tsx`, `DS/server/src/routes.rs` `submit_question`,
  `convert_question`, `ignore_question`). Converting writes the FAQ, which Duncit does by hand.
- [ ] No category column; no toasts; no server table features; no captcha on the public submit.

---

## 15. Learning videos (`learnings`)

**Route:** `/learnings`.
**Source:** `PG/tutorials/TutorialsPage.tsx`, `TutorialsTable.tsx`, `TutorialStatsCard.tsx`, `TutorialRowMenu.tsx`,
`TutorialPreviewDialog.tsx`, `tutorial-form/index.tsx`, `useTutorialCrud.ts`, `useTutorialRowActions.ts`,
`useTutorialSettings.ts`, `useTutorialTopics.ts`, `errors.ts`, `queries.ts`, plus `PKG/tutorial-form/src/`.
**Size:** 12 components.
**Dropped:** the `apps` multiselect (duncit.com/apps studio apps, `PKG/tutorial-form/src/apps.ts`).

### Screen: list

- [ ] Header buttons **Insights** and **Settings** (`TutorialsPage.tsx`).
- [ ] Stats card (`TutorialStatsCard.tsx`): unique viewers, total views, likes, comments, published; top 5.
- [ ] Table (`TutorialsTable.tsx`): title cell (36×48 thumbnail and description), topic (enum), language chip
  (en, hi), status chip, duration (formatted), views, likes, comments, shares, saves, helpful, downloads, order,
  created, edit and delete (with a confirm).
- [ ] Row menu (`TutorialRowMenu.tsx`): **Preview video** (dialog), **Insights** (`/learnings/insights?learning=id`),
  **Copy share link** (published only; a short link with target TUTORIAL), **Publish / Unpublish**.

### Dialog: learning form

- [ ] Media column: video upload through the media picker (device only, the video rules, folder
  `/support/tutorials`; duration read from the file; 9:16 preview); a portrait thumbnail picker (device or stock
  photos, with Remove); rule chips with a link to Settings (`PKG/tutorial-form/src/tutorial-form/`).
- [ ] Details column: title (required, at most 120); description (at most 1000, required when the setting says so);
  topic (required; a warning with a link when there are no topics); language; status; order 0 to 9999.
- [ ] Checks the settings rules (thumbnail, description, lengths) and skips the video checks when the video did not
  change.

### Server

- [ ] Input (`SRV/tutorial/tutorial.validator.ts`): title, description, topic (must exist: "Pick a topic from the
  list"), language, video (https, required: "Upload the video first"), thumbnail (https or empty), duration 0 to 900,
  status default DRAFT, order 0 to 9999.
- [ ] Rules (`SRV/tutorial/tutorial.rules.ts`): thumbnail and description when required; when the video changed,
  duration within the min and max, format in the allowed list, file size at most `max_video_mb`, vertical when
  required (from the stored file's width and height).
- [ ] A new or changed video gets subtitles made (`requestVideoCaptions`); a refused request never fails the save.
- [ ] Delete removes the video and everything members did with it (likes, comments, views, saves, ratings,
  activity, captions).
- [ ] Publish/unpublish only changes the status. Table search title and description; sort on every counter;
  default order asc then newest. Writers: Support managers and the Website portal (`tutorial.access.ts`).
- [ ] Member actions, refused when the Learnings switch or the matching setting is off: like, comment (at most 500,
  own delete), watched, save, rate helpful, play, share, download. Only a published video takes them; counters never
  go below zero; one view per member per video, one activity row per member, video, kind and day
  (`tutorialEngagement.service.ts`, `tutorialReaction.service.ts`, `tutorialEngagement.model.ts`).

### MCP

- Duncit (category `support`): `support_tutorials_table`, `support_tutorial_stats`, `support_create_tutorial`,
  `support_update_tutorial`, `support_set_tutorial_status`, `support_delete_tutorial`, `support_tutorials`,
  `support_tutorial_comments`, and the member tools `support_toggle_tutorial_like`, `support_add_tutorial_comment`,
  `support_delete_my_tutorial_comment`, `support_mark_tutorial_watched`, `support_toggle_tutorial_save`,
  `support_rate_tutorial`, `support_record_tutorial_play`, `support_record_tutorial_share`,
  `support_download_tutorial`.
- [ ] dashapp has `list_records` / `get_record` on `learnings` and `learning-activity`.
- [ ] dashapp needs `support_save_learning` (create or update through the rules), `support_set_learning_status`,
  `support_delete_learning`, `support_record_learning_activity`.

### dashapp today: shallow

- `learnings` module with counters; `POST`/`PUT learnings` with the rules; `learnings/{id}/activity`; a table with
  topic and status filters; a dialog with a video link, a thumbnail upload, duration, status and order
  (`DS/web/src/Learnings.tsx`, `DS/server/src/routes.rs` `create_learning`, `update_learning`, `learning_activity`).
- [ ] No video upload: the video is a link, so size, format and orientation are not checked (`DS/README.md`).
- [ ] Duration is typed, not read from the file; no 9:16 preview; no stock photo source.
- [ ] No stats card; no counters in the table; no preview dialog; no row menu (insights link, share link,
  publish/unpublish); no delete confirm.
- [ ] Delete does not remove the video's activity rows; no subtitles.
- [ ] No share short link (Marketing short links, through an event).

---

## 16. Learning topics (`learning-topics`)

**Route:** `/learnings/topics`.
**Source:** `PG/tutorials/topics/TutorialTopicsPage.tsx`, `topic-form/index.tsx`, `topic-form/topic.form.tsx`,
`topic-form/topic.types.tsx`, `useTopicCrud.ts`.
**Size:** 5 components.

### Screen

- [ ] Table: label, key, order, active, created, edit and delete (`TutorialTopicsPage.tsx`).
- [ ] Form (`topic.types.tsx`): label (required, at most 60); key (lower-case URL slug, at most 60); order 0 to 9999;
  active.

### Server

- [ ] Key unique ("A topic with that key already exists"); changing a key moves every video on the old key to the
  new one; a topic still holding videos cannot be deleted ("This topic still has tutorials. Move them to another
  topic first.") (`SRV/tutorial/tutorial.service.ts` `updateTopic`, `removeTopic`).
- [ ] Table search label and key; default order then label. Managers only.

### MCP

- Duncit: `support_tutorial_topics`, `support_tutorial_topics_table`, `support_create_tutorial_topic`,
  `support_update_tutorial_topic`, `support_delete_tutorial_topic`.
- [ ] dashapp has every generic tool on `learning-topics`.

### dashapp today: shallow

- `learning-topics` module (label, unique key with a slug pattern, order, active) as a generic section.
- [ ] No in-use delete guard; no re-pointing of videos when a key changes (an `on_event` rule in the extension).

---

## 17. Learning insights (`learning-insights`)

**Route:** `/learnings/insights` (`?days=` and `?learning=` in the URL).
**Source:** `PG/tutorials/insights/TutorialInsightsPage.tsx`, `InsightFilterBar.tsx`, `InsightKpis.tsx`,
`DailyChart.tsx`, `InsightsTable.tsx`, `metrics.ts`, `useInsightFilters.ts`.
**Size:** 7 components.

### Screen

- [ ] Filters kept in the URL: range 7, 28, 90 or 365 days (default 28) and one video or all
  (`useInsightFilters.ts`, `InsightFilterBar.tsx`).
- [ ] KPIs (`InsightKpis.tsx`): plays; views (with completed); unique viewers; completion %; likes; comments; saves;
  shares (with link clicks); downloads; helpful % (yes and no counts).
- [ ] Daily chart with a metric select (views, plays, likes, comments, saves, shares, downloads, helpful) and a text
  summary for screen readers (`DailyChart.tsx`, `metrics.ts`).
- [ ] Top videos table (client side) and two distribution cards, by topic and by language (`InsightsTable.tsx`).

### Server

- [ ] Report (`SRV/tutorial/tutorialInsights.service.ts`): first and last day required; per metric daily rows per
  video; totals; daily series filled for every day; unique viewers and completed views; link clicks from share
  links; completion rate capped at 100; helpful rate = helpful ÷ (helpful + not helpful); top 20 by views then
  plays then title; by topic (with topic labels) and by language, each with views and plays.

### MCP

- Duncit: `support_tutorial_insights`, `support_tutorial_stats`.
- [ ] dashapp needs `support_learning_insights` (from, to, learning) over `insights`.

### dashapp today: shallow

- From/to dates, a learning select, stat tiles, a CSS bar chart of views, a top table, by topic and by language
  (`DS/web/src/LearningInsights.tsx`, `DS/server/src/routes.rs` `learning_insights`).
- [ ] No preset ranges or URL state; no metric picker on the chart; no completion or helpful rates, link clicks,
  saves or downloads tiles (check the `insights` answer has all nine metrics).
- [ ] No distribution cards with share bars.

---

## 18. Learning settings (`learning-settings`)

**Route:** `/learnings/settings`.
**Source:** `PG/tutorials/settings/TutorialSettingsPage.tsx`, `settings-form/index.tsx`, `settings.form.tsx`,
`settings.types.tsx`, `StorageFields.tsx`, `RuleFields.tsx`, `ActionFields.tsx`.
**Size:** 7 components.
**Dropped:** storage choice AUTO / VPS / IMAGEKIT (with the ImageKit 20 MB note).

### Screen

- [ ] Rules (`RuleFields.tsx`): maximum video size 1 to 300 MB; formats mp4, mov, webm, m4v (at least one);
  shortest 0 to 900 s; longest 1 to 900 s, shortest not above longest; require vertical, thumbnail, description.
- [ ] Member actions (`ActionFields.tsx`): allow share, download, save, rating, comments, report; show insights.
- [ ] **Reset** and **Save** enabled only when the form changed; shows "updated at"
  (`TutorialSettingsPage.tsx`).

### Server

- [ ] Defaults (`SRV/tutorial/tutorialSettings.model.ts`): 100 MB, all four formats, 0 to 900 s, nothing required,
  comments, share, save, rating, report and insights on, download off. Every field required on save
  (`tutorialSettings.validator.ts`). A switched-off action answers "This is switched off for Learnings".

### MCP

- Duncit: `support_tutorial_settings`, `support_tutorial_options`, `support_update_tutorial_settings`.
- [ ] dashapp: the `settings` record through `get_record` / `update_record`.

### dashapp today: shallow

- `settings` holds the learning rules (`DS/web/src/Settings.tsx`).
- [ ] Check every field and range above is there; `allowReport` and the "updated at" line are missing.
- [ ] No Reset; Save is not tied to a changed form.

---

## Left out

| Duncit route or part | Why |
| --- | --- |
| `/login` (`PG/LoginPage.tsx`) | dashapp signs people in once in the platform shell; a portal has no login page. |
| `/profile` | The platform shell's own profile page covers it. |
| `*` (redirect to `/`) | Shell routing, not a feature. |
| Pod feedback: `bouncer:feedback_new`, `bouncerFeedback`, `podFeedbackSummary`, `podFeedbackForm`, `submitBouncerFeedback`, `remindPodFeedback`, `myPendingPodFeedback` (`SRV/bouncer/`) | Rates a pod's host, venue and club admin: Duncit-only. |
| Pod, host, venue and club on SOS and callbacks; the host push to `/bouncers?sos=`; the attendee check | Pods, hosts and venues are Duncit-only; the generic alert and callback are kept. |
| Ticket source `STORE` and `SRV/ticket/ticket.fromStore.ts` | Duncit pet store. |
| Ticket `pod_id` / `pod_title` and the Slack "pod" field | Pods are Duncit-only. |
| Tutorial `apps` field, `appVideos` (`PKG/tutorial-form/src/apps.ts`) | duncit.com/apps studio apps. |
| Partner FAQ topics `VENUE`, `HOST`, `PRODUCTS` | Duncit partner types; replaced by a configurable topic list (the `/partners/faqs` page is kept). |
| FAQ super category from Duncit's category tree (level `SUPER`) | Duncit's pod catalogue; replaced by an FAQ category list. |
| Video storage `AUTO` / `VPS` / `IMAGEKIT` | Duncit's upload stores; dashapp uses the engine's file storage. |
| "View in Admin" link to Duncit's admin console | Replaced by a link to the customer record. |
| Member app screens (tutorial feed, comments, my tickets, my chat, unified history) | Not part of this console; the dashapp customer side is the `client` portal. |
| App simulator "prepare for Support Learnings" | Duncit's app simulator. |

## Shared building blocks missing in dashapp

### Engine (`DA/engine/`)

- [ ] **Realtime channel** (SSE or WebSocket) with org rooms, record rooms, presence ("is the customer watching")
  and a typing relay. Needed by tickets, chats, SOS, callbacks and the dashboard.
- [ ] **Extension scheduled jobs.** Interval jobs with no overlap for mailbox polling, SLA sweeps and the AI reply
  queue. Today only the hourly file sweep exists; Marketing runs its own clock.
- [ ] **Word (DOCX) rendering** for transcripts, and an attachment on queued email through Communications.
- [ ] **IANA time zone per organization** for calendar-day rules (the reopen window).
- [ ] **Media facts on upload**: size, width, height and duration of a video, to enforce the learning rules.
- [ ] **AI call from an extension through the `ai` portal** (chat first responder with hand-off, mail reply
  rewrite, callback reason check), by event and reply.
- [ ] **Published lists from other portals** by event: Slack channels and post outcomes (Communications), mailbox
  connection state (Communications or Integrations), customer profile facts (Admin or client).
- [ ] **Per-person dashboard layout storage.**

### UI (`DA/ui/`)

- [ ] **Full data table**: typed column filters with chips, column chooser stored per table, density, server paging
  and sort, CSV and JSON export, row actions menu, row selection with bulk actions, toolbar slot.
- [ ] **Record detail route** `/o/:org/:section/:id` with back, header chips, actions and a collapsible side panel.
- [ ] **Rich text editor** and a read-only renderer, with a plain-text check.
- [ ] **Confirm dialog** and a **toast host**.
- [ ] **Attachments**: a picker (count limit, folder, types) and an `AttachmentList` (image, video player, document).
- [ ] **Video media picker** with rules, duration read from the file and a 9:16 preview.
- [ ] **Chat thread kit**: day groups, sides, SYSTEM chips, ticks, AI chip, jump-to-latest, stick-to-bottom, older
  pages on scroll-up, typing label, `role="log"`, voice input.
- [ ] **Transcript menu** (download TXT/DOCX, email dialog) and a **feedback panel** (five-face scale).
- [ ] **Arrangeable dashboard** with clickable stat cards.
- [ ] **Distribution card** and a **metric picker** on the trend chart.
- [ ] **Slack channel picker** with a Test button and connection warnings.
- [ ] **Wizard options**: back-only step clicks, per-step validation, no backdrop close (check `Wizard`).
