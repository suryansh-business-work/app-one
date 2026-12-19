# Time Tracker portal

`tracker.dashapp.cloud`: work time from a desktop app, per organization. The app counts activity and takes screenshots,
people claim time away from the computer, managers see hours against what is expected, and owners turn hours into money.
The app itself is a separate program; everything it may do is in [DEVICE_API.md](DEVICE_API.md).

The server is Rust on `portal-engine`: the portal's API, the API for the app, jobs, PDF, Excel and MCP. There is no other server.

## Privacy

These rules are in the server, not only on the pages.

- Nothing is recorded before the person accepted the consent text in force. A new text (the organization's words or the
  facts made from its settings) asks everybody again, and recording stops until they answer.
- Keys and clicks are numbers per piece of time. A call with anything that looks like typed content is refused.
- A person sees everything that is kept about them. Managers see the people they manage, owners and admins everybody.
- Every look at somebody's screenshots or places is written down, and the person sees who looked and when.
- Screenshots are in a bucket of their own (`_shot_images`), not in the engine's file storage, because that one tells the
  other portals about each file. They are never in events, MCP, reports or other portals.
- Camera pictures, window titles and places are off until an organization turns them on.
- After the days an organization chose, a sweep deletes screenshots, counts, apps and places. The hours of a day stay.

## Every organization configures its own

The page Settings has all of it: pieces and screenshots, consent text, idle time and automatic start, working days and
target, recording on days off, attendance (by the first session, or marked by the person before the app records, with the
organization's own marks), a typed full name with the consent, own pictures in the app, off-computer time, places, emails, currency, how long things are kept, and the login page of the app.
Rates and budgets are on Billing, projects, tasks and reasons on their own pages. A new organization starts with one
screenshot in ten minutes, no camera, no places and no window titles; the Overview leads its owner through the first
steps (settings, consent text, people, app) until they are done or hidden.

The app signs in through the browser: the organization's own login page (`Sign-in of the app` in the settings) opens,
then `/connect` asks the person to check the computer and the code. The app gets a token for one person, one
organization and one computer; only its hash is kept, and it is checked again on every call.

## Pages

| Section | Who | What |
| --- | --- | --- |
| Overview | everybody | My day; for managers the team now and this month; for owners the first steps |
| My time | people with access | Months, days, screenshots, places, earnings, consent, who looked, computers |
| Off-computer time | people with access | Claims and their answers |
| Messages | everybody | Conversations with managers; notices to the team |
| Get the app | everybody | Files per system, install guide, what is missing before the first session |
| Live, Activity, Approvals, Reports, Attendance | managers | Their people only; owners and admins everybody |
| Billing, Invoice drafts | owners and admins | Rates, budgets, what to bill, drafts for Finance |
| Projects, Tasks, Holidays, Leave | by role | Lists of the organization; holidays and leave also come from HR |
| People, Devices, Settings, Emails sent, Lists | managers read, owners and admins change | Access, computers, rules |
| App releases | platform team | Versions of the app for every organization |

Two pages stand outside the portal (`web/src/main.tsx`): `/connect` for the sign-in of the app, and `/downloads` with the
app's files, without signing in.

## Events

| Event | When | Holds |
| --- | --- | --- |
| `tracker.attendance.created`, `.updated` | first session of a day or the person's own mark, if the organization wants it | employee, day, time, mark (no note, no place) |
| `tracker.daily-totals.*` | a day changed | employee, day, hours, target, status; no details |
| `tracker.notices.created` | an email is due (access, claim, report) | recipient and text, for Communications |
| `tracker.invoice-requests.created` | an owner asks for a draft invoice | client, project, days, hours, amount, currency, for Finance |

It listens to `hr.holidays.*`, `hr.leave.*` and `communications.messages.updated`.

## AI apps (MCP)

People read their own hours and projects and make or withdraw claims; managers read and decide for the people they
manage. No tool gives screenshots, or the window titles or places of somebody else.

## Development

```sh
cargo run -p portal-tracker                    # API on 9126
npm run dev -w portals/tracker/web             # pages on 10126
cargo test -p portal-tracker                   # needs the test MongoDB
node scripts/coverage.mjs tracker              # web tests, 100%
```
