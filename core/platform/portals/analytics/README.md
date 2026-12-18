# Analytics portal

`analytics.dashapp.cloud`: product analytics for an organization's own apps and websites, the growth funnel, revenue,
provider costs, test health, goals, alerts and scheduled report mails.

Records (`portal.json`): goals, reports, sources, funnels, revenue (payments), costs, test runs, alerts, mail
subscribers and deliveries. The extension (`server/src`) adds event ingestion, the views computed from events, the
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
| Product overview | `GET product` |
| Visitors | `GET traffic?credit=last\|first` and any grouping as a filter (`channel=email&country=IN`) |
| Live | `GET live` |
| Events | `GET events?name=` |
| Sessions | `GET sessions?problem=any\|errors\|frustration&person=&page=&pageSize=`, `GET sessions/<id>` |
| Screens, Clickstream | `GET screens?name=`, `GET elements` |
| Funnels | `POST funnel` `{ steps, windowDays }` |
| Retention | `GET retention?basis=first-seen\|signed-up&weekly=` |
| Time spent | `GET time-spent` |
| Users | `GET users?q=`, `GET users/<id>` |
| Growth, Revenue, Costs, Testing | `GET board/<growth\|revenue\|costs\|testing>` (`suite=` for testing) |

Testing shows dashapp's own CI runs, so only platform admins see it (403 for everyone else).

Every view takes `days` (7–365) or `from`/`to` (at most a year), `offset` (the viewer's minutes east of UTC, so days
are cut where they live) and, for product views, `platform`. `preset` names a period instead (`today`, `yesterday`,
`this-month`, `last-month` or a month such as `2026-11`). Each figure is compared with the period of the same length
just before, or with `compare=year` the same days a year earlier.

Visitors groups visits by channel, source, medium, campaign, term, content, referring website, first page, country,
language, browser, system and device. A person counts once in each figure. Goals are the organization's goal events;
their value is the `value`, `amount` or `total` property. A goal is credited to the visit it happened in, or to the
person's first visit.

## Tracking settings

`GET/PUT settings` (owners and admins change them; Tracking setup shows them): tracking on or off, the percentage of
visitors tracked (chosen by device, so a visitor's path is whole or absent), events and paths left out, goal events,
one UTC offset for everybody's reports (without daylight saving), and how long events and visits are kept (30 to 1095
days, or forever, which is the default). Every 6 hours a sweep deletes what is older.

## Alerts and mails

- An alert watches one dashboard tile (`ABOVE`, `BELOW`, `RISES BY %`, `FALLS BY %` against the period before). Active
  alerts are checked hourly; a trip mails the recipients at once, then once a day while it stays tripped. Owners and
  admins can check one by hand (`POST alerts/<id>/check`).
- Analytics mails: a schedule per organization (time, weekday for weekly mails, UTC offset; `GET/PUT mail-settings`)
  and subscribers who pick dashboards, daily or weekly. A server down through the send time sends when it is back.
- Both write `deliveries` records (status `queued`), one per recipient. Communications turns each into an email
  (its reaction on `analytics.deliveries.created`), and the reaction here on `communications.messages.updated`
  copies sent or failed, `sentAt` and `error` back. Run state lives in `_alert_state` and
  `_mail_state`, so checks do not make new record versions.

## AI tools (MCP)

Reading: `get_visitors_report`, `get_live_visitors`, `get_product_overview`, `get_tracked_events`,
`get_screen_report`, `get_click_report`, `list_visits`, `compute_funnel`, `get_retention`, `get_time_spent`,
`list_active_people`, `get_business_dashboard`, `get_tracking_settings`. Changing: `update_tracking_settings` (asks
for confirmation) and `check_alert_now`, both for owners and admins.

## Cross-portal

- Finance: an invoice updated to `paid` becomes a captured payment (reference: the invoice's id, which every
  invoice has; its number, when it has one, goes in the notes).
- AI: each usage record becomes an AI cost.
