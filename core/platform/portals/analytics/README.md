# Analytics portal

`analytics.dashapp.cloud`: product analytics for an organization's own apps and websites, the growth funnel, revenue,
provider costs, test health, dashboards people make themselves from the records of every portal, insights, goals, alerts
and scheduled report mails.

Records (`portal.json`): goals, reports, sources, funnels, revenue (payments), costs, test runs, alerts, mail
subscribers, deliveries and chart notes. The extension (`server/src`) adds event ingestion, the views computed from events, the
business dashboards, and the hourly alert checks and scheduled mails.

## Sending events

1. Add a **source** (Tracking setup), one per app or website.
2. An owner or admin creates an **ingestion key** for it. The key is shown once and stored only as a SHA-256 hash.
3. A website puts one tag on every page (`web/public/tracker.js`, shown with the key in it when the key is made):

```html
<script defer src="https://analytics.dashapp.cloud/tracker.js" data-key="pak_…"></script>
```

   It sends visits, pages (also of single-page apps), clicks, rage clicks, errors and time in front by itself.
   `dashapp.track(name, properties)` sends an event of your own, `dashapp.identify(id)` names a signed-in person,
   `dashapp.reset()` forgets them. `data-consent="required"` waits for `dashapp.consent(true)`; `data-private` on an
   element keeps its text out, `data-track` names it. A browser that sends Do Not Track or Global Privacy Control is
   never tracked. No cookie is set.
4. An app or a server sends batches itself:

```
POST /api/analytics/ingest
x-analytics-key: pak_…
content-type: application/json

{ "userId": "u-1", "deviceId": "device-123", "events": [
  { "eventName": "screen_view", "clientEventId": "8f0c…", "sessionId": "s-1",
    "occurredAt": "2026-12-12T10:00:00Z", "platform": "web", "screenName": "Home" } ] }
```

- 1 to 50 events a batch. Each needs `eventName` (snake_case), `clientEventId` (unique per device: a retried batch is
  stored once), `sessionId` and `occurredAt`. `userId` and `deviceId` may be set on the batch or on each event; an
  event with neither is dropped.
- Optional: `platform` (web, mweb, ios, android, desktop, server), `appVersion`, `osVersion`, `deviceType`,
  `screenName`, `previousScreen`, `path`, `title`, `elementId`, `elementType`, `elementName`, `elementText`,
  `targetHref`, `durationMs`, `properties` (an object, at most 20 keys).
- Optional `context` on the batch says where the visit came from: `referrer`, `utmSource`, `utmMedium`,
  `utmCampaign`, `utmTerm`, `utmContent`, `landingPath`, `language`, `timeZone`. The first batch of a session that
  tells something wins. The channel, browser, system and device type are worked out from it and the `User-Agent`; the
  country from the time zone. Neither the address nor the `User-Agent` is kept, and paths are kept without their query.
- A website source with a domain takes events only from pages of that domain and its subdomains (`403` otherwise).
  Web events of known robots are dropped. `DNT: 1` or `Sec-GPC: 1`, and stopped tracking, answer `202` with nothing
  accepted.
- Events dated more than 5 minutes ahead are clamped to now; events older than 7 days are dropped.
- Privacy: property names that look secret or personal (password, token, otp, card, email, phone, address…) and free
  text (message, body, comment…) are dropped; emails and long digit runs in text are masked.
- Answers `202 { accepted, duplicates, dropped }`, `401` for a missing or revoked key, `403` for a paused or deleted
  source, `422` with `fields` (`events.2.eventName`) for a bad batch, `429` past 600 requests a minute from one
  address or 12,000 for the organization.
