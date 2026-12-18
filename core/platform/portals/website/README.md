# Website portal

Runs an organization's websites: sites with their pages, components and collections, the design screen for a page or component, the blog, newsroom and solutions pages, careers (job posts and applications), contact submissions, navigation menus, newsletter subscribers and error pages.

## Modules (portal.json)

| Module | What it holds |
| --- | --- |
| sites | One record per site. Key, domains, collections it publishes (blog, careers, newsletter, case studies, newsroom) and the path of each, header and footer components, SEO and social defaults, JSON-LD, and what search engines may see (`hideFromSearch`, `blockedPaths`). A domain belongs to one site. |
| pages | A site's pages: path (unique per site), kind (page, collection list, collection detail), status, SEO fields, header and footer switches, published version. |
| fragments ("Components") | Headers, footers and sections built once and placed on many pages by key (unique per site). |
| entries | Collection entries (blog, careers, newsletter, case studies, newsroom) of a site: slug unique per site and collection, body, cover, tags, SEO, and a time to go live (`publishAt`). |
| posts ("Blog"), press-releases ("Newsroom"), solutions | The organization's own content: rich text (at most 100 000 characters with its formatting), picture, button, SEO, and a time to go live. Blog categories and solution audiences are option lists (Settings, Lists). |
| images | Pictures for the website, in folders (an option list). Each has a public address, `/media/{org}/{id}`, that stays when the picture is replaced. |
| jobs ("Job posts") | Roles on the careers page, with pay, lists (one item per line), apply-by date, HR contact, SEO and view counters. |
| applications | Applications for a job: applicant, job (`ref`), resume link or file, portfolio, cover note and status. |
| career-settings | One record (`default`): HR contact, country, default closing days, what the careers page shows and asks for. |
| submissions ("Contact submissions") | What visitors sent through the site's forms, with attachments, a status, the colleague who answers it and a note for the team. |
| nav-items ("Navigation") | Header and footer links of a site, grouped and ordered. |
| subscribers | Newsletter sign-ups: email (unique), where they signed up (`signupSource`), status. |

## Pages (`web/src/custom.tsx`)

| Section | Page |
| --- | --- |
| sites | Site cards with what each holds, search, settings and delete; a site's workspace (`?site=`, `?tab=`) with pages and components (search, settings, publish, versions, preview links, duplicate, delete; where a component is used), collections, design system (tokens, fonts, stylesheets, base CSS), code (head, body end, CSS, script) with earlier saves, and search engines (sitemap, robots.txt, what is left out and why); the design screen (`?doc=`). |
| blog, newsroom, solutions, entries | A list with search, filters, saved views, export and bulk publish, and the writing screen (`?item=new` or `?item=<id>`): text, picture from the library, schedule, SEO, preview. |
| images | The picture library: upload, rename, move between folders, replace, delete. |
| error-pages | The 404, 500 and 503 page of each site: create, then design. |
| navigation | Header and footer links per site, picked from its pages or typed, reordered with up and down. |
| careers | Job posts with status, views and applications; the job post editor (`?job=new` or `?job=<id>`). |
| applications | Applications by status, one with its resume and a status to move it on. |
| career-settings | Careers settings. |
| submissions | Submissions by form and status, searched and exported; one with its attachments, who answers it, a note, a reply by email and delete (`?submission=<id>`). |
| newsletter | Subscriber counts and list with export; add, unsubscribe and subscribe again by hand. |

The design screen builds a page or component from blocks (heading, paragraph, image, button, list, quote, divider, spacer, HTML and a placed component). It saves the blocks and the HTML they make, previews them in a sandboxed frame with the site's design system and the live components (scripts never run there), and publishes, unpublishes, shows and restores published versions (into the draft or straight live), and makes preview links. Only owners and admins change a design's script, a page's head code, the site's design system and its code.

## Extension API (`server/`, under `/api/o/{org}`, signed in)

