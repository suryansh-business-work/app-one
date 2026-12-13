# Website portal: Duncit parity checklist (website pages and portal shell)

This list covers what Duncit's Website portal does outside its CMS, and what dashapp's `website` portal must do to
match it. Each item is one thing to build or check. Tick it only when dashapp does it, with tests.

## Scope

**In scope:**

- Duncit `portals/website-app/src/pages/website/**`.
- The portal shell: `App.tsx`, `main.tsx`, `config/*`, `lib/session.ts`, `components/*` and `pages/LoginPage.tsx`.
- The shared `packages/*` code those pages use.
- The Duncit server modules behind those pages.

**Out of scope:** `pages/cms/**` (the `/sites/*` routes), which is covered by its own checklist.

**Path prefixes used below:**

| Prefix | Means |
| --- | --- |
| `W/` | Duncit `portals/website-app/src/` |
| `PK/` | Duncit `packages/` |
| `S/` | Duncit `server/src/modules/` |
| `D/` | dashapp `core/platform/portals/website/` |
| `UI/` | dashapp `core/platform/ui/src/` |
| `EN/` | dashapp `core/platform/engine/src/` |

All Duncit paths are read-only references. Nothing in Duncit is changed.

**Status words:**

- **missing**: dashapp has nothing for it.
- **shallow**: dashapp has the area, but some behaviour listed here is absent.
- **equivalent**: every item here is met.

## Cross-cutting list behaviour

Every Duncit list in this portal is a `DuncitTable` (`PK/table/src/*`). The list items in each group below say
"DuncitTable list". That means all of the following must work:

- [ ] Paging is done on the server, with 25, 50 or 100 rows per page. (`PK/table/src/*`, `S/table-query.schema.ts`)
- [ ] Clicking a column header sorts by that column. Only columns on the server's sort allowlist are sortable. (`PK/table/src`)
- [ ] Each column has a filter popover that matches its type. (`PK/table/src`)
  - text: contains or equals
  - enum: pick one or more values
  - date: before, after or between
  - number: comparison
  - boolean: yes or no
- [ ] Active filters show as chips that can be removed one at a time. (`PK/table/src`)
- [ ] A global search box searches the entity's search fields on the server. (`PK/table/src`)
- [ ] A column chooser hides and shows columns. Some columns are hidden by default. The choice is saved per user and per `tableId` (`useTablePrefs`). (`PK/table/src`)
- [ ] Download: this page or all rows, as CSV or JSON (`TableDataActions`). (`PK/table/src`)
- [ ] A "GET API" dialog shows the request that gives the same rows (`tableApi`). (`PK/table/src`)
- [ ] Where enabled: row selection with bulk delete (`TableBulkDeleteProvider`). (`PK/table/src/bulk/*`)
- [ ] Where enabled: a change-log drawer (`TableChangeLogProvider`). Each entry shows field, old value, new value, actor, IP, user agent and time. (`PK/table/src/changeLog/*`)
- [ ] An actions column with icon buttons (`actionsColumn`). (`PK/table/src`)
- [ ] An empty state with a sentence specific to the list. (`PK/table/src`)

**dashapp today:**

- `UI/records/RecordTable.tsx` and `UI/records/ModuleToolbar.tsx` (generic module sections) provide:
  - paging and sort
  - `q` search
  - equality filters on select and boolean fields
  - a deleted view with restore
- The Website custom pages use a plain MUI `Table`. Each fetches the first 200 records (`D/web/src/api.ts` `listPath`) and has:
  - no paging, sort or column filters
  - no column chooser and no download
  - no bulk actions and no change log
  - in most of them, no search

The shared blocks this needs are listed at the end of this file.

---

## 1. Portal shell, sign-in and access (`shell`)

**Duncit routes:** `/login`, `/profile`, `*` → `/`, plus the route table itself.

**Sources (10 files):**

- `W/App.tsx`, `W/main.tsx`, `W/apollo.ts`, `W/theme.ts`
- `W/config/app-config.ts`, `W/config/url-configs.ts`
- `W/lib/session.ts`
- `W/components/AppShell.tsx`, `W/components/DateTimeField.tsx`
- `W/pages/LoginPage.tsx`
- `W/pages/website/index.ts`

### Screens

- [ ] Route table (`W/App.tsx`):
  - Every page is wrapped in `authed()` (`createAuthed({ getToken, wrap: AppShell })`).
  - An unknown path redirects to `/`.
  - `/careers/new` and `/careers/:jobId` are full pages, not dialogs.
  - `/apps/:appId` is a detail page.
- [ ] Sign-in page (`W/pages/LoginPage.tsx`, `W/config/app-config.ts`): `PortalLoginPage` with:
  - the accent `#2563eb`
  - a promo panel: tagline, promo title ("Your site, managed"), promo text and image.
  - dashapp uses the platform gateway sign-in, which is equivalent. Keep the per-portal promo copy if the gateway supports it.
- [ ] Sidebar nav (`W/config/app-config.ts`), in this order:
  - Dashboard `/`
  - Websites `/sites`
  - Newsletter Submission `/newsletter`
  - Contact Submission `/contact-submissions`
  - Careers `/careers`
  - Job Applications `/job-applications`
  - Navigation `/navigation`
  - Solutions `/solutions`
  - Earn `/earn` (becomes "Promo section")
  - Apps `/apps` (becomes "Product pages")
  - `/blog`, `/newsroom`, `/reels` and `/reels/settings` are routes without a sidebar entry. Duncit reaches them from inside a site.
- [ ] Header (`W/components/AppShell.tsx` → `PortalAppShell`): breadcrumbs, user menu, profile link and sign-out.
- [ ] Profile page `/profile` (`W/App.tsx` → shared `ProfilePage`). In dashapp this is the platform account page, so it needs no portal-specific work.
- [ ] Date and time input (`W/components/DateTimeField.tsx`):
  - MUI X `DateTimePicker` that reads and writes ISO strings
  - optional `minDateTime`
  - clearable.
  - Used by job "apply by" and by content "published at".
- [ ] "View live" links (`W/config/url-configs.ts` `mainSiteUrl` via `productDomain('main_site_url')`):
  - Duncit builds `<main site>/careers/<slug>`.
  - In dashapp, build them from the site record's first domain.
- [ ] All copy is i18n keys under `websiteApp.*`, with an English fallback bundle (`WEBSITE_APP_BUNDLE`). (`W/main.tsx`)
- [ ] Client errors are reported under `logs.portal['website-app']`. In dashapp, they go to the logs portal. (`W/main.tsx`)
- [ ] Each request carries the app name for the rate limiter. (`W/apollo.ts`)

### Server behaviour and permissions

- [ ] The console opens only for the role `WEBSITE_MANAGER`. Deployment config can override this (`VITE_REQUIRED_ROLES`). (`W/config/app-config.ts`, `W/lib/session.ts`)
- [ ] Content, careers, navigation, reels and promo:
  - Read: SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, SUPPORT_USER, WEBSITE_MANAGER.
  - Write: the same list without SUPPORT_USER.
  - Sources: `S/content/websiteContent/websiteContent.resolver.ts`, `S/content/careers/careers.resolver.ts`, `S/content/websiteNav/websiteNav.resolver.ts`.
- [ ] Applications: SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, WEBSITE_MANAGER. (`S/content/jobApplication/jobApplication.resolver.ts`)
- [ ] Contact and newsletter: SUPER_ADMIN, CITY_ADMIN, WEBSITE_MANAGER. (`S/crm/contact/contact.resolver.ts`, `S/crm/newsletter/newsletter.resolver.ts`)
- [ ] Generic form for dashapp:
  - a "Website manager" member role that can write everything here
  - a read-only "Website viewer" role, for support staff, that can read content, careers and settings but write nothing.

### dashapp today

- `UI/PortalApp.tsx` provides the shell.
- `D/portal.json` sections are grouped Sites, Content, Careers and Audience.
- Access is org owner/admin vs member (`UI/context.ts` `canManage`).

**Status: shallow.** Gaps:

- No per-portal manager or read-only role. Every member sees the same thing, and only owners/admins manage.
- No sidebar entries for the reel slider, promo section or product pages, because those features are missing.
- Inputs that need a time use the native `datetime-local` input or a date-only input.
- No i18n.
- "View live" links are not built.

---

## 2. Overview dashboard (`dashboard`)

**Duncit route:** `/`

**Sources (2 files plus packages):**

