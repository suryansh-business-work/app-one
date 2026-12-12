# Website portal

Runs an organization's websites: sites with their pages, components and collections, the design screen for a page or component, the blog, newsroom and solutions pages, careers (job posts and applications), contact submissions, navigation menus, newsletter subscribers and error pages.

## Modules (portal.json)

| Module | What it holds |
| --- | --- |
| sites | One record per site. Key, domains, collections it publishes (blog, careers, newsletter, case studies, newsroom) and the path of each, header and footer components, SEO and social defaults, JSON-LD. |
| pages | A site's pages: path (unique per site), kind (page, collection list, collection detail), status, SEO fields, header and footer switches, published version. |
| fragments ("Components") | Headers, footers and sections built once and placed on many pages by key (unique per site). |
| entries | Collection entries (blog, careers, newsletter, case studies, newsroom) of a site: slug unique per site and collection, body, cover, tags, SEO. |
| posts ("Blog"), press-releases ("Newsroom"), solutions | Content edited as plain records. |
| jobs ("Job posts") | Roles on the careers page, with pay, lists (one item per line), apply-by date, HR contact, SEO and view counters. |
| applications | Applications for a job: applicant, job (`ref`), resume link or file, portfolio, cover note and status. |
| career-settings | One record (`default`): HR contact, country, default closing days, what the careers page shows and asks for. |
| submissions ("Contact submissions") | What visitors sent through the site's forms, with attachments and a status. |
| nav-items ("Navigation") | Header and footer links of a site, grouped and ordered. |
| subscribers | Newsletter sign-ups: email (unique), where they signed up (`signupSource`), status. |

## Pages (`web/src/custom.tsx`)

| Section | Page |
| --- | --- |
| sites | Site cards and settings; a site's workspace (`?site=`, `?tab=`) with pages (new, duplicate), components, collections, design system (tokens, fonts, stylesheets, base CSS) and code (head, body end, CSS, script) with earlier saves; the design screen (`?doc=`). |
| error-pages | The 404, 500 and 503 page of each site: create, then design. |
| navigation | Header and footer links per site, reordered with up and down. |
| careers | Job posts with status, views and applications; the job post editor (`?job=new` or `?job=<id>`). |
| applications | Applications by status, one with its resume and a status to move it on. |
| career-settings | Careers settings. |
| submissions | Submissions by form and status, with attachments. |
| newsletter | Subscriber counts and list; unsubscribe by hand. |

The design screen builds a page or component from blocks (heading, paragraph, image, button, list, quote, divider, spacer, HTML and a placed component). It saves the blocks and the HTML they make, previews them in a sandboxed frame with the site's design system and the live components (scripts never run there), and publishes, unpublishes and restores published versions. Only owners and admins change a design's script, the site's design system and its code.

## Extension API (`server/`, under `/api/o/{org}`, signed in)

| Area | Routes |
| --- | --- |
| Careers | `GET/POST careers/jobs` (rows with status, applications and HR contact, plus settings), `PUT careers/jobs/{id}`, `GET/PUT careers/settings` |
| Designs | `GET documents/{pages or fragments}/{id}`, `PUT .../draft` (stale `baseUpdatedAt` answers 409), `POST .../publish`, `POST .../unpublish`, `POST .../versions/{n}/restore` (the last 30 published versions are kept) |
| Pages | `POST pages/{id}/duplicate` (`{title, path}`, a draft with the same design) |
| Sites | `GET/PUT sites/{id}/design`, `PUT sites/{id}/code`, `POST sites/{id}/revisions/{n}/restore` (owners and admins) |
| Navigation | `POST navigation/reorder` (`{ids}`) |

## Public API (under `/api/public/o/{org}`, no sign-in)

`GET jobs`, `GET jobs/{slug}`, `POST jobs/{slug}/view`, `POST jobs/{slug}/apply`, `POST newsletter`, `POST newsletter/unsubscribe`, `POST contact`, `GET sites/{key}/page?path=` (the published page with its header, footer, components and the site's design; a missing path answers the site's `/404` page with status 404), `GET sites/{key}/navigation`.

These are public routes (the engine's `Extension::public_routes`): no session, no `x-portal-request`, CORS for any origin, so the visitor's browser on the organization's site calls them directly. Applying, newsletter sign-up and opt-out and the contact form are rate limited (engine `ratelimit`): 5 a minute per client address (`X-Real-IP`, set by nginx) and 300 per organization; job views 60 and 6000. Past that they answer 429.

## Events out

The engine publishes `website.<module>.created/updated` for every module. The ones other portals use:

- `website.submissions.created` (form types contact, demo and quote): the CRM portal makes a lead.
- `website.applications.created`: HR makes a candidate (stage applied, sourced from the careers page) with the
  applicant's name, email, phone, the job title at the time of applying (`role`) and `resumeUrl`.

## Tests

- Rules: `server/src/rules.rs` (`mod unit`).
- Integration (database): `server/src/tests.rs`.
- Pages: `npx vitest run --root portals/website/web` from `core/platform`.
