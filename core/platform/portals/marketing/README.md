# Marketing portal

Campaigns, content, social publishing, audiences, outreach and marketing analytics (marketing.dashapp.cloud, port 9106
in development).

- `portal.json`: the records (19 modules), KPIs, overview widgets, sections and reactions.
- `server/`: the `portal-marketing` crate. The engine plus an extension (`Marketing`) for what the generic pages cannot
  do: sending campaigns and tracking them, public link redirects, audience rules, sequences, coupons, the calendar, approvals, the inbox, mail preferences,
  app pop-ups, customers' notifications and push devices, analytics, the MCP tools and the background jobs.
- `web/`: the portal's pages. The generic ones come from `@dashapp/platform-ui`; the custom sections are in `web/src/`.

## Modules

| Module | What it holds |
| --- | --- |
| `campaigns`, `content` | Campaigns (email and WhatsApp are sent from here; other channels are plans and results kept by hand) and content pieces. |
| `campaign-recipients` | Who got which campaign: one record per person, written by the server. Other portals can bind to its events (below). |
| `channels` | Social accounts (network, handle, followers). |
| `posts` | Social posts. Published through the Integrations portal; deliveries come back by reaction. |
| `audiences` | Lists: fixed hand-picked lists, and segments of contacts built from filter groups, live or fixed. |
| `contacts` | Marketing contacts with mail preferences (`optOuts`). Leads from the CRM and website subscribers arrive by reaction. |
| `coupons` | Percentage discount codes with dates, a minimum order, a total and a per-person limit. |
| `links` | Short links (with UTM tags and an optional preview card) and tracked external links. |
| `sequences`, `enrollments`, `tasks` | Outreach sequences of email, WhatsApp, task and wait steps; who is on them; the tasks they make. |
| `approvals` | Approval requests for posts and campaigns. |
| `notifications` | App messages and pop-ups for the organization's own apps and site. A due push notification is written to each customer's inbox. |
| `customer-notifications` | One notification for one customer, with optional buttons and what they pressed; written by the server. |
| `push-devices` | Phones and browsers customers allowed notifications on; written by the server. |
| `inbox` | Comments and messages from social accounts. |
| `media`, `banners` | Studio: the media library (`file` field) and banners made in the editor (PNG in a `file` field, layout as JSON). |

## Reactions

- `integrations` deliveries update the post they published.
- `crm.leads` created or updated → a contact (matched by email, then phone), keeping its stage; stage moves are
  recorded for the funnel.
- `website.subscribers` created → a contact.
- `communications.messages` created or updated → the campaign recipient the message belongs to (sent, delivered, read,
  failed, skipped).

## Extension API

Under `/api`. Organization routes (`/o/:org/...`) need a signed-in member; changes need `x-portal-request: 1` from the
portal's own origin. Public routes (`/r/...`, `/p/...`) need no session.

| Route | What it does |
| --- | --- |
| `GET /r/:org/:code` | Short link redirect (303). Counts the click for people, not bots (bots get the preview card). Stores a salted hash of the IP, the country header, platform and referrer; Global Privacy Control and Do Not Track keep only the count when the policy says so. |
| `POST /o/:org/links/new`, `GET links/check` | Create a link (custom or generated code, UTM tags, preview card); check a code. |
| `GET links/:id/stats?days`, `POST links/:id/erase` | Clicks by day, platform, country, referrer; erase a link's clicks. |
| `GET/PUT links/policy`, `POST links/policy/sweep`, `POST links/policy/rotate` | Retention, consent, own and blocked domains; delete old clicks now; rotate the IP salt. |
| `POST audiences/preview`, `GET/POST audiences/:id/members`, `GET audiences/:id/candidates`, `POST audiences/:id/refresh`, `POST audiences/:id/duplicate` | Audience rules preview, members (add and remove on fixed lists), refresh and copy. |
| `POST sequences/check`, `GET sequences/overview`, `POST sequences/run`, `POST sequences/:id/switch`, `POST sequences/:id/enroll` | Check steps, counts per sequence, run now, switch on or off, enroll contacts, a list or a stage/city (with dry run). |
| `POST enrollments/:id/{pause,resume,remove}`, `POST tasks/:id/complete` | Manage an enrollment; finish a task (a sequence waiting on it moves on). |
| `GET campaigns/dashboard?from&to&tz`, `GET/PUT campaigns/settings` | Campaign figures against the days before; the sending rules (quiet hours, speed, how much one person gets, test addresses; managers). |
| `GET campaigns/:id/detail`, `GET/PUT campaigns/:id/people`, `GET campaigns/:id/preview?contact` | Results of one campaign; who it reaches and who not, with the reason, and the choices by hand; the message as one person gets it. |
| `POST campaigns/:id/{test,submit,duplicate,audience}` | Send a test; ask for approval; copy; keep a group of its people as an audience. |
| `POST campaigns/:id/do/{launch,pause,resume,cancel,retry,withdraw}` | Steer a campaign (managers; anyone may withdraw a request for approval). |
| `GET campaigns/:id/recipients`, `GET campaigns/:id/recipients.csv`, `GET campaign-people/:id/events`, `GET contacts/:id/campaigns` | People by what they did, as a file, one person's story, every campaign of one contact. |
| `GET /p/:org/o/:recipient/:sig`, `GET /p/:org/c/:recipient/:link/:sig` | Signed open picture and click links. A click goes only to a link of that campaign. |
| `GET engagement/summary`, `POST engagement/notify`, `POST engagement/devices/:id/remove`, `GET/POST engagement/app-key` | Figures; notify up to 100 customers; forget a device; the app key (managers; POST makes a new one). |
| `POST /p/:org/devices`, `POST /p/:org/devices/remove`, `GET /p/:org/inbox`, `POST /p/:org/inbox/read`, `POST /p/:org/inbox/:id/act` | For the organization's own apps and sites (CORS, 60 a minute per address), see "Customers' notifications". |
| `POST coupons/check`, `POST coupons/quote`, `POST coupons/redeem`, `GET coupons/:id/usage` | Check and price a code, redeem it once within its limits, usage. |
| `GET calendar?from&to&tz`, `POST calendar/posts/:id/move` | The publishing calendar (posts, content, campaigns, app messages); move a post to a day or by an amount. |
| `POST posts/:id/submit`, `GET approvals/summary`, `POST approvals/:id/decide` | Send a post for approval; decide (approve, ask for changes, reject; managers). |
| `GET inbox/summary`, `POST inbox/:id/reply` | Inbox counts; reply within the network's length limit. |
| `POST notifications/check` | Check an app message or pop-up before saving. |
| `GET /p/:org/popups?platform&visitor`, `POST /p/:org/popups/:id/seen`, `GET /p/:org/popups/:id/image` | Pop-ups for an app or site, shown once per visitor. The first two are public routes (engine `Extension::public_routes`): any site's browser may call them (CORS, no `x-portal-request`); "seen" is limited to 60 a minute per address. |
| `GET /p/:org/unsubscribe` | The signed preference page linked from every marketing message; changes only on confirm, with undo. |
| `GET preferences/summary?days`, `POST preferences/set`, `GET preferences/link?email` | Opt-outs and returns by category and source; change one by hand (managers); a person's preference link. |
| `GET analytics?from&to&networks&tz`, `GET insights`, `GET runs?status&page` | Analytics (overview, funnel, content, social, contacts, automation, links), insights for the overview, automation runs. |