- `W/pages/website/dashboard/DashboardPage.tsx`, `W/pages/website/dashboard/index.tsx`
- `PK/dashboard/src/*`: `DuncitDashboard`, layout queries, download
- `S/platform/dashboardLayout/*`

### Screen

- [ ] Header: "Hi {first name}, welcome back" and a subtitle. (`DashboardPage.tsx`)
- [ ] Five stat tiles (`DashboardPage.tsx`):
  - Each tile is 4 wide by 2 high by default, with a minimum of 2 by 2.
  - Each tile is a link to its section.

| Tile | Value | Hint | Link |
| --- | --- | --- | --- |
| Careers | count of all CAREERS content records | "posts" | `/careers` |
| Newsroom | count of NEWSROOM records | "entries" | `/newsroom` |
| Blog | count of BLOG records | "articles" | `/blog` |
| Newsletter | total subscribers | active count (no `unsubscribed_at`) | `/newsletter` |
| Contact | total submissions | count with status NEW | `/contact-submissions` |

- [ ] Data comes from the full-list queries `WEBSITE_CONTENT`, `NEWSLETTER_SUBSCRIBERS` and `CONTACT_SUBMISSIONS`, counted in the browser. dashapp should count on the server through KPIs. (`DashboardPage.tsx`)
- [ ] Customise mode (`PK/dashboard/src`):
  - The toolbar has Customise, then Save, Reset and Cancel.
  - Widgets can be dragged and resized on a gridstack grid.
  - An "Arrange" menu offers auto-layout.
- [ ] The layout is saved per user and per dashboard id (`website.overview`) on the server (`PK/dashboard/src/queries*`, `S/platform/dashboardLayout/dashboardLayout.schema.ts`):
  - `myDashboardLayout(dashboard_id)` returns null until the user customises, so the default layout is used.
  - `saveDashboardLayout(dashboard_id, items)`
  - `resetDashboardLayout(dashboard_id)`
- [ ] Download the dashboard as a PNG (modern-screenshot). (`PK/dashboard/src/download*`)

### MCP

- **Duncit:** the platform-category tools `my_dashboard_layout`, `save_dashboard_layout` and `reset_dashboard_layout`.
- **dashapp must expose:** the engine `summary` tool, which exists (`EN/mcp.rs`). Layout read and save tools are needed only if layouts are stored.

### dashapp today

`D/portal.json` overview section.

- KPIs: `new-submissions`, `open-jobs`, `new-applications`, `active-subscribers`, `published-pages`, `published-posts`, `posts-due`, `hire-rate`, `spam-rate`.
- Widgets: submissions per day, applications by job/day/status, submissions by form, subscribers by source, pages by site, entries by collection, posts by status.
- These come from `UI/sections/OverviewSection.tsx` and `UI/charts/KpiTiles.tsx`.

**Status: shallow.** Gaps:

- No greeting.
- KPI tiles do not link to their section.
- No customise, drag, resize, save, reset or arrange.
- No per-user saved layout.
- No PNG download.
- Missing KPIs:
  - total job posts
  - newsroom entry count
  - total blog posts (`published-posts` counts published only)
  - total subscribers with active as the hint
  - total submissions with new as the hint
- `open-jobs` counts published jobs that are not closed, but ignores `applyBy`, so expired jobs are counted as open. Duncit's OPEN status excludes them.

---

## 3. Blog, newsroom and solutions content (`content`)

**Duncit routes:** `/blog`, `/newsroom`, `/solutions`

**Sources (16 files):**

- `W/pages/website/content/`:
  - `ContentManager.tsx`, `ContentTable.tsx`, `ContentDialog.tsx`, `queries.ts`, `index.tsx`
  - `website-content/website-content.form.tsx`, `website-content.types.tsx`, `SolutionFields.tsx`, `index.tsx`, `website-content.form.cy.tsx`
- `W/pages/website/blog/BlogPage.tsx` and `index.tsx`
- `W/pages/website/newsroom/NewsroomPage.tsx` and `index.tsx`
- `W/pages/website/solutions/SolutionsPage.tsx` and `index.tsx`
- `PK/media-picker/*` (`SingleImageUploadField`), `PK/utils/src/solutions.ts`

**Server:** `S/content/websiteContent/websiteContent.model.ts`, `.validator.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`

### List screen: `ContentManager` with `ContentTable`, one per type

- [ ] Page header with title and description from `websiteApp.contentTypes.<TYPE>.*`, and a "New entry" button. (`ContentManager.tsx`)
- [ ] DuncitTable list on `websiteContentTable`, with extra filter `type eq <TYPE>` and tableId `website-content-<type>`. (`ContentTable.tsx`)
- [ ] Columns (`ContentTable.tsx`):

| Column | Shown as |
| --- | --- |
| Entry | image avatar, title, and `/slug` under it |
| Category | `—` when empty |
| Status | chip: Published (success) or Draft (default) |
| Published | `published_at` date and time |
| Order | `sort_order`, hidden by default |
| Created | hidden by default |
| Actions | edit and delete |

- [ ] Default sort: `sort_order` ascending, then `published_at` descending, then `created_at` descending. (`ContentTable.tsx`, `websiteContent.service.ts`)
- [ ] Search placeholder "Search title, slug or category". The server searches title, slug and category. (`ContentTable.tsx`, `websiteContent.service.ts`)
- [ ] Sortable: title, slug, category, published_at, sort_order, is_published, created_at, updated_at. (`websiteContent.service.ts`)
- [ ] Filterable: type, title, category, is_published, published_at, sort_order, created_at, audience, coming_soon. (`websiteContent.service.ts`)
- [ ] Empty state text per type. (`ContentTable.tsx`)
- [ ] Row action Edit opens the dialog. (`ContentManager.tsx`)
- [ ] Row action Delete asks a destructive confirm ("Delete '{title}'?"), then shows a snackbar "<Label> entry deleted". (`ContentManager.tsx`)
- [ ] Download, column chooser and GET API, as described in "Cross-cutting list behaviour". (`ContentTable.tsx`)

### Create and edit dialog (`ContentDialog`, maxWidth md, title "New/Edit <label> entry")

| Field | Input | Rules and default | Source |
| --- | --- | --- | --- |
| title | text | required, 160 characters max | `website-content.form.tsx` |
| sort_order | number | whole number 0 to 9999; default 0 | `website-content.form.tsx` |
| slug | text | 180 max; helper says blank is made from the title | `website-content.form.tsx` |
| category | text | 80 max; required only for SOLUTIONS | `website-content.form.tsx`, `SolutionFields.tsx` |
| published_at | date and time (`DateTimeField`) | default now; empty becomes null | `website-content.form.tsx` |
| audience | select | SOLUTIONS only; required there | `SolutionFields.tsx` |
| coming_soon | switch | SOLUTIONS only | `SolutionFields.tsx` |
| summary | multiline | 500 max | `website-content.form.tsx` |
| body | multiline | 50,000 max | `website-content.form.tsx` |
| image_url | `SingleImageUploadField` | upload to folder `/website` or paste a URL; http(s), mailto or tel | `website-content.form.tsx` |
| cta_label | text | 60 max | `website-content.form.tsx` |
| cta_url | link | http(s), mailto, tel or `/path` | `website-content.form.tsx` |
| is_published | switch | default on | `website-content.form.tsx` |

- [ ] Each row of the table above is one item to build or check.
- [ ] The audience select offers the dashapp generic values: businesses, teams, partners, creators, communities. The Duncit values are excluded (see Excluded).
- [ ] `toContentInput` drops a blank slug, so the server generates it. It also nulls an empty `published_at`, and sends audience and coming_soon only for SOLUTIONS. (`website-content.types.tsx`)
- [ ] After saving, a snackbar shows "<Label> entry saved" and the table reloads. (`ContentManager.tsx`)

### Server behaviour

- [ ] The model has a unique index on (type, slug) and timestamps. A CAREERS record also holds the `job` subdocument (see `job-posts`). (`websiteContent.model.ts`)
- [ ] Validation (`websiteContent.validator.ts` and its tests):
  - type required; title required and at most 160 characters
  - slug at most 180; summary at most 500; category at most 80
  - image and CTA URLs must be http(s), mailto or tel
  - `sort_order` a whole number, 0 or more
  - a solution needs an audience; a solution needs a category; only a solution may have an audience.