| Area | Routes |
| --- | --- |
| Careers | `GET/POST careers/jobs` (rows with status, applications and HR contact, plus settings), `PUT careers/jobs/{id}`, `GET/PUT careers/settings` |
| Designs | `GET documents/{pages or fragments}/{id}`, `PUT .../draft` (stale `baseUpdatedAt` answers 409), `POST .../publish`, `POST .../unpublish`, `GET .../versions/{n}`, `POST .../versions/{n}/restore` (`?publish=true` makes it live; the last 30 published versions are kept), `PUT documents/pages/{id}/head` (`{headHtml}`, owners and admins) |
| Preview links | `GET/POST documents/{pages or fragments}/{id}/previews` (`{version?, hours?}`, 1 hour to 30 days; only the answer to `POST` has the `url`, the database keeps a hash), `POST previews/{id}/revoke` |
| Pages | `POST pages/{id}/duplicate` (`{title, path}`, a draft with the same design) |
| Sites | `GET sites-overview` (what each site holds), `GET sites/{id}/component-uses`, `GET sites/{id}/search-engines`, `GET/PUT sites/{id}/design`, `PUT sites/{id}/code`, `POST sites/{id}/revisions/{n}/restore` (owners and admins) |
| Navigation | `POST navigation/reorder` (`{ids}`) |

## Rules on every write (`guards.rs`)

They hold for the module API, imports, MCP and workflows alike: a domain belongs to one site; a site that still holds pages, components, entries or links stays; collections have their own paths; a component in use is not deleted, nor does its key change; a page or component goes live only with a published design; content gets its web address from its title and its publish date by itself, is scheduled only for a time ahead, and holds no scripts or frames; a submission is given only to a colleague who can open the portal.

Every minute `website.publish-due` publishes the content whose `publishAt` has come.

## MCP tools (`tools.rs`)

Besides the record tools of every module: `website_overview`, `site_search_engines`, `list_component_uses`, `get_design`, `save_design`, `publish_design`, `unpublish_design`, `restore_design_version`, `create_preview_link`, `list_preview_links`, `revoke_preview_link`, `duplicate_page`, `reorder_navigation`. They follow the same rules and roles as the pages; saving, publishing, unpublishing and restoring ask for confirmation.

## Public API (under `/api/public/o/{org}`, no sign-in)

`GET jobs`, `GET jobs/{slug}`, `POST jobs/{slug}/view`, `POST jobs/{slug}/apply`, `POST newsletter`, `POST newsletter/unsubscribe`, `POST contact`, `GET sites/{key}/page?path=` (the published page with its header, footer, components and the site's design; a missing path answers the site's `/404` page with status 404), `GET sites/{key}/navigation`, `GET content/{blog, newsroom or solutions}` and `GET content/{kind}/{slug}`, `GET sites/{key}/collections/{collection}` and `.../{slug}` (lists take `q`, `category`, `tag`, `page`, `pageSize`), `GET sites/{key}/sitemap.xml`, `GET sites/{key}/robots.txt`, `GET preview/{token}` (a whole page, never indexed). The site serves the sitemap and robots.txt at its own address from these.

Outside `/api`: `GET /media/{org}/{imageId}`, the picture of an `images` record.

These are public routes (the engine's `Extension::public_routes`): no session, no `x-portal-request`, CORS for any origin, so the visitor's browser on the organization's site calls them directly. Applying, newsletter sign-up and opt-out and the contact form are rate limited (engine `ratelimit`): 5 a minute per client address (`X-Real-IP`, set by nginx) and 300 per organization; job views 60 and 6000. Past that they answer 429.

## Events out

The engine publishes `website.<module>.created/updated` for every module. The ones other portals use:

- `website.submissions.created` (form types contact, demo and quote): the CRM portal makes a lead.
- `website.applications.created`: HR makes a candidate (stage applied, sourced from the careers page) with the
  applicant's name, email, phone, the job title at the time of applying (`role`) and `resumeUrl`.

## Tests

- Rules: `server/src/rules.rs` (`mod unit`).
- Integration (database): `server/src/tests.rs` and `server/src/tests_sites.rs`.
- Pages: `npx vitest run --root portals/website/web` from `core/platform`.