- The route is a public write route (the engine's `Extension::public_routes`): the key authenticates it, so it skips
  the write guard and answers CORS for any origin (no cookies), and a website's own pages may send to it directly.
  An ingestion key in a web page is visible to its visitors: it only adds events to its source; revoke it to stop it.

Events the views read: `screen_view` (screens, entries, exits, time on screen), `element_click` (clickstream),
`app_background` (ends foreground time), `app_crash`, `render_error`, `network_failure` (errors), `rage_click`,
`dead_click`, `excessive_back` (frustration), `sign_up` and `purchase` (growth funnel, retention by sign-up).

## Identity

A signed-in event belongs to its `userId`. A signed-out event belongs to the person last signed in on its device, so
browsing before sign-in is not a second person; a device nobody signed in on is a visitor (`d:<deviceId>`).

## Views

| Section | API (`/api/o/<org>/analytics/…`) |
| --- | --- |
| Product overview | `GET product` (with `habits`: how often people come back) |
| Visitors | `GET traffic?credit=last\|first` and any grouping as a filter (`channel=email&country=IN`) |
| Live | `GET live` |
| Events | `GET events?name=` (`adoption`: the share of the period's people), `GET event-list?name=&kind=screens\|clicks\|errors\|frustration&screen=&element=&person=&session=&source=&page=&pageSize=`, `GET event-list/<id>` |
| Sessions | `GET sessions?problem=any\|errors\|frustration&person=&page=&pageSize=`, `GET sessions/<id>` |
| Screens, Clickstream | `GET screens?name=`, `GET elements?element=&screen=` |
| Journeys | `GET journeys?start=&length=2..6` |
| Funnels | `POST funnel` `{ steps, windowDays }`, `GET funnel-steps` (what was really sent, and ready-made funnels) |
| Retention | `GET retention?basis=first-seen\|signed-up&weekly=` |
| Time spent | `GET time-spent` |
| Users | `GET users?q=`, `GET users/<id>` |
| Tracking health | `GET tracking-health`, `GET event-names`, `PUT event-names/<name>` `{ description }` |
| Predictions | `GET predictions` (below) |
| Working time | `GET board/tracker` (from the events of the Time Tracker) |
| Reports | `GET reports/<id>`, `POST reports/<id>/send` |
| Dashboards | `GET/POST dashboards`, `GET/PUT/DELETE dashboards/<id>`, `GET dashboards/<id>/data`, `GET dashboards/<id>/export?format=`, `POST dashboards/<id>/send`, `GET metrics`, `POST metrics/<read\|behind\|explain>` (below) |
| Insights | `GET insights`, `POST insights/explain` |
| Chart notes | `GET notes` (those of a period; written as records of `chart-notes`) |
| Growth, Revenue, Costs, Testing | `GET board/<growth\|revenue\|costs\|testing>` (`suite=` for testing) |

A figure nobody measured is `null` and shown as "No data yet", never as 0. A screen's experience score (0 to 100) falls
with bounces, exits, errors and frustration, and needs 20 views. One read takes at most 200,000 events; `truncated`
says when a period has more.

Testing shows dashapp's own CI runs, so only platform admins see it (403 for everyone else).

Every view takes `days` (7–365) or `from`/`to` (at most a year), `offset` (the viewer's minutes east of UTC, so days
are cut where they live) and, for product views, `platform`. `preset` names a period instead (`today`, `yesterday`,
`this-month`, `last-month` or a month such as `2026-11`). Each figure is compared with the period of the same length
just before, or with `compare=year` the same days a year earlier.

Visitors groups visits by channel, source, medium, campaign, term, content, referring website, first page, country,
language, browser, system and device. A person counts once in each figure. Goals are the organization's goal events;
their value is the `value`, `amount` or `total` property. A goal is credited to the visit it happened in, or to the
person's first visit.

## Dashboards people make themselves

A dashboard (`_dashboards`) is a name, a usual period, who may open it (`private`, `people`, `team`), an optional mail
schedule and at most 24 figures. A figure is a `metric` and how it is drawn (`number`, `line`, `bar`, `parts`, `list`):

- `{ source: "records", portal, module, measure, number?, field?, value? }`: what records of a portal did. `measure` is
  `created`, `deleted`, `reached` (got `value` of `field`, when added or later) or `average` of `number`; `number` adds
  a number field up; `field` without `value` splits the figure.
- `{ source: "events", event, field?, value? }`: an event of the own apps, split by platform, screen or version.
- `{ source: "figures", figure }`: a figure of the ready dashboards, such as `revenue-collected`.

Records are counted from the events every portal sends (`_activity_days`: one row per organization, day, portal, module,
field and value, with how many were created, deleted and reached and the sums of their number fields). Nothing is read
from another portal, and no record is loaded for a chart. Counting starts with the first event that arrives: a figure is
`waiting` before that, and `since` says when days before it are not known. Private fields are never counted.

- `GET metrics` lists what the caller may pick. `GET dashboards` also answers ready-made dashboards (`templates`) made of
  what the organization's portals really have.
- People see a figure only of portals they may open, also on a dashboard shared with them: its card is `hidden` for the
  rest. Owners and admins see every figure. The owner changes a dashboard, and owners and admins a shared one.
- `PUT dashboards/<id>` sends `{ version, dashboard }`; `409` when somebody else was first.
- `POST metrics/behind` takes a figure apart by every field it can, what moved the most first. `POST metrics/explain`
  has the organization's AI put exactly those figures into words; numbers it writes that are not among them come back as
  `unsupported` and are shown as a warning.
- Only owners and admins have a dashboard mailed (daily, weekly, monthly or by hand) or download it.
- Each person arranges the frames for themselves (the engine's layouts) and saves them as images; so are the ready
  dashboards.

Insights compare a period with the one before: missed targets first, then bad news, then the largest changes, at most a
few of one place. Small counts and small changes are left out. Chart notes say what happened on a day ("New prices") and
are shown under every chart whose period has that day.

## Tracking settings

`GET/PUT settings` (owners and admins change them; Tracking setup shows them): tracking on or off, the percentage of
visitors tracked (chosen by device, so a visitor's path is whole or absent), events and paths left out, goal events,
one UTC offset for everybody's reports (without daylight saving), and how long events and visits are kept (30 to 1095
days, or forever, which is the default). Every 6 hours a sweep deletes what is older.

Single people are shown to members only while `members_see_people` is on; with `reason_to_open_people` everybody says why
before opening one, and the reason goes to the audit log.

### Tracking rules

A rule (`GET/POST rules`, `PUT/DELETE rules/<id>`, at most 100) is an exception to the settings: leave out, keep a part
(1 to 99 percent) or keep everything, for everyone, a platform, a version (`1.4.*`, `<2.0`), a person, a screen, a page, an
event or an element, with a reason and, when wanted, a start and an end. Who is tracked goes from the widest rule to the
narrowest: a person's rule beats a version's, that one a platform's. Between rules of the same width leaving out wins. What is
tracked can only be narrowed. A rule that follows one person in full ends within 30 days. `GET rules/effective` says what
would be stored of something now, and by which rules.

### History, file and reset

Settings and rules are one plan. Every change is a version with who, why and what changed (`GET settings/versions`, the
newest 200); `POST settings/versions/<v>/restore` brings one back as a new version, `POST settings/reset` goes back to the
start. `GET settings/export` is the plan as a file, without rules about single people; `POST settings/import` takes one, and
first only says what would change.

### Access to tracking data

Owners and admins may do everything. A member gets more through a grant (`GET/POST grants`, `POST grants/<id>/end`): look at
single people, download, change tracking or delete data, for a reason and for at most 90 days. It ends by itself.
`GET my-rights` says what the caller may do.

## Predictions

`GET predictions` estimates for everybody seen in the last 28 days the chance that they do not come back, and that they reach
a goal, in the next two weeks. It is arithmetic, not a model: each estimate lists its reasons, and a look back says how often
the same estimate was right two weeks ago. Under 20 people there is no estimate, and the page says so.

## Tracking health

Every batch is counted per source and UTC day (`_ingest_days`): events kept, sent twice, left out (and why: tracking
off, the browser asks not to be tracked, a robot, your list, the sample, too old or about nobody) and batches turned
away (paused source, another website, mistakes). A source is quiet after a day without an event. `_event_names` is the
register of every event name (at most 500 an organization) with the meaning owners and admins give it.

## Files, targets and deleting

- `GET export/<events|sessions|screens|clicks|product|growth|revenue|costs>?format=csv|xlsx|json` takes the filters of
  its page. Owners and admins only, at most 50,000 rows; `x-export-truncated: 1` says the file was cut.
- `PUT targets/<tile key>` `{ value }` (null takes it away) sets what a figure should reach; owners and admins. Totals
  have a target for 30 days, scaled to the period. Every tile then answers `target: { goal, line, met }`.
- `GET person-data?person=` counts and `POST person-data/delete` `{ person, reason }` deletes the events and visits of
  one person or device for good (owners and admins), for a privacy request.
- Changes that leave no record version are told to the audit log as `analytics.<what>`: `ingestion-keys.created` and
  `.revoked`, `tracking-settings.updated`, `mail-settings.updated`, `event-names.updated`, `targets.updated`,
  `tracking-data.exported`, `tracking-data.deleted`.

## Alerts and mails

- An alert watches one dashboard tile, or a figure of a dashboard of one's own (`tile: dashboard-figure`, `figure:
  <dashboard>/<figure>`, set by Watch it) (`ABOVE`, `BELOW`, `RISES BY %`, `FALLS BY %` against the period before). Active
  alerts are checked hourly; a trip mails the recipients at once, then once a day while it stays tripped. Owners and
  admins can check one by hand (`POST alerts/<id>/check`).
- Analytics mails: a schedule per organization (time, weekday for weekly mails, UTC offset; `GET/PUT mail-settings`)
  and subscribers who pick dashboards, daily or weekly. A server down through the send time sends when it is back.
- Reports: dashboards saved under a name with a period. They open any time, go out by hand, or daily, weekly (on the
  weekday of the mails) or monthly (on the first) to their recipients.
- `GET mail-state`: for each subscriber and report when a mail last went out, how it ended and why it failed, and when
  the next one goes.
- Mails are HTML with the figures in a table, what moved and a button to the page. Reports, subscribers and dashboards
  can start with a few sentences by AI (`aiSummary`); one with a number that is not among the figures is left out.
- Alerts, mails and reports write `deliveries` records (status `queued`), one per recipient. Communications turns each into an email
  (its reaction on `analytics.deliveries.created`), and the reaction here on `communications.messages.updated`
  copies sent or failed, `sentAt` and `error` back. Run state lives in `_alert_state` and
  `_mail_state`, so checks do not make new record versions.

## AI tools (MCP)

Reading: `get_visitors_report`, `get_live_visitors`, `get_product_overview`, `get_tracked_events`,
`get_screen_report`, `get_click_report`, `list_visits`, `compute_funnel`, `get_retention`, `get_time_spent`,
`list_active_people`, `get_business_dashboard`, `get_tracking_settings`, `list_events`, `get_event`, `get_person`,
`get_journeys`, `list_funnel_steps`, `get_tracking_health`, `list_event_names`, `get_saved_report`,
`get_report_mail_status`, `count_person_data`, `list_figures_to_chart`, `read_figure`, `find_what_moved_a_figure`, `get_predictions`,
`list_tracking_rules`, `explain_tracking`, `list_tracking_versions`, `export_tracking_settings`, `list_data_access`,
`explain_figure`, `get_insights`, `list_chart_notes`, `list_dashboards`, `read_dashboard`. Changing, with the rights of the
person: `create_dashboard`, `update_dashboard` and, after a confirmation, `delete_dashboard`. Changing, for owners and
admins: `send_dashboard_mail` after a confirmation, `check_alert_now`,
`describe_event_name`, `set_figure_target`, `save_tracking_rule`, `end_data_access`, and after a confirmation `update_tracking_settings`,
`delete_tracking_rule`, `restore_tracking_version`, `reset_tracking_settings`, `import_tracking_settings`,
`give_data_access`, `send_saved_report` and `delete_person_data`.

## Cross-portal

- Finance: an invoice updated to `paid` becomes a captured payment (reference: the invoice's id, which every
  invoice has; its number, when it has one, goes in the notes).
- AI: each usage record becomes an AI cost.
- Time Tracker: `tracker.*` totals per person and day, and claimed time, become the Working time dashboard.