- [ ] `normalizeInput` (`websiteContent.service.ts`):
  - It slugifies: lower case, `[^a-z0-9]+` becomes `-`, at most 180 characters, from the slug or else the title.
  - An empty result answers BAD_USER_INPUT "Slug could not be generated".
- [ ] A duplicate (type, slug) answers CONFLICT "Slug already exists for this page type". (`websiteContent.service.ts`)
- [ ] `category_slug` is computed from the category. Solutions live at `/solutions/<category_slug>/<slug>` (`solutionPath`). (`websiteContent.service.ts`, `PK/utils/src/solutions.ts`)
- [ ] The public read `publicWebsiteContent(type)` returns published entries only, in the default sort. For CAREERS it returns open jobs only. (`websiteContent.service.ts`)
- [ ] Solutions are grouped for the site, first by audience and then by category. A coming-soon solution is listed but not linked (`groupSolutions`, `isListableSolution`). (`PK/utils/src/solutions.ts`)
- [ ] On first boot the server seeds three sample blog posts (`seedDefaults`). The Venue Kit solution seed is excluded. (`websiteContent.service.ts`)

### MCP

**Duncit tools:**

- `website_website_content`
- `website_website_content_table`
- `website_public_website_content`
- `website_create_website_content`
- `website_update_website_content`
- `website_delete_website_content`

**dashapp must expose:**

- Generic `list_records`, `get_record`, `create_record`, `update_record` and `delete_record` on `posts`, `press-releases` and `solutions`. These exist (`EN/mcp.rs`).
- A public-read tool, `website_published_content(module)`, that returns what the site shows.

### dashapp today

`D/portal.json` has three generic modules, shown through `ModuleSection`:

- `posts` (Blog), with an extra `status` (draft, in-review, scheduled, published) plus author, tags and category select
- `press-releases` (Newsroom), with kind, outlet and media contact
- `solutions`

Each has a unique slug: (`category`, `slug`) for solutions, `slug` for the others.

**Status: shallow.** Gaps:

- `slug` is required. There is no slug made from the title, and no "could not be generated" error.
- `imageUrl` is a plain URL text box. It needs an image upload or picker with a preview.
- `publishDate` is a date. Duncit uses date and time, with a default of now.
- There is no dialog editor tuned per type. Solution-only fields are not hidden for other types, though the modules are separate so this matters less.
- The table has no image or slug cell, no hidden-by-default columns, no default sort of order then date, no column filters, no download and no column chooser.
- There is no public read API for published posts, news or solutions. Only site pages (`entries`) render publicly.
- There is no grouping of solutions by audience and category, and no `/solutions/<category>/<slug>` path helper.
- The delete confirm and snackbar wording need checking.
- `posts.status = scheduled` has no job that publishes it at `publishDate`. This needs checking.
- No sample posts are seeded.

---

## 4. Job posts: list, editor and stats (`job-posts`)

**Duncit routes:** `/careers` (tab `jobs`), `/careers/new`, `/careers/:jobId`

**Sources (18 files):**

- `W/pages/website/careers/CareersPage.tsx`, `index.tsx`, `labels.ts`, `queries.ts`
- `job-posts/JobPostsTab.tsx`, `job-posts/useJobPostColumns.tsx`
- `job-post-editor/JobPostEditorPage.tsx`, `job-post-editor/JobStats.tsx`
- `job-post-editor/job-post-form/`: `RoleSection.tsx`, `DescriptionSection.tsx`, `PaySection.tsx`, `PublishSection.tsx`, `FormSection.tsx`, `job-post.form.tsx`, `job-post.rules.ts`, `job-post.types.tsx`, `index.tsx`, `job-post.form.cy.tsx`
- `PK/tabs` (`useTabParam`)

**Server:** `S/content/careers/`:

- `jobDetails.model.ts`, `jobStatus.ts`
- `jobPost.admin.service.ts`, `jobPost.public.service.ts`, `jobPost.mapper.ts`, `jobPost.validator.ts`
- `jobApplications.stats.ts`
- `careers.resolver.ts`, `careers.schema.ts`, `careers.apply.ts`

### Careers page (`CareersPage.tsx`)

- [ ] Page header "Careers" with tabs `jobs` and `settings`. The tab is kept in the URL (`useTabParam`).

### Job list (`JobPostsTab.tsx`, `useJobPostColumns.tsx`)

- [ ] DuncitTable list on `jobPostsTable`, tableId `website-job-posts`.
- [ ] Toolbar button "New job" opens `/careers/new`. Clicking a row opens `/careers/:id`.
- [ ] Default sort: `sort_order` ascending, then `created_at` descending. Search placeholder covers title, department and location.
- [ ] Columns (`useJobPostColumns.tsx`):

| Column | Shown as | Default |
| --- | --- | --- |
| Job | title, with "department · location" under it | shown |
| Department | text | hidden |
| Location | text | hidden |
| Status | StatusChip, not sortable or filterable: DRAFT default, OPEN success, CLOSED warning, EXPIRED error | shown |
| Apply by | date and time, or "No end date" | shown |
| Views | number, not filterable | shown |
| Unique views | count column, not sortable or filterable | hidden |
| Applications | count column | shown |
| Applicants | distinct emails | hidden |
| New | count of NEW applications | shown |
| Type | enum | hidden |
| Work mode | enum | hidden |
| On website | boolean | hidden |
| Posted | `published_at` | hidden |
| Actions | see the next item | shown |

- [ ] Row actions (`useJobPostColumns.tsx`, `JobPostsTab.tsx`):
  - **View live** opens `<site>/careers/<slug>` in a new tab. It shows only when the job is published.
  - **View applications** opens `/job-applications?job=<id>`.
  - **Edit**.
  - **Delete** uses `deleteWebsiteContent` after a destructive confirm, then shows `notifySuccess`.
- [ ] The server table config (`jobPost.admin.service.ts`):
  - search: title, slug, category, job.location
  - sort: title, department (stored as category), location, apply_by, view_count, sort_order, published_at, created_at
  - filter: title, department, location, employment_type, work_mode, is_published, applications_closed, apply_by, created_at.
- [ ] Application counts per job come from one aggregate (`jobApplications.stats.ts`):
  - applications = all
  - applicants = distinct emails
  - new_applications = status NEW.

### Editor page (`JobPostEditorPage.tsx`)

- [ ] Page header "Create job" or "Edit job", with the job title as subtitle and a Back button. It loads `careerSettings` and `jobPost(id)`.
- [ ] When editing, `JobStats` shows stat cards for views, unique views, applications, applicants and new, plus "Last viewed {date time}". (`JobStats.tsx`)
- [ ] After a failed submit, an alert says to fix the errors. After saving, `notifySuccess` shows and the page goes back to the list. (`job-post.form.tsx`, `JobPostEditorPage.tsx`)

**Role section** (`RoleSection.tsx`):

| Field | Rules |
| --- | --- |
| title | required, 160 max |
| slug | 180 max; helper says blank is made from the title |
| department | required, 80 max |
| location | required, 120 max |
| employment_type | select FULL_TIME, PART_TIME, INTERNSHIP, CONTRACT, FREELANCE, TEMPORARY; default FULL_TIME |
| work_mode | select ON_SITE, REMOTE, HYBRID; default ON_SITE |
| summary | required, 500 max |
| image_url | image upload to `/website/careers` or paste; http(s); 1000 max |

**Details section** (`DescriptionSection.tsx`):

- description: required, 20,000 max, multiline.
- responsibilities, requirements, nice_to_have, skills, benefits: one item per line, at most 30 lines of at most 300 characters each.

**Pay section** (`PaySection.tsx`, `job-post.rules.ts`):

| Field | Rules |
| --- | --- |
| experience_min, experience_max | whole number 0 to 60; max at least min |
| openings | 0 to 10,000; default 1 |
| education | 160 max |
| salary_min, salary_max | 0 to 1e9; max at least min |
| salary_currency | ISO 3 letters, upper-cased; default INR |
| salary_period | MONTH or YEAR |
| show_salary | when on, needs a min or a max |

**Publish section** (`PublishSection.tsx`):

| Field | Rules |
| --- | --- |
| apply_by | `DateTimeField`; a new post defaults to now plus `default_expiry_days`, or blank when that is 0 |
| applications_closed | switch |
| hr_email | optional email, 254 max; helper names the settings default |
| hr_phone | `+?\d{6,15}` |
| sort_order | 0 to 9999 |
| is_published | default on |

**SEO** (`PublishSection.tsx` or `FormSection.tsx`):

