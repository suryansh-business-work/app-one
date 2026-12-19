# Admin portal

`admin.dashapp.cloud`: the people of an organization and its settings. Who is a member, with which role and portals, is
owned by the super-admin: Admin asks for a change, keeps the request, the reason and the history, and marks it done when
the super-admin's event says it is applied. The person's details and custom roles live here.

## Sections

| Group | Section | Kind | What it does |
| --- | --- | --- | --- |
| People | Members | custom (`member-profiles`) | Everyone with role, portals, details, what is missing and what waits; `/members/<email>` is the person's page (details, access, the days they were here in the last year, badges, history). Plain members see a short list and can ask for portals. |
| People | Access changes | custom (`member-changes`) | Invites, access changes, suspensions, removals; waiting ones can be taken back. |
| People | Member history | custom (`member-history`) | What changed, who did it and why. Private values only say that they changed. |
| People | Members dashboard | custom | Counts by role, portal and department, and who needs attention. For owners and admins also who joined, left and was active in 7, 30, 90 or 365 days next to the period before, against the targets of the app settings, and the cities. |
| People | Roles and permissions | custom (`roles`) | Roles with a level per portal (none, view, edit, manage), copies of a role, who has it and what changed about it. |
| People | Role history | custom (`role-history`) | Every role that was made, changed or deleted: who, when, why, and what it was before. |
| People | Approvals | custom (`approvals`) | Requests from every portal; anyone can ask and take an own waiting request back; approve or deny (a denial needs a reason). Approving a request for portals also asks for that access. A request from another portal links to its page there. |
| Organization | Departments, Locations, Policies, Partners | custom, over the module list | Plain records that owners and admins write and everyone reads. Locations nest (`parent`) and have a launch status. Partners have a tab with the people who work for each company, whether they sign in here, and an invitation for those who do not. |
| Organization | Service areas | custom (`locations`) | The zones and PIN codes each location serves, zones the AI suggests, and a check of one PIN code. |
| Organization | Categories | custom (`categories`) | Three-level tree: super category, category, sub-category, with icons (also one for dark), an image, a gallery and a lock. |
| Membership | Plans, Benefits | custom | Plans and the benefits table that compares them (cells keyed by plan key). |
| Membership | Subscribers | custom (`membership-subscribers`) | Who wants to hear about which plan, and how many per plan. |
| Membership | Badges | custom (`badges`) | What members earn and the rule that gives each; give one by hand, or check the rules now. |
| Membership | Badges given | custom (`badge-awards`) | Who holds which badge and why; take one back with a reason. |
| Email | Email validations | custom | Check an address; dashboard and log of checks. |
| Settings | Branding, App settings | custom | One settings record per organization. Branding has ready themes, nine colours more for light and dark (`tokens`), and pictures for pages, emails and the mobile app. App settings also hold the targets of the members dashboard. |
| Settings | Upload settings | custom | Points to the Uploads portal, which owns and applies the rules. Values saved here before are shown read-only; nothing uses them. |

## API (`server/src/routes.rs`, under `/api/o/{org}/admin`)

Reads need a member of the organization; writes need an owner or admin (or a platform admin), except raising an
approval (and taking it back), asking for portals and changing their own contact details. Roles and their history, people,
approvals, categories, badges given, the three settings modules and email validations are `"writes": "extension"`: the generic
module API refuses to write them, so their rules cannot be skipped. For the other modules it refuses writes of plain members.

| Route | Does |
| --- | --- |
| `POST roles`, `PUT roles/{id}` | `{ values, version?, copy?, reason? }`: name, key, description, status. A new role has no permissions, or those of the role in `copy`; the key never changes and a system role keeps its name. |
| `PUT roles/{id}/permissions` | `{ permissions, version, reason? }`: levels per catalog portal; `none` is dropped; stores the JSON and the count. An admin cannot give more to a role they hold (403). |
| `DELETE roles/{id}?version=&reason=` | Deletes a role; system roles stay (403). Its history stays. |
| `GET roles/{id}/about` | Who has the role and what changed about it; owners and admins only. |
| `GET access?keys=a,b` | The strongest level per portal that these (non-archived) roles give. |
| `POST approvals` (any member) | `{ values }`: raises a request; it starts `pending`, asked by the caller, undecided. |
| `POST approvals/{id}/withdraw` | `{ version }`: takes back an own request that still waits. |
| `POST approvals/{id}/decide` | `{ decision: approve\|deny, notes, version }`. 409 once decided, 403 for your own request. |
| `GET/PUT settings/branding`, `GET/PUT settings/app` | The settings record, created on the first save; branding also answers `warnings` about colours that are hard to read; colours, links, formats, time zone, age, portals and targets are checked. |
| `PUT partners/{id}/people` | `{ people: [{ name, email, phone, role }], version }`: who works for a partner, up to 100. The generic module API leaves them as they are. |
| `POST categories`, `PUT/DELETE categories/{id}` | Level rules for the parent, unique names among siblings, slug from the name; level and parent are fixed after creation; delete takes the branch. |
| `PUT categories/{id}/lock` | `{ locked, version }`, owners only: a locked category keeps its name and state and cannot be deleted. |
| `PUT locations/{id}/zones` | `{ zones: [{ name, pins }], version }`: a PIN code is in one zone of a location. |
| `POST suggest-zones` | `{ city, state?, country? }`: zones from the AI; saves nothing. |
| `GET service-area?pin=` (any member) | Whether a PIN code is served, and by which location and zone. |
| `GET plan-interest` | Subscribers per plan. |
| `POST badge-awards`, `POST badge-awards/{id}/revoke`, `POST badge-awards/check` | `{ badge, email, reason }` gives one, `{ reason }` takes one back, the last gives what the rules say. |
| `GET badge-awards/progress?email=` | Each badge with whether the person holds it and how far they are; others only for owners and admins. |
| `POST email-validations`, `POST email-validations/{id}/revalidate` | Runs the checks (syntax, MX, SMTP RCPT, catch-all probe, throwaway and role addresses) and logs a record. |
| `GET email-validations/stats?days=` | Totals by verdict, unique addresses, per day, per portal, and failing tests over 7 to 365 days, with the totals of the period before. |
| `GET email-validations/log` | The log by verdict, mode, portal, days and text. |
| `GET members`, `GET members/{email}`, `GET members/{email}/history` | The people, one person and their history. Plain members get short lines about others, and no reasons about themselves. |
| `GET member-stats?days=` | Owners and admins: who joined, left and was active per day over 7 to 365 days, with the totals of the period before, the cities and the targets. Joins come from the "Joined on" date; `undated` says how many have none. |
| `GET members/{email}/activity` | The days of the last year a person was here; their own, or for owners and admins. |
| `PUT members/{email}/profile` | `{ values, version?, reason? }`: own contact details for everyone, work details for owners and admins. |
| `PUT members/{email}/roles` | `{ roles, reason }`: the custom roles someone holds. |
| `POST member-changes`, `POST member-changes/{id}/cancel` | `{ action: invite\|access\|suspend\|restore\|remove, email, name?, role?, portals?, reason }`: asks for a change, or takes one back. |
| `POST access-requests` | `{ portals, reason }`: a plain member asks; it lands in Approvals. |