## Campaigns

A campaign of channel `email` or `whatsapp` has an audience (`audiences`), excluded lists and people chosen by hand, a
message with personal fields (`{{first_name|there}}`) and an optional time. Launching locks the message. The job then lists
people as `campaign-recipients`, 500 a pass, leaving out (with the reason) whoever has no address, opted out, is in an
excluded list, shares an address with another person or got too many campaigns lately, and hands messages over at the set
speed outside quiet hours as `tasks`, which Communications sends. Opens loaded by a mail app by itself are noted, not counted.
A campaign that waits for approval is launched by approving it. An email may have 10,000 characters with its tracked links,
and an audience 5,000 contacts.

`marketing.campaign-recipients.created` and `.updated` tell other portals about it. `data.values` has `campaign`,
`campaignName`, `channel`, `contact`, `lead` (the CRM lead's id, when the contact came from one), `email`, `phone`, `status`
(`pending`, `queued`, `sent`, `delivered`, `failed`, `skipped`, `cancelled`), `reason`, `queuedAt`, `sentAt`, `deliveredAt`,
`openedAt`, `clickedAt`, `unsubscribedAt`, `opens` and `clicks`. The first open and the first click send an event; later ones only
raise the counters.

## Customers' notifications

`marketing.customer-notifications.created` has `data.values`: `title`, `person` (email), `contact`, `body`, `link`, `actions` (JSON
text: `[{"id","label"}]`, or null), `status` (`sent`, `read`, `acted`), `readAt`, `action`, `actedAt` and `notification`. `.updated`
follows when it is read or answered, with the pressed button in `action`.

An app reads them through the public routes. Its own server signs the customer's address: `signature` is the hex HMAC-SHA256
of `person:<email in lower case>` with the app key. A device may be saved without an email; with one, the signature is
needed. `marketing.push-devices.created`, `.updated` and `.deleted` carry the token for a push sender; this portal does not
call Apple, Google or browser push services itself.

## MCP tools

Next to the generic tools of every module: `check_campaign_audience`, `preview_campaign_message`, `get_campaign_results`,
`list_campaign_people`, `get_contact_campaigns`, `get_campaign_dashboard`, `get_campaign_settings`, `get_audience_size` and
`get_engagement_summary` read; `set_campaign_people`, `submit_campaign_for_approval`, `duplicate_campaign` and
`save_campaign_audience` write with a reason; `send_campaign_test`, `launch_campaign`, `change_campaign_run`,
`update_campaign_settings`, `decide_approval` and `send_customer_notification` also ask for a confirmation.

## Background jobs

Every 30 seconds campaigns go on; every minute due push notifications are written to customers' inboxes. Every five minutes, for every organization: due posts move from scheduled to publishing; app messages start and end;
sequences send what is due (each sequence's own quiet hours, on its clock, and daily limit, skipping people who opted
out of marketing); follower counts are snapshotted. Every hour, live audience lists are refreshed. Every day,
clicks past the retention period are deleted. Each run is written to the activity log.

## Sequence steps and sending

Email and WhatsApp steps become queued `tasks` (channel, recipient, subject, text, unsubscribe link). Communications
turns each into a `messages` record (reaction on `marketing.tasks.created`, kind email or whatsapp, status `queued`),
and this portal's reaction on `communications.messages.updated` sets the task to sent or failed, with `doneAt` and the
error in `note`. `tasks` stays a generic module (people's to-dos live there too), so a member who queues an email
task by hand sends it as well: Marketing members may already send to contacts. Task steps make an
open task and wait for it to be finished.

## Tests

- Rust: unit tests next to each calculation (`links.rs`, `coupons.rs`, `sequences.rs`, `audiences.rs`,
  `analytics.rs`, `rules.rs`, `util.rs`, `api_public.rs`, `api_social.rs`, `api_preferences.rs`) and integration
  tests over the engine with the extension in `server/src/tests.rs`, `tests_campaigns.rs` and `tests_engagement.rs`.
- Web: a vitest file next to every custom page (`npx vitest run --root portals/marketing/web` from `core/platform`).