- seo_title: 70 max
- seo_description: 170 max

- [ ] Each field row above is one item to build or check.
- [ ] `toJobPostValues` maps an old job with no type or mode to the defaults. `toJobPostInput` turns blank numbers into null and splits list fields into lines. (`job-post.types.tsx`)

### Server behaviour

- [ ] Status (`jobStatus.ts`):
  - not published → DRAFT
  - `applications_closed` → CLOSED
  - `apply_by` at or before now → EXPIRED
  - otherwise OPEN.
  - `openJobsFilter` gives the same rule as a database query.
- [ ] Slugs (`jobPost.admin.service.ts`):
  - On edit, the slug is kept unless it is changed.
  - The reserved slug `post` is refused with "Choose a different web address".
  - A duplicate answers CONFLICT "Another job already uses this web address (slug)".
- [ ] `published_at` is set the first time a job is published. (`jobPost.admin.service.ts`)
- [ ] Update is partial: only the fields sent are written. (`jobPost.admin.service.ts`)
- [ ] Public mapping (`jobPost.mapper.ts`):
  - Salary is hidden unless `show_salary`.
  - `hr_email` and `hr_phone` fall back to the settings.
  - `apply_by_label` and `posted_label` are formatted in the app's time zone.
  - The applicant count is included only when `show_applicant_count`.
- [ ] Public reads (`jobPost.public.service.ts`):
  - `publicJobPosts` returns published jobs, with closed or expired ones only when `show_closed_jobs`.
  - `publicJobPost(slug)`.
  - `publicCareerSettings`.
- [ ] `recordJobPostView(job_id, first_view)` adds to `view_count`, and to `unique_view_count` on a first view. It sets `last_viewed_at` and does not touch `updated_at`. (`jobPost.public.service.ts`, `jobDetails.model.ts`)

### MCP

**Duncit tools:**

- `website_job_posts_table`, `website_job_post`
- `website_create_job_post`, `website_update_job_post`
- `website_public_job_posts`, `website_public_job_post`
- Delete goes through `website_delete_website_content`.
- `recordJobPostView` is denylisted.

**dashapp must expose:** the extension tools below, built with `Extension::mcp_tools` (`EN/extension.rs`). None exist yet. Generic writes refuse `jobs` because it is `writes: extension`.

- `website_list_jobs`: with status and application counts.
- `website_get_job`: with stats.
- `website_create_job`.
- `website_update_job`: version and reason.
- `website_delete_job`.
- `website_set_job_published`: publish or unpublish.
- `website_close_job_applications`.

### dashapp today

**Sources:**

- Web: `D/web/src/careers/Careers.tsx` and `D/web/src/careers/JobEditor.tsx` (editor chosen by `?job=`), `D/web/src/schemas.ts`.
- Server:
  - `D/server/src/routes.rs`: `GET/POST careers/jobs`, `PUT careers/jobs/{id}`
  - `D/server/src/rules.rs`: `status_of`, `job_slug`, `slugify`, limits including 30 lines of 300 characters, `public_job`
  - `D/server/src/public.rs`: `GET jobs`, `GET jobs/{slug}`, `POST jobs/{slug}/view`.

**Status: shallow.** Gaps:

- The list is a plain table with Role, Type, Status, Views (with unique), Applications (with new) and HR contact. It has:
  - no paging, sort, search, filters, column chooser or download
  - no Apply by, Applicants, Posted or On website columns (`JobRow.applicants` is computed but not shown)
  - no row actions: view live, view applications, edit, delete.
- **No delete for job posts at all.** There is no route, and the generic delete is refused for `writes: extension`.
- **No stats panel in the editor.** There is no `lastViewedAt` field, and the view endpoint does not record the time.
- **No image for a job.** There is no `imageUrl` field and no upload.
- `applyBy` is edited as a date, not a date and time. The model field is `datetime`.
- The editor is a section state (`?job=`), not its own route. This is acceptable, but Back and Cancel must behave the same way.
- The rules to check against `D/web/src/schemas.ts` (`jobIssues`):
  - experience max at least min
  - salary max at least min
  - show salary needs a min or max
  - phone pattern
  - SEO limits of 70 and 170
- `open-jobs` KPI ignores expiry (see `dashboard`).
- No MCP tools for jobs.

---

## 5. Careers settings (`career-settings`)

**Duncit route:** `/careers?tab=settings`

**Sources (5 files):** `W/pages/website/careers/career-settings/CareerSettingsTab.tsx`, and in `career-settings-form/`: `career-settings.form.tsx`, `career-settings.types.tsx`, `index.tsx`, `career-settings.form.cy.tsx`

**Server:** `S/content/careers/careerSettings.model.ts`, `careerSettings.service.ts`, `careers.apply.ts`

### Form

**Contact heading:**

| Field | Rules |
| --- | --- |
| hr_email | required, email, 254 max |
| hr_name | 120 max |
| hr_phone | `+?\d{6,15}` |

**Rules heading:**

| Field | Rules and default |
| --- | --- |
| default_expiry_days | whole number 0 to 365; default 30 |
| country_code | 2 letters, upper-cased; default IN |
| notify_hr_on_application | switch; default on |
| require_phone | switch |
| require_resume | switch |
| show_applicant_count | switch |
| show_closed_jobs | switch |

- [ ] Each field above is one item to build or check. (`career-settings.form.tsx`)
- [ ] Saving shows a success notice. Validation errors from the server show on the matching fields. (`CareerSettingsTab.tsx`)

### Server behaviour

- [ ] Settings are a singleton with key `careers`. Reading returns the defaults until someone saves. Saving is an upsert that sets `updated_by`. (`careerSettings.service.ts`)
- [ ] Read includes SUPPORT_USER; write does not. (`careers.resolver.ts`)
- [ ] `assertCanApply` (`careers.apply.ts`):
  - The job must be OPEN, or the answer is "Applications for this role are closed."
  - A phone is required when `require_phone`.
  - A résumé is required when `require_resume`.
- [ ] `notifyHrOfApplication` sends an email when `notify_hr_on_application` is on (`careers.apply.ts`):
  - template `careers-new-application`
  - to the job's HR email, or else the settings' HR email
  - with a link to the console `/job-applications`.

### MCP

- **Duncit:** `website_career_settings`, `website_update_career_settings`, `website_public_career_settings`.
- **dashapp must expose:** `website_get_career_settings` and `website_update_career_settings` as extension tools. The generic writes refuse `career-settings`.

### dashapp today

`D/web/src/careers/CareerSettings.tsx` and the `GET/PUT careers/settings` routes (`D/server/src/routes.rs`). The form, defaults and the "defaults until saved" alert match Duncit. `can_apply` enforces phone, résumé and open status (`D/server/src/rules.rs`).

**Status: shallow.** Gaps:

- **`notifyHr` is stored but nothing acts on it. No HR email is ever sent.**
  - Needed: an `outbox` module in the website portal, and a reaction in the communications portal that sends it. That is the same pattern as `support.outbox` → `communications.messages`.
  - Needed: a "new application" email template with a link to Applications.
- No MCP tools.

---

## 6. Job applications (`job-applications`)

**Duncit route:** `/job-applications` (optional `?job=<id>`)

**Sources (4 files):** `W/pages/website/job-applications/JobApplicationsPage.tsx`, `ApplicationDetailsDialog.tsx`, `queries.ts`, `index.tsx`

**Server:** `S/content/jobApplication/jobApplication.model.ts`, `.validator.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`, and `S/content/careers/careers.apply.ts`

### List

- [ ] DuncitTable list on `jobApplicationsTable`. Default sort `created_at` descending. Search "Search role, name or email". (`JobApplicationsPage.tsx`)
- [ ] `?job=<id>` adds a filter on `role_content_id`. An info alert names the filter and has a "Show all" button that clears it. (`JobApplicationsPage.tsx`)
- [ ] Columns: Role, Name, Email, Status, Received (`created_at`), and a View action. (`JobApplicationsPage.tsx`)
  - Status is an enum chip: NEW info, SHORTLISTED warning, REJECTED error, HIRED success.
- [ ] Clicking a row opens the details dialog. (`JobApplicationsPage.tsx`)
- [ ] Server table config (`jobApplication.service.ts`):
  - search: role_title, name, email
  - filter: role_content_id, status, role_title, name, email, created_at.

### Details dialog (`ApplicationDetailsDialog.tsx`)