Without signing in (`server/src/plans.rs`, `locations.rs`, under `/api/p/{org}`, limited per address):

| Route | Does |
| --- | --- |
| `GET plans` | The active plans and the benefits table. |
| `POST plan-subscribers` | `{ email, name?, plan?, channel? }`: waits to hear about a plan; the answer never tells whether the address was known. |
| `GET service-area?pin=` | Whether a PIN code is served. Locations that are only planned are left out. |

## Access rules (`access.rs`, `roles.rs`)

The pages and the MCP tools go through the same checks: nobody changes their own access, only an owner changes an owner or
makes one, an organization always keeps an owner (changes that wait count), one change per person waits at a time, and
every change needs a reason of 3 to 500 characters.

An admin cannot raise a role they hold (an owner has everything already). Every change of a role writes a line
in Role history, which nobody can edit.

## Events

| Event | Use |
| --- | --- |
| `admin.member-changes.created` / `.updated` (sent) | A change of access that waits, or was taken back. |
| `superadmin.member.upserted` / `.removed` (read) | The access someone really has: settles the waiting change and adds a history line. |
| `superadmin.member.email-changed` (read) | `{ org, from, to }`: details, custom roles, badges, waiting requests, activity and the people they manage move to the new address; the old one is marked as left. |
| `superadmin.member.seen` (read) | `{ org, email, day }`: someone was here that day. Kept for 400 days in `member_days`, without time, place or device. |
| `<portal>.approval-requests.asked` (read) | `{ ref, title, requestedBy, type?, summary?, details?, subjectName?, subjectEmail?, dueDate?, link? }`: a request from another portal, once per `ref`. `link` is a path of that portal. |
| `<portal>.approval-requests.closed` (read) | `{ ref }`: the portal no longer needs the answer; the request counts as taken back. |
| `admin.approvals.updated` (sent) | The decision. `source` is `<portal>:<ref>`, so the portal that asked finds its own request. |
| `superadmin.member-change.updated` (read) | `{ id, status: "refused", response }`: the change was refused. |

## Schedule and AI

`admin.badges` gives the badges whose rule is met, every six hours. The AI prompts `admin.zones.system` and
`admin.zones.suggest` can be edited in the AI portal.

## MCP tools (`tools.rs`)

Members, their history, details and custom roles, the figures of the members dashboard and the days someone was here; the people of a partner; access changes (need a confirmation); roles, permissions and their history;
asking for, taking back and deciding approvals; organization settings; categories and their lock; service areas and zones;
interest in plans; badges (progress, give, revoke); checking an address, the counts and the log. Every tool checks the
caller's role on the server; members only get `list_approvals`, `raise_approval`, `withdraw_approval`, `check_service_area`,
`get_member_activity` and `get_badge_progress` of these new ones, with their own data.

The rules live in `access.rs`, `people.rs`, `rbac.rs`, `approvals.rs`, `categories.rs`, `settings.rs`, `email.rs`,
`email_reports.rs`, `roles.rs`, `locations.rs`, `plans.rs`, `awards.rs`, `activity.rs`, `intake.rs` and `partners.rs`; `tests.rs` and `tests/` run the routes end to end against MongoDB (`TEST_MONGODB_URI`) with a fake mail verifier.

## Web (`web/src`)

One file per custom page with a `*.test.tsx` next to it; `schemas.ts` holds the form rules (the same messages the
server uses) and `api.ts` the calls. Run the tests with `npx vitest run --root portals/admin/web` from `core/platform`.