- [ ] The title is the role, with a status chip.
- [ ] Rows: Name; Email as a mailto link; Phone as a tel link; Resume as a link; Portfolio as a link; Note (the cover note, pre-wrapped).
- [ ] A status select changes the status at once (`updateJobApplicationStatus`), shows a notice, and closes the dialog.

### Server behaviour

- [ ] Model limits: role_title 160, name 120, email 254, phone 20, URLs 1000, cover note 4000. The status defaults to NEW. (`jobApplication.model.ts`)
- [ ] Public `submitJobApplication` (`jobApplication.service.ts`, `jobApplication.validator.ts`, `careers.apply.ts`):
  - Validation: name 2 to 120 characters; a valid email; phone `+?\d{6,15}`; résumé and portfolio as http(s).
  - Then `assertCanApply`.
  - The same email applying to the same role within 60 seconds is treated as a duplicate.
  - The record is created, and the HR email is sent without waiting.
  - The answer includes success messages.
- [ ] `updateJobApplicationStatus(id, status)`. Any status can be set; there is no transition guard. (`jobApplication.service.ts`)
- [ ] `deleteJobApplication(id)`. (`jobApplication.service.ts`)

### MCP

**Duncit tools:**

- `hr_job_applications`, `hr_job_applications_table`
- `hr_update_job_application_status`, `hr_delete_job_application`
- `hr_submit_job_application`

**dashapp must expose:**

- Generic tools on `applications`. These exist.
- `website_set_application_status(id, status, version, reason)` as a narrow write.
- The site's apply form stays a public route, not an MCP tool.

### dashapp today

- Web: `D/web/src/careers/Applications.tsx`, with a status filter, `?application=` dialog, résumé as an uploaded file or a link, and a status select with Save.
- Server: public `POST jobs/{slug}/apply` (`D/server/src/public.rs`).
- Events: `website.applications.created` creates an HR candidate (`hr/portal.json` reaction).

**Status: shallow.** Gaps:

- No `?job=<id>` filter or "Show all" alert. Nothing links to Applications from a job.
- No search, paging, sort, download or column chooser. The list is capped at the latest 200.
- No phone column and no tel link in the dialog. The phone shows as plain text.
- No delete of an application from the page.
- **No 60-second duplicate guard on apply.**
- **No HR notification email** (see `career-settings`).

---

## 7. Contact submissions (`contact-submissions`)

**Duncit route:** `/contact-submissions`

**Sources (4 files):** `W/pages/website/contact-submissions/ContactSubmissionsPage.tsx`, `ContactDetailsDialog.tsx`, `queries.ts`, `index.tsx`

**Server:** `S/crm/contact/contact.model.ts`, `contact.service.ts`, `contact.resolver.ts`, `contact.schema.ts`, and `S/platform/captcha/*` (`requireHuman`)

### List

- [ ] DuncitTable list. Default sort newest first. Search "Search name, email or subject". (`ContactSubmissionsPage.tsx`)
- [ ] Columns: Name, Email, Subject (`—` when empty), Status, Received, and a View action. (`ContactSubmissionsPage.tsx`)
  - Status is an enum chip: NEW primary, IN_PROGRESS warning, RESOLVED success, ARCHIVED default.

### Details dialog (`ContactDetailsDialog.tsx`)

- [ ] The title is the subject, or a "no subject" text.
- [ ] A line reads "From {name} ({email}) · {date time}".
- [ ] The message shows with `white-space: pre-wrap`.
- [ ] Attachments show with a count, as 96 px thumbnail links that open the file.
- [ ] A status select and a Save button.

### Server behaviour

- [ ] Public `submitContactForm` (`contact.service.ts`):
  - When the visitor is not signed in, it requires a captcha (`requireHuman`).
  - Limits: name 120, email 160, subject 200, message 5 to 5000 characters, at most 10 attachment URLs.
- [ ] It creates a Support ticket (`ticketFromContact`). This is best effort: the ticket id is stored on the submission, and a failure is logged at error level. (`contact.service.ts`)
- [ ] It sends the visitor the acknowledgement email `contact-received`, with branding. (`contact.service.ts`)
- [ ] `updateContactStatus(id, status)`. There is no delete. (`contact.service.ts`)
- [ ] Admin reads: `contactSubmissions(status, email)` and the table. (`contact.resolver.ts`)

### MCP

**Duncit tools:**

- `website_contact_submissions`, `website_contact_submissions_table`
- `website_update_contact_status`
- `website_submit_contact_form`

**dashapp must expose:** generic tools on `submissions` (these exist), plus `website_set_submission_status`.

### dashapp today

- Web: `D/web/src/audience/Submissions.tsx`, with form-type and status filters, a dialog with name, email, phone, company, page URL, message, attachments and status.
- Server: public `POST contact` (`D/server/src/public.rs`). dashapp adds form type and `spam`.
- Reactions:
  - `support/portal.json` creates a ticket for contact and other forms.
  - `crm/portal.json` updates a CRM contact for contact, demo and quote forms.

**Status: shallow.** Gaps:

- **No captcha** on the public contact form. Only the rate limit protects it.
- **No acknowledgement email** to the visitor (needs the outbox and Communications).
- **The public route takes no attachments.** The `attachments` field exists, but `ContactBody` has no files, and there is no public upload with type and size limits (at most 10).
- No message length rule of 5 to 5000 on the public route. Check `ContactBody` validation, which looks absent.
- **No link from a submission to the ticket created from it.** The Support reaction does not write a ticket id back.
- No search, paging, sort or download. The list is capped at 200.
- Attachments are shown as links. Check that image thumbnails show.

---

## 8. Newsletter subscribers (`newsletter`)

**Duncit route:** `/newsletter`

**Sources (3 files):** `W/pages/website/newsletter/NewsletterPage.tsx`, `queries.ts`, `index.tsx`

**Server:** `S/crm/newsletter/newsletter.model.ts`, `newsletter.service.ts`, `newsletter.resolver.ts`, `newsletter.schema.ts`

### Screen

- [ ] Two KPI cards, both computed from the full list (`NewsletterPage.tsx`):
  - Total subscribers
  - Active (no `unsubscribed_at`)
- [ ] DuncitTable list. Search "Search email or source". No row actions. (`NewsletterPage.tsx`)
- [ ] Columns (`NewsletterPage.tsx`):

| Column | Shown as |
| --- | --- |
| Email | text |
| Source | enum: WEBSITE_FOOTER, WEBSITE_PAGE, MWEB, ADMIN, OTHER |
| Status | Active or Unsubscribed, derived; sorts by `unsubscribed_at` |
| Subscribed | date |
| Unsubscribed | date, hidden by default |

### Server behaviour

- [ ] `subscribeNewsletter` (`newsletter.service.ts`):
  - It requires a captcha.
  - Email is unique.
  - Subscribing again clears `unsubscribed_at`.
  - A new subscriber gets the welcome email `newsletter-welcome`.
- [ ] `unsubscribeNewsletter(email)` is public. (`newsletter.service.ts`)

### MCP

**Duncit tools:**

- `website_newsletter_subscribers`, `website_newsletter_subscribers_table`
- `website_subscribe_newsletter`, `website_unsubscribe_newsletter`

**dashapp must expose:** generic tools on `subscribers` (these exist), plus `website_unsubscribe(email, reason)`, which sets the status and the time together.

### dashapp today

- Web: `D/web/src/audience/Newsletter.tsx`, with:
  - search on email or name
  - Stats: Subscribers, Subscribed, Unsubscribed (counted over the latest 200 only)
  - a manual Unsubscribe button.
- Server: public `POST newsletter` and `POST newsletter/unsubscribe` (`D/server/src/public.rs`), with resubscribe handled.
- Events: `website.subscribers.created` creates a marketing contact.

**Status: shallow.** Gaps:

- **No captcha** on subscribe.
- **No welcome email.**
- The Subscribed and Unsubscribed stats are counted over the first 200 rows, not on the server. Use KPIs.
- No source filter, no status filter, no paging or sort, no download, and no hidden Unsubscribed-at column.
- There is no "add subscriber by hand" form, although the source `admin` exists.

---

## 9. Site navigation links (`navigation`)

**Duncit route:** `/navigation`

**Sources (5 files):** `W/pages/website/navigation/NavigationPage.tsx`, `NavigationTable.tsx`, `NavItemDialog.tsx`, `queries.ts`, `index.tsx`

**Server:** `S/content/websiteNav/websiteNav.model.ts`, `.validator.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`

### List

- [ ] Page header "Website Navigation", with a note that changes go live on the next site deploy. (`NavigationPage.tsx`)
- [ ] One tab per site. The table is keyed by site. (`NavigationPage.tsx`)
- [ ] DuncitTable list. Default sort area ascending. Search on label, group or URL. (`NavigationTable.tsx`)
- [ ] Columns: Area (enum), Group, Label, URL, Order, Status (Active or Hidden), Created (hidden), and Actions (edit, delete). (`NavigationTable.tsx`)
- [ ] Delete asks a confirm: "'{label}' will disappear from {site} on the next deploy." (`NavigationPage.tsx`)

### Add and edit dialog (`NavItemDialog.tsx`, "Add/Edit navigation link")

| Field | Rules and default |
| --- | --- |
| site | select; default is the current tab |
| area | HEADER or FOOTER; default FOOTER |
| group_label | 60 max; helper "e.g. About, Community, Support" |
| label | required, 80 max |
| url | required; `/path`, http(s), mailto or tel |
| sort_order | whole number, 0 or more |
| is_active | switch |

- [ ] Each field above is one item to build or check.

### Server behaviour

- [ ] The public list returns active items, sorted by area, group, sort order and label. (`websiteNav.service.ts`)
- [ ] Admin roles: SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, WEBSITE_MANAGER. (`websiteNav.resolver.ts`)
- [ ] The default navigation is seeded. (`websiteNav.service.ts`)
- [ ] The table config filters on site, area, group, label, URL, order, active and created. (`websiteNav.service.ts`)

### MCP

**Duncit tools:**

- `website_public_website_nav`, `website_website_nav`, `website_website_nav_table`
- `website_create_website_nav_item`, `website_update_website_nav_item`, `website_delete_website_nav_item`

**dashapp must expose:** generic tools on `nav-items` (these exist), plus `website_reorder_navigation(site, area, ids)`, which wraps `POST navigation/reorder`.

### dashapp today

- Web: `D/web/src/sites/Navigation.tsx`, with:
  - a site select and Header/Footer tabs
  - up and down reorder buttons
  - a "new tab" option, which Duncit does not have
  - Hidden and New tab chips
  - an add/edit dialog.
- Server: `POST navigation/reorder` and public `GET sites/{key}/navigation`.
- Pages render live, so there is no "next deploy" step.

**Status: shallow.** Gaps:

- **Remove deletes at once, with no confirm.** Add a confirm naming the label and the site.
- No search and no Created column.
- No default navigation is seeded for a new site.
- The "every site" view mixes sites with no site column. Check this.

---

## 10. Reel slider and reel settings (`reels`)

**Duncit routes:** `/reels`, `/reels/settings`

**Sources (14 files):**

- `W/pages/website/reels/`:
  - `ReelsPage.tsx`, `ReelsManager.tsx`, `ReelsTable.tsx`, `queries.ts`, `index.tsx`
  - `reel-form/reel.form.tsx`, `reel-form/reel.types.tsx`, `reel-form/ReelVideoField.tsx`, `reel-form/index.tsx`
- `W/pages/website/reel-settings/`:
  - `ReelSettingsPage.tsx`, `index.tsx`
  - `reel-settings-form/reel-settings.form.tsx`, `reel-settings-form/reel-settings.types.tsx`, `reel-settings-form/index.tsx`
- `PK/media-picker/*` (`useImagekitDirectUpload`)

**Server:** `S/content/websiteReel/websiteReel.model.ts`, `.validator.ts`, `.service.ts`, `.settings.ts`, `.resolver.ts`, `.schema.ts`, `websiteReelSettings.model.ts`

### Screens

- [ ] `ReelsPage` has one tab per site, then `ReelsManager` for that site. (`ReelsPage.tsx`)
- [ ] DuncitTable list of reels (`ReelsTable.tsx`):

| Column | Shown as |
| --- | --- |
| Video | muted preview, 36 by 56 px |
| Title | or "untitled" |
| Description | text |
| Size | `formatBytes` |
| Order | number |
| Status | Visible or Hidden chip |
| Created | hidden by default |
| Actions | edit, delete |

- [ ] The Add button is disabled until the reel settings have loaded, because the upload limit comes from them. (`ReelsManager.tsx`)
- [ ] Reel dialog (`reel.form.tsx`, `ReelVideoField.tsx`):

| Field | Rules |
| --- | --- |
| video | must be `video/*`; checked in the browser against `max_reel_mb`; uploaded directly to storage (folder `/website/reels`) with a byte progress bar; 9:16 preview after upload |
| title | 80 max |
| description | 240 max |
| sort_order | whole number, 0 or more |
| is_active | switch |

- [ ] Server BAD_USER_INPUT messages are shown as the server wrote them. (`reel.form.tsx`)
- [ ] Settings form (`reel-settings.form.tsx`), also embedded in the reels page:

| Field | Rules and default |
| --- | --- |
| max_reel_mb | 1 to 100; default 20 |
| max_reels | 1 to 10; default 10 |

### Server behaviour

- [ ] A reel stores: site, title, description, video URL, size in bytes, sort order and active. There is an index on (site, is_active, sort_order). (`websiteReel.model.ts`)
- [ ] The video URL must be https and at most 1000 characters. A missing video gives "Upload a reel first". (`websiteReel.validator.ts`)
- [ ] `assertRoomFor` allows at most `max_reels` active reels per site. Otherwise: "This website already shows N reels…". (`websiteReel.service.ts`)
- [ ] The public list returns active reels in order, capped at `max_reels`. (`websiteReel.service.ts`)
- [ ] Settings are a singleton. Saved values are clamped to their bounds. (`websiteReel.settings.ts`)

### MCP

**Duncit tools:**

- `website_public_website_reels`, `website_website_reels_table`
- `website_create_website_reel`, `website_update_website_reel`, `website_delete_website_reel`
- `website_website_reel_settings`, `website_update_website_reel_settings`

**dashapp must expose:**

- Generic tools on a new `reels` module.
- `website_get_reel_settings` and `website_update_reel_settings`.
- A public route `GET sites/{key}/reels`.

### dashapp today

Nothing.

**Status: missing.** Gaps:

- A `reels` module: `site` ref, title, description, a `video` file field or URL, size, sortOrder, active.
- A `reel-settings` singleton.
- A custom section with site tabs and the upload with progress and size limit.
- The server limit on active reels per site.
- A public reels route.
- A block that renders reels on site pages (coordinate with the CMS part).
- A video preview cell.

---

## 11. Home-page promo section (`promo-section`)

This is the generic form of Duncit's "Earn" section.

**Duncit route:** `/earn`

**Sources (11 files):**

- `W/pages/website/earn/EarnPage.tsx`, `queries.ts`, `index.tsx`
- `earn-form/`: `earn.form.tsx`, `earn.types.tsx`, `EarnCopyFields.tsx`, `EarnLayoutFields.tsx`, `EarnImagesField.tsx`, `EarnImageGrid.tsx`, `EarnImageUrlInput.tsx`, `index.tsx`
- `PK/media-picker/*`

**Server:** `S/content/websiteEarn/websiteEarn.model.ts`, `.validator.ts`, `.service.ts`, `.resolver.ts`, `.schema.ts`

### Screen

- [ ] One promo section per site, chosen by site tabs. (`EarnPage.tsx`)
- [ ] Layout fields (`EarnLayoutFields.tsx`):

| Field | Values and default |
| --- | --- |
| enabled | default on |
| position | AFTER_REELS, AFTER_DOWNLOAD, BEFORE_FOOTER |
| variant | WALL or SPLIT |
| accent | PRIMARY, SECONDARY, TERTIARY |

- [ ] Copy fields (`EarnCopyFields.tsx`). A blank field uses the localized default copy.

| Field | Max length |
| --- | --- |
| eyebrow | 40 |
| heading | 60 |
| heading_muted | 60 |
| text | 240 |
| cta_label | 40 |
| cta_url | https |

- [ ] Images (`EarnImagesField.tsx`, `EarnImageGrid.tsx`, `EarnImageUrlInput.tsx`):
  - At most 13 https images.
  - Upload several at once, or paste a URL. A duplicate URL is refused.
  - The grid has move left, move right and remove.
- [ ] Floating button (`earn.form.tsx`): `floating_enabled` switch, and `floating_label` of at most 40 characters.

### Server behaviour

- [ ] Saving is an upsert per site. (`websiteEarn.service.ts`)
- [ ] The admin list returns every site, with defaults for sites never saved. (`websiteEarn.service.ts`)
- [ ] There is a public read per site. (`websiteEarn.service.ts`)
- [ ] Validation: the limits above, https URLs, and at most 13 images. (`websiteEarn.validator.ts`)

### MCP

- **Duncit:** `website_website_earn_sections`, `website_save_website_earn_section`, `website_public_website_earn_section`.
- **dashapp must expose:** `website_list_promo_sections`, `website_save_promo_section(site, values)`, and a public route `GET sites/{key}/promo`.

### dashapp today

Nothing.

**Status: missing.** Gaps:

- A `promo-sections` module, unique per `site`, with the fields above and a multiple image `file` field or a URL list.
- A custom editor with an ordered image grid.
- A public route.
- A site-render block that uses `position` (coordinate with the CMS part).

---

## 12. Product pages (`product-pages`)

This is the generic form of Duncit's "Apps".

**Duncit routes:** `/apps`, `/apps/:appId` (tab `details`)

**Sources (14 files):**

- `W/pages/website/apps/AppsPage.tsx`, `AppDetailPage.tsx`, `useAppPageColumns.tsx`, `queries.ts`, `index.tsx`
- `details/AppDetailsTab.tsx`, `details/PromoCaptionsStatus.tsx`
- `details/app-page-form/`: `app-page.form.tsx`, `app-page.types.tsx`, `HighlightsField.tsx`, `ScreenshotsField.tsx`, `PromoVideoField.tsx`, `index.tsx`, `app-page.form.cy.tsx`
- `PK/forms/src/schemas/app-page.ts` (`makeAppPageSchema`), `PK/media-picker/*` (`MediaPickerDialog`, orientation portrait)

**Server:** `S/content/appPage/appPage.model.ts`, `.validator.ts`, `.service.ts`, `.access.ts`, `.resolver.ts`, `.schema.ts`. The list of app ids, `appPage.apps.ts`, is excluded.

### List screen (`AppsPage.tsx`, `useAppPageColumns.tsx`)

- [ ] A table drawn in the browser.
- [ ] Columns: App (name and tagline), Page (Published or Not published chip), Updated, and an Edit action.

### Detail screen (`AppDetailPage.tsx`)

- [ ] Tabs `details`, `videos` and `captions`, kept in the URL. A Back button.
- [ ] Details form (`app-page.form.tsx`, `PK/forms/src/schemas/app-page.ts`):

| Field | Rules | Source |
| --- | --- | --- |
| tagline | 120 max | `app-page.form.tsx` |
| about | 4000 max | `app-page.form.tsx` |
| highlights | at most 6, each 1 to 120 characters; add and remove rows | `HighlightsField.tsx` |
| screenshots | at most 8 https images; portrait picker; folder `/website/apps/screenshots`; reorder and remove | `ScreenshotsField.tsx` |
| promo_video_url | https; upload from the device only; the length is read from the video and must be at most 900 s | `PromoVideoField.tsx` |
| promo_thumbnail_url | https | `PromoVideoField.tsx` |
| promo_language | `en` or `hi` | `PromoVideoField.tsx` |
| is_published | switch | `app-page.form.tsx` |

- [ ] `PromoCaptionsStatus` shows a caption status chip per language for the promo video, with a link to the captions tab. (`PromoCaptionsStatus.tsx`)

### Server behaviour

- [ ] `saveAppPage` is an upsert per product id. (`appPage.service.ts`)
- [ ] A new or changed promo video triggers `requestVideoCaptions` (see `video-captions`). (`appPage.service.ts`)
- [ ] The public reads `publicAppPage(app_id)` and `publicAppVideos(app_id)` return published data only. (`appPage.service.ts`)
- [ ] Access rules for reading and writing. (`appPage.access.ts`)
- [ ] Validation matches the form. (`appPage.validator.ts`)

### MCP

- **Duncit:** `website_app_pages`, `website_save_app_page`, `website_public_app_page`, `website_public_app_videos`.
- **dashapp must expose:** generic tools on a `product-pages` module, plus a public route `GET product-pages/{slug}`.

### dashapp today

Nothing.

**Status: missing.** Gaps:

- A `product-pages` module. The products are defined by the organization, not by Duncit's app registry. Fields:
  - name, slug, tagline, about
  - highlights: a repeatable list
  - screenshots: multiple image files
  - promoVideo: a video file, with the length checked
  - promoThumbnail, promoLanguage, published
- A detail page with tabs.
- A repeatable list input.
- A video upload that reads the video's length.
- A public route.

---

## 13. Product learning videos (`product-videos`)

**Duncit route:** `/apps/:appId?tab=videos`

**Sources (4 files):**

- `W/pages/website/apps/videos/LearningVideosTab.tsx`, `AppVideoDialog.tsx`, `useAppVideoColumns.tsx`, `useAppVideoActions.ts`
- `PK/tutorial-form/src/*` (`TutorialForm`, `useTutorialAppOptions`)
- `PK/utils` (`formatTutorialDuration`, `videoSourceUrl`)

**Server:** `S/support/tutorial/tutorial.model.ts`, `tutorial.service.ts`, `tutorial.validator.ts`, `tutorial.rules.ts`, `tutorial.resolver.ts`

### Screen

- [ ] DuncitTable list on `tutorialsTable`, filtered by `apps eq <appId>`. (`LearningVideosTab.tsx`)
- [ ] Columns (`useAppVideoColumns.tsx`): title cell (thumbnail and title), status enum, language, duration (`formatTutorialDuration`), views, order, and actions.
- [ ] Row actions (`useAppVideoActions.ts`): edit, delete with confirm, captions (opens the captions tab with the video chosen), and publish or unpublish (`setTutorialStatus`).
- [ ] Video dialog `TutorialForm` (`AppVideoDialog.tsx`, `PK/tutorial-form/src`):

| Field | Rules |
| --- | --- |
| title | required, 120 max |
| description | 1000 max |
| topic | select from `tutorialTopics` |
| language | select |
| status | DRAFT or PUBLISHED |
| video | upload |
| thumbnail | image |
| sort_order | 0 to 9999 |
| apps | multi-select of products, preset to this one |

### Server behaviour

- [ ] Tutorials belong to Support. This tab is a filtered view of them by product. (`S/support/tutorial/*`)

### MCP

- **Duncit:** `support_tutorials_table`, `support_tutorial_topics`, `support_create_tutorial`, `support_update_tutorial`, `support_set_tutorial_status`, `support_delete_tutorial`.
- **dashapp:** the Support portal's tutorial tools. This tab only needs a product filter.

### dashapp today

Nothing in Website. This depends on Support having tutorials or learning videos with a `products` field.

**Status: missing.** Gaps:

- A product filter on Support tutorials.
- An embedded list and dialog on the product page. Within the micro-frontend rule, this can be:
  - a link into the Support portal filtered by product, or
  - a read of Support's public API.
- The video upload and duration display.

---

## 14. Video captions (`video-captions`)

**Duncit route:** `/apps/:appId?tab=captions`

**Sources (13 files):**

- `W/pages/website/apps/captions/`:
  - `CaptionsTab.tsx`, `CaptionVideoPanel.tsx`, `CaptionTrackEditor.tsx`, `CaptionStatusChip.tsx`, `CaptionPreview.tsx`
  - `useCaptionTracks.ts`, `useCaptionVideos.ts`
  - `caption-cues-form/`: `caption-cues.form.tsx`, `caption-cues.types.tsx`, `CueRow.tsx`, `VttButtons.tsx`, `index.tsx`, `caption-cues.form.cy.tsx`
- `PK/forms/src/schemas/video-captions.ts` (`makeCaptionCuesSchema`)
- `PK/utils/src/video-player.ts` (`parseVtt`, `cuesToVtt`, `activeCue`, `CAPTION_*`)

**Server:** `S/content/videoCaption/`:

- `videoCaption.model.ts`, `.store.ts`, `.service.ts`
- `.speech.ts`, `.translate.ts`
- `.validator.ts`, `.access.ts`, `.owner.ts`
- `.resolver.ts`, `.schema.ts`

### Screen

- [ ] A video select lists the promo video first, then the learning videos. (`CaptionsTab.tsx`, `useCaptionVideos.ts`)
- [ ] Language tabs `en` and `hi`, and a Regenerate button with a confirm. (`CaptionVideoPanel.tsx`)
- [ ] Track header (`CaptionTrackEditor.tsx`, `CaptionStatusChip.tsx`):
  - a status chip: PENDING, READY, FAILED or NONE
  - a source chip: AUTO or EDITED
  - the failure reason when FAILED.
- [ ] Cue editor (`caption-cues.form.tsx`, `CueRow.tsx`, `PK/forms/src/schemas/video-captions.ts`):
  - A field array of start_ms, end_ms and text (at most 200 characters).
  - At most 2000 cues.
  - Cues must be in order and must not overlap.
  - "Add cue" adds a new 2-second cue after the last one.
  - Each row has a remove button.
- [ ] Import a `.vtt` or `.srt` file, and export a `.vtt` file. (`VttButtons.tsx`, `parseVtt`, `cuesToVtt`)
- [ ] Live preview: the video plays with the active cue drawn over it (`activeCue`). (`CaptionPreview.tsx`)
- [ ] Saving marks the track EDITED. (`caption-cues.form.tsx`)

### Server behaviour

- [ ] Only a video at a trusted media URL is captioned. (`videoCaption.service.ts`, `videoCaption.owner.ts`)
- [ ] `requestVideoCaptions` queues a job. Speech-to-text transcribes the spoken language. (`videoCaption.speech.ts`)
- [ ] The other language is translated by AI in batches of 100 lines, using prompt `video_captions.translate`. (`videoCaption.translate.ts`)
- [ ] An EDITED track is kept when the video is re-captioned, unless Regenerate is used. (`videoCaption.service.ts`)
- [ ] The track status moves PENDING → READY or FAILED, and the failure reason is stored. (`videoCaption.model.ts`, `videoCaption.store.ts`)
- [ ] Access and ownership checks. (`videoCaption.access.ts`, `videoCaption.owner.ts`)

### MCP

- **Duncit:** `website_video_captions`, `website_save_video_captions`, `website_regenerate_video_captions`.
- **dashapp must expose:**
  - `website_get_captions(video)`
  - `website_save_captions(video, language, cues, reason)`
  - `website_regenerate_captions(video, language, reason)`

### dashapp today

Nothing.

**Status: missing.** Gaps:

- A `caption-tracks` module keyed by (video, language), with status, source, cues and error.
- A job runner that calls a speech-to-text provider and the AI portal to translate.
- A cue editor with import and export of VTT and SRT, a no-overlap check and a video preview.
- Public caption files (`.vtt`) for the site's video player.

---

## Excluded

**Routes covered by the website CMS checklist.** These are not Duncit-only:

| Route | Reason |
| --- | --- |
| `/sites` | the website CMS part (`W/pages/cms/**`) |
| `/sites/:siteId` | the website CMS part |
| `/sites/:siteId/:target/:docId/design` | the website CMS part (designer) |
| `/sites/:siteId/:collectionSlug/:entryId` | the website CMS part (collection entries) |

**Duncit-only parts dropped from routes that are kept:**

| Part | Route | Reason |
| --- | --- | --- |
| Solution audiences VENUE, HOST, CLUB_ADMIN, CREATOR, COMMUNITY (`W/pages/website/content/website-content/SolutionFields.tsx`, `PK/utils/src/solutions.ts`) | `/solutions` | Duncit roles. dashapp uses businesses, teams, partners, creators and communities |
| "Venue Kit" solution seed (`S/content/websiteContent/websiteContent.service.ts` `seedDefaults`) | `/solutions` | venue domain |
| App ids from Duncit's app registry: the member app plus `STUDIO_APP_LIST` (`S/content/appPage/appPage.apps.ts`, `@modules/platform/appBuild/appRegistry`) | `/apps` and `/apps/:appId` | Duncit's own mobile app builds. The page becomes org-defined product pages |
| Site `EARNWITH` and the "Earn with Duncit" naming and copy (`W/pages/website/earn/*`, `W/config/app-config.ts`) | `/earn` | Duncit's earning programme. The section becomes a generic promo section per site |
| Fixed site enum MAIN, PARTNERS, ADS, EARNWITH, meaning duncit.com and its sub-sites (`S/content/websiteNav/websiteNav.model.ts`, `S/content/websiteReel/websiteReel.model.ts`) | `/navigation` and `/reels` | Duncit's own domains. dashapp uses the organization's site records |

**Other exclusions:**

| Item | Reason |
| --- | --- |
| Caption languages fixed to `en` and `hi` (`S/content/videoCaption/*`) | Duncit's market. dashapp should take languages from settings |
| `recordJobPostView` as an MCP tool | denylisted in Duncit, because only the site counts views. dashapp keeps it as a public route only |

---

## Shared building blocks missing from dashapp `engine/` or `ui/`

Checked against `UI/index.ts`. The UI already has:

- `RecordTable`, `ModuleToolbar`, `RecordDialog`, `FieldInput`
- `FileInput` (upload with progress and accept lists), `RefPicker`
- `FormDialog`, `Wizard`, `KeyValues`, `Stat`, `StatusChip`
- `SpecChart`, `KpiTiles`, `TrendChart`, `MonthCalendar`, `TreeEditor`, `FlowEditor`, `LogView`

Checked against `EN/http.rs`, `EN/mcp.rs` and `EN/extension.rs`. The engine already has:

- list with `q`, sort, paging and `f.<field>` equality filters
- board view
- versioned CRUD, soft delete and restore
- GridFS files
- summary
- generic MCP tools
- `Extension::mcp_tools`
- org-wide activity

### UI

| Block | Why |
| --- | --- |
| DataTable | Every Duncit list needs: server paging, per-column typed filter popovers with chips, column chooser with hidden-by-default columns saved per user, CSV/JSON export of the page or all rows, row selection with bulk delete, an actions column and a "GET API" hint. The Website custom pages use a bare `Table` capped at 200 rows |
| Record change-log drawer | Duncit lists open each record's field-level history: old value, new value, actor, IP, user agent and time. dashapp has org-wide activity only |
| Customisable dashboard | Drag and resize grid, Customise/Save/Reset/Cancel, Arrange, per-user saved layout, PNG download, and KPI tiles that link to their section |
| DateTimeField | A date and time picker with min, returning ISO. Job `applyBy` and content `publishDate` need a time, not only a date |
| Image field for URL values | Upload or pick from a library, with a preview, for `url` fields holding images such as `imageUrl`. Ordered multi-image grid for screenshots and promo images |
| Video upload field | Accept `video/*`, check size against a setting, show byte progress, read the length, and preview at 9:16. Used by reels and product promo videos |
| Repeatable list input | Add, remove and reorder rows with a per-row limit. Used for highlights and caption cues |
| Confirm dialog and toasts | A shared destructive confirm ("Delete '{name}'?") and success snackbars. Navigation removes with no confirm today |
| Detail page with URL tabs | `useTabParam`-style tabs for record detail pages, such as product pages and the careers tabs |
| VTT and SRT cue tools with a video caption preview | `parseVtt`, `cuesToVtt` and `activeCue`, the cue editor, and a video player with a caption overlay |

### Engine

| Block | Why |
| --- | --- |
| Typed list filters | Contains for text; before, after and between for dates; ranges for numbers; and server-side export. `f.<field>` is equality only today |
| Per-user preferences store | Saved table column choices and dashboard layouts, keyed by user and view id |
| Per-record change history | The field-level diff with actor, IP and user agent that the change-log drawer reads |
| Captcha for public routes | Duncit requires a captcha on contact and newsletter forms. dashapp public routes have only rate limits |
| Outbox to Communications | Website needs to send three emails: the HR new-application email, the contact acknowledgement and the newsletter welcome. Pattern: a website `outbox` module plus a reaction in `communications/portal.json`, as `support.outbox` does |
| Public upload route | For contact-form attachments with type, size and count limits (at most 10) |
| Scheduled and queued jobs for extensions | Caption generation (speech-to-text, then translation) and scheduled publishing of posts with status `scheduled` |
| AI and speech provider bridge | Speech-to-text and batched translation through the AI portal for captions |
| Website extension MCP tools | Website does not implement `mcp_tools`. Jobs and career settings (`writes: extension`), application and submission status, unsubscribe, navigation reorder, reel settings, promo sections and captions need tools |
| Per-portal roles | A manager role that can write and a viewer role that is read-only, per portal. Today access is org owner/admin vs member only |
