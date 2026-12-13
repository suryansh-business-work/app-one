# Website portal: CMS parity checklist (Duncit `src/pages/cms`)

This is the full list of what Duncit's website CMS does and what the dashapp Website portal must do to match it.
Backend in Rust (portal-engine extension), UI in React + MUI. Duncit is read only: copy behaviour, never code or brand.

## Where things are

| Short form | Full path |
| --- | --- |
| `cms/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/portals/website-app/src/pages/cms/` (113 files, 6629 lines) |
| `app/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/portals/website-app/src/` (routes in `app/App.tsx`, nav in `app/config/app-config.ts`) |
| `srv/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/modules/content/cms/` (3822 lines) |
| `pkg/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/packages/` (`brand/src/cms-design.ts`, `brand/src/cms-block.ts`, `rich-text/`) |
| `mcp/` | `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all/server/src/microservices/mcp/` |
| `dash/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/portals/website/` |
| `ui/`, `engine/` | `C:/Users/Suryansh Srivastava/Desktop/dashapp.cloud/core/platform/ui/src/`, `.../core/platform/engine/src/` |

Duncit routes (all under nav item "Websites", role `WEBSITE_MANAGER`, `app/config/app-config.ts`):

| Route | Screen |
| --- | --- |
| `/sites` | `cms/sites/SitesPage.tsx` |
| `/sites/:siteId` (`?tab=pages\|fragments\|<collection slug>\|design\|code\|settings`) | `cms/workspace/SiteWorkspacePage.tsx` |
| `/sites/:siteId/:target/:docId/design` (`target` = `pages` or `fragments`) | `cms/editor/CmsEditorRoute.tsx` |
| `/sites/:siteId/:collectionSlug/:entryId` (`entryId` = `new` to create) | `cms/entries/EntryEditorPage.tsx` |

Permissions (Duncit `srv/cms.resolver.ts`): every CMS read and write needs `SUPER_ADMIN` or `WEBSITE_MANAGER`; DNS needs
`SUPER_ADMIN` or `TECH_MANAGER`; `cmsRender`, `cmsSitemap`, `cmsErrorPage` are public and `cmsRenderPreview` takes the
signed token as its permission. Every CMS mutation bumps the CMS cache epoch (`bumpCmsEpoch`, `config/redisResponseCache.ts`).

dashapp today, in short: `dash/portal.json` has modules `sites`, `pages`, `fragments` (shown as "components"), `entries`
(all `writes: "api"`); `dash/server/src/routes.rs` adds drafts, publish, unpublish, version restore, page duplicate,
site design, site code and design/code revisions; `dash/server/src/public.rs` serves one published page by site key;
`dash/web/src/sites/Sites.tsx`, `Designer.tsx`, `blocks.ts`, `SiteDesign.tsx`, `ErrorPages.tsx` are the screens. The
designer is a block list, not a canvas. The website portal has no MCP tools of its own; only the engine's generic
record tools exist (`engine/mcp.rs`).

Legend: `- [ ]` = to build or verify in dashapp. "Status" per group is missing, shallow or equivalent. "Components" counts
the Duncit files of the group (screens, forms, hooks, its `lib/` helpers and its `queries/` file). The groups cover 110 of
the 113 files in `cms/` plus `app/components/DateTimeField.tsx`; the other three are `cms/index.ts` (exports) and the two
excluded reels files.

---

## 1. Sites list and site settings (`sites-list-settings`)

Status: **shallow**. Components: 13.
Duncit: `cms/sites/SitesPage.tsx`, `cms/sites/SiteCard.tsx`, `cms/sites/site-form/{index,site.form,site.types,SiteIdentityFields,SiteSeoFields,SiteCollectionFields}.tsx`,
`cms/settings-tab/SettingsTab.tsx`, `cms/components/SeoSharingFields.tsx`, `cms/lib/seoSharing.ts`, `cms/lib/rules.ts`, `cms/queries/sites.ts`.
Server: `srv/cmsSite.service.ts`, `srv/cmsSite.model.ts`, `srv/cms.validator.ts`, `srv/cms.constants.ts`, `srv/cms.mappers.ts`, `srv/cms.schema.ts`.

### List screen (`/sites`)
- [ ] Card grid of every site, sorted by name (server `CmsSiteModel.find().sort({ name: 1 })`); no search, filter or paging in Duncit.
- [ ] Card (`SiteCard.tsx`): name; chip Active (green) or Inactive; domains joined by ", " or "No domain yet"; page count (kind PAGE only, `pageCounts()`); whole card opens `/sites/:id`.
- [ ] Loading: three skeleton cards. Error: problem message. Empty: "no sites" text plus the New site button.
- [ ] "New site" button opens the site dialog in create mode; on success: toast and navigate to the new site's workspace.

### Site form (`site.types.tsx`, create and edit)
- [ ] `key`: text, required, slug `^[a-z0-9]+(?:-[a-z0-9]+)*$`, hint text, unique (server CONFLICT).
- [ ] `name`: text, required, 1-120.
- [ ] `domains`: comma-separated text; each a hostname; trimmed, lowercased, deduped; at most 20; a domain may belong to one site only.
- [ ] `is_active`: switch, default on (off = the renderer does not serve the site).
- [ ] `favicon_url`: https URL, or a site path starting `/` (not `//`), or blank.
- [ ] SEO: `seo_title` <=160; `seo_description` <=320 multiline; `seo_image` single image upload (folder `/website/cms`), https or blank.
- [ ] Sharing (`SeoSharingFields.tsx`, `lib/seoSharing.ts`): `og_title` <=160; `og_description` <=320; `twitter_card` select: blank (auto), `summary`, `summary_large_image`; `keywords` <=300; `json_ld` multiline, must parse as JSON, <=20000; `meta_tags` rows `{ name, content }`, name `^[A-Za-z][\w:.-]{0,79}$`, content <=500, at most 20, add and remove row.
- [ ] `header_fragment_id` select (this site's fragments of kind HEADER, plus "None"); `footer_fragment_id` select (kind FOOTER); shown only when editing an existing site that has fragments.
- [ ] Collections (`SiteCollectionFields.tsx`): one row each for BLOG, CAREER, NEWSLETTER, CASE_STUDY, NEWSROOM: a switch and a path field disabled while the switch is off. Default paths `/blog`, `/careers`, `/newsletter`, `/case-studies`, `/newsroom`. Path must be a site path, not `/`, and distinct across collections.
- [ ] Dropped: `legacy_site` select (see Excluded).

### Settings tab (`/sites/:siteId?tab=settings`, `SettingsTab.tsx`)
- [ ] Site form in edit mode with header and footer options; Save shows a toast and refreshes the workspace header.
- [ ] DNS panel (group 2).
- [ ] "Delete site" button, destructive confirm; on success navigate to `/sites`; a refusal shows the server message.

### Server rules (`srv/cmsSite.service.ts`, `srv/cms.validator.ts`)
- [ ] Unique `key`; partial unique index on `domains`; clash answers CONFLICT "<domain> already belongs to the site <name>"; the same domain twice in one list is refused.
- [ ] Header and footer must be this site's fragment of the right kind; they cannot be chosen before the site exists.
- [ ] Collection paths distinct and not `/`.
- [ ] Delete refused while the site still has pages, fragments or entries ("Delete this site's N page(s) ... first").
- [ ] `page_count` counts kind PAGE only.
- [ ] Every create and update writes a SETTINGS revision (group 3).

### MCP
- Duncit: `website_cms_sites`, `website_cms_site`, `website_create_cms_site`, `website_update_cms_site`, `website_delete_cms_site` (delete is DESTRUCTIVE, needs `mcp_confirm`; writes need `mcp_reason`).
- [ ] dashapp: generic `list_records`, `get_record`, `create_record`, `update_record`, `delete_record` on module `sites` exist; the domain rule, header/footer kind rule, collection path rule and the delete guard must run on that path too, and each MCP write must record a SETTINGS revision.

### dashapp today
`dash/web/src/sites/Sites.tsx` (site cards with Open and Settings; `SiteDialog` with name, key, domains, active, collection checkboxes and paths, favicon, seoTitle, seoDescription); `dash/portal.json` module `sites` (also has ogImageUrl, ogTitle, ogDescription, twitterCard, keywords, jsonLd, headerFragment, footerFragment).

Gaps:
- [ ] No Settings tab inside the workspace; settings live in a dialog opened from the card.
- [ ] Dialog lacks: SEO image upload, ogTitle, ogDescription, twitterCard, keywords, jsonLd, meta tags, header and footer pickers.
- [ ] `portal.json` `sites` has no `metaTags`; `twitterCard` has no blank "auto" option.
- [ ] No rule that a domain belongs to one site only; check domains are validated as hostnames and lowercased.
- [ ] No delete guard (generic soft delete removes a site that still has pages, components and entries).
- [ ] Card: check it shows the Active/Inactive chip, "No domain yet", and a page count of kind `page` only.
- [ ] No SETTINGS revisions (only design and code are snapshotted).

---

## 2. Site DNS (`site-dns`)

Status: **missing**. Components: 7.
Duncit: `cms/settings-tab/DnsPanel.tsx`, `cms/settings-tab/DnsHost.tsx`, `cms/settings-tab/ARecordDialog.tsx`, `cms/settings-tab/a-record-form/{index,a-record.form,a-record.types}.tsx`, `cms/queries/dns.ts`.
Server: `srv/cmsSiteDns.service.ts` (uses the Tech > Domains GoDaddy `dnsService`).

- [ ] Panel title with the DNS zone; one block per site domain: host name chip, "outside this zone" text when the host is not in the zone.
- [ ] Records per host: type chip, data, TTL. Types read: A, AAAA, CNAME.
- [ ] A record row: "Repoint" button. Host without an A record: "Add A record" button.
- [ ] States: no DNS permission (info alert, panel hidden), DNS provider not configured (info), load failed (error with Retry).
- [ ] A record dialog: `ipv4` text, required, IPv4 format; warning alert that the site moves to the new address; title and text differ for repoint vs add; submit sets the record and refetches.
- [ ] Server: roles `SUPER_ADMIN`, `TECH_MANAGER`; record name is `@` or a subdomain within the zone; TTL default 600; the host must be one of the site's domains and inside the zone.
- [ ] External provider: GoDaddy DNS API through the Tech > Domains settings.
- MCP Duncit: `website_cms_site_dns`, `website_set_cms_site_arecord`.
- [ ] dashapp MCP: `website_site_dns` (read), `website_set_site_a_record` (write, needs reason and confirm).

dashapp today: nothing in the website portal. Domains and DNS live in the Tech portal; portals must not call each other directly.
- [ ] Decide the seam: either the Tech portal owns the DNS panel and the website settings tab links to it for the site's domains, or the website portal sends a command over the bus that the Tech portal answers (needs the engine request/reply listed under shared needs).

---

## 3. Site workspace and revisions (`site-workspace-revisions`)

Status: **shallow**. Components: 4.
Duncit: `cms/workspace/SiteWorkspacePage.tsx`, `cms/workspace/WorkspaceTab.tsx`, `cms/workspace/SiteRevisionsDialog.tsx`, `cms/queries/revisions.ts`.
Server: `srv/cmsSiteRevision.service.ts`, `srv/cmsSiteRevision.model.ts`.

### Workspace page (`/sites/:siteId`)
- [ ] Breadcrumbs: Websites > site name.
- [ ] Header: site name, domains as subtitle, "Revisions" button, "View live" link to `https://<domains[0]>` in a new tab (hidden with no domain).
- [ ] Tabs driven by `?tab=` (default `pages`): Pages, Components, one tab per enabled collection (label, `?tab=<slug>`), Design, Code, Settings. Unknown tab falls back to Pages.
- [ ] States: skeleton while loading, error, not found (message plus link back to `/sites`).

### Revisions dialog (`SiteRevisionsDialog.tsx`)
- [ ] Section filter: All, Settings, Design, Code.
- [ ] Rows newest first: "Revision N", section chip, "Latest" chip on the first row when unfiltered, saved date and time, "restored from N" when set.
- [ ] Restore button per row, confirm first; refetches site, site design and revisions; toast.
- [ ] Empty state text.

### Server rules
- [ ] A revision per save of SETTINGS, DESIGN or CODE: JSON snapshot of that section, saved by, saved at.
- [ ] Revision numbers increase per site; retry up to 3 times on a duplicate number.
- [ ] Keep 30 per section; list returns at most 90, newest first.
- [ ] Restore replays the snapshot through the same validated save, which writes a new revision with `restored_from`.

### MCP
- Duncit: `website_cms_site_revisions`, `website_restore_cms_site_revision` (DESTRUCTIVE).
- [ ] dashapp: `website_list_site_revisions` (filter by section), `website_restore_site_revision` (reason and confirm).

### dashapp today
`dash/web/src/sites/Sites.tsx` (workspace tabs pages, components, collections, design, code), `dash/web/src/sites/SiteDesign.tsx` ("Earlier saves" card per section with Restore on older rows), `dash/server/src/store.rs` (revisions), `dash/server/src/routes.rs` (`POST sites/{id}/revisions/{n}/restore`).

Gaps:
- [ ] No Settings tab; no per-collection tabs (a single "collections" tab of summary cards).
- [ ] No "Revisions" header button and dialog with section filter and Latest chip; no SETTINGS revisions.
- [ ] No "View live" link, breadcrumbs or not-found state.
- [ ] Restore has no confirm and no toast.

---

## 4. Pages (`pages`)

Status: **shallow**. Components: 22.
Duncit: `cms/pages-tab/{PagesTab,PagesTable,usePageRowActions,usePageMutations,ErrorPagesMenu,PageSettingsDialog,DuplicateDialog}.tsx|ts`,
`cms/pages-tab/page-form/{index,page.form,page.types,PageAdvancedFields}.tsx`, `cms/pages-tab/duplicate-form/{index,duplicate.form,duplicate.types}.tsx`,
`cms/components/{PublishStatus,RowActions,RhfSwitch,VersionsDialog,VersionRow}.tsx`, `cms/lib/{errors,labels}.ts`, `cms/queries/pages.ts`.
Server: `srv/cmsPage.service.ts`, `srv/cmsPage.model.ts`, `srv/cmsContent.service.ts`, `srv/cmsContent.schema-parts.ts`, `srv/cmsVersion.model.ts`.

### List (`?tab=pages`, `PagesTable.tsx`)
- [ ] Server-paged table with saved state per site (`tableId` `cms-pages-<siteKey>`), default sort path ascending.
- [ ] Columns: Title; Path (for templates: "<Collection> list template" / "detail template"); Kind; Status (`PublishStatus`: Published or Draft chip, plus a warning "Changes" chip when `has_unpublished_changes`); Version `vN` (dash when never published); Updated (date and time); Actions.
- [ ] Search: title, path. Sort: title, path, kind, is_published, sort_order, updated_at. Filters: kind, collection_type, title, path, is_published, updated_at. Server default order kind, sort_order, path. `draft.project` never sent to the table.
- [ ] Toolbar: "New page"; "Error pages" menu with 404 Not found, 500 Server error, 503 Maintenance; each opens the page dialog prefilled with path, title and `noindex` on.
- [ ] Empty state text.
- [ ] Row actions (`usePageRowActions.tsx`): Design (to the editor); Settings (page dialog); Preview (preview dialog, group 10); Copy link (signed preview link to clipboard, toast); Publish (hidden when published and unchanged); Unpublish (only when published); Duplicate (kind PAGE only); Versions; Delete (destructive confirm).
- [ ] Toasts for each mutation (`usePageMutations.ts`); server message shown for BAD_USER_INPUT, CONFLICT, NOT_FOUND, generic text otherwise (`lib/errors.ts`).

### Page dialog (`PageSettingsDialog.tsx`, `page-form/page.types.tsx`, `PageAdvancedFields.tsx`), max width md
- [ ] `kind` select PAGE / COLLECTION_LIST / COLLECTION_DETAIL, default PAGE, disabled on edit; the template kinds disabled when the site has no enabled collection.
- [ ] `path`: shown and required for PAGE; site path `^\/(?:[a-z0-9]+(?:[-/][a-z0-9]+)*)?$`.
- [ ] `collection_type`: shown and required for templates; enabled collections only; disabled on edit.
- [ ] `title` 1-160 required.
- [ ] `show_header`, `show_footer` switches, default on.
- [ ] `sort_order` integer >= 0, default 0.
- [ ] Advanced accordion: `seo_title` <=160, `seo_description` <=320, `seo_image` image upload, `canonical_url` https or blank, `noindex` switch, sharing fields (as group 1: og title, og description, twitter card, keywords, JSON-LD, meta tags), `head_html` code field (HTML, <=200k), `custom_css` code field (SCSS, <=1M, token sidebar, server check), `custom_js` code field (JS, <=200k, server check).

### Duplicate dialog (`DuplicateDialog.tsx`, `duplicate-form`)
- [ ] `title` 1-160, default "Copy of <title>"; `path` site path, default `<path>-copy` (`/home-copy` for `/`). Toast on success.

### Versions dialog (`VersionsDialog.tsx`, `VersionRow.tsx`), shared with components
- [ ] Rows newest first: "Version N", published date and time, preview link or "No demo".
- [ ] Actions: Open demo (new tab), Copy link, Restore into draft (confirm), Publish this version (confirm).
- [ ] Empty state "nothing published yet".

### Server rules (`srv/cmsPage.service.ts`, `srv/cmsContent.service.ts`)
- [ ] Unique (site, path) for PAGE; one COLLECTION_LIST and one COLLECTION_DETAIL per (site, collection); a template's path is stored as `''`.
- [ ] PAGE needs a path; a template needs an enabled collection.
- [ ] `custom_css` compiled as SCSS and `custom_js` parsed on save; errors answer BAD_USER_INPUT with line and column.
- [ ] Create: empty draft, unpublished, version 0.
- [ ] Duplicate copies draft, SEO and code into a new unpublished page.
- [ ] Delete also deletes the page's versions.
- [ ] Save draft: optimistic lock on `base_updated_at`; stale answers CONFLICT; SCSS and JS kept when omitted.
- [ ] Publish: no-op when nothing changed; else version + 1 with snapshot { project, html, css, scss, js, published_by }; unique (owner, version) answers CONFLICT on a race; keep the newest 30 (`CMS_VERSIONS_KEPT`).
- [ ] Unpublish sets `is_published` false and keeps versions.
- [ ] Restore copies a version into the draft; Publish version = restore then publish.
- [ ] Computed `has_unpublished_changes`: not published, or draft html, css, scss or js differs from the published copy.
- [ ] Status flow: Draft -> Published -> Published + Changes -> Published; Published -> Draft by Unpublish.

### MCP
- Duncit: `website_cms_pages_table`, `website_cms_page`, `website_create_cms_page`, `website_update_cms_page`, `website_save_cms_page_draft`, `website_publish_cms_page`, `website_unpublish_cms_page` (DESTRUCTIVE), `website_duplicate_cms_page`, `website_delete_cms_page` (DESTRUCTIVE), `website_cms_versions`, `website_restore_cms_version` (DESTRUCTIVE), `website_publish_cms_version`, `website_cms_preview`, `website_cms_preview_link`.
- [ ] dashapp: generic record tools on `pages` plus extension tools `website_get_design` (kind, id: draft, published, versions), `website_save_draft`, `website_publish`, `website_unpublish`, `website_list_versions`, `website_restore_version`, `website_publish_version`, `website_duplicate_page`, `website_preview_link`. Writes need a reason; unpublish, restore and delete need confirm.

### dashapp today
`dash/web/src/sites/Sites.tsx` (`PagesTab`: plain table page, address, status, changed; Design and Duplicate buttons; `PageDialog` title and path), `dash/web/src/sites/ErrorPages.tsx` (per-site 404/500/503 section), `dash/web/src/sites/Designer.tsx` (`VersionsDialog`: restore only), `dash/server/src/routes.rs` (`documents/pages/{id}` draft, publish, unpublish, `versions/{n}/restore`; `pages/{id}/duplicate`), `dash/portal.json` module `pages`.

Gaps:
- [ ] Table: no server paging, search, filters, sort or saved views; no Kind, Version or "Changes" columns.
- [ ] Row actions missing: Settings, Preview, Copy link, Publish and Unpublish from the list, Versions, Delete.
- [ ] Page dialog has only title and path: no kind or template creation, collection, header/footer switches, sort order, SEO, sharing, head HTML, page CSS or page script.
- [ ] `portal.json` `pages` has no `headHtml`, `customCss`, `customJs`, `metaTags`, `twitterCard`; it has an extra `archived` status Duncit does not have.
- [ ] Duplicate does not ask for the new title and path.
- [ ] Versions dialog: no preview link, copy link, "publish this version" or confirm.
- [ ] No computed "has unpublished changes".
- [ ] Deleting a page leaves its versions; no SCSS compile or JS parse of page code.

---

## 5. Components (fragments) (`components-fragments`)

Status: **shallow**. Components: 11 (the reels dialog is excluded).
Duncit: `cms/fragments-tab/{FragmentsTab,useFragmentRowActions,ComponentCodeDialog}.tsx`, `cms/fragments-tab/fragment-form/{index,fragment.form,fragment.types}.tsx`,
`cms/fragments-tab/component-code-form/{index,component-code.form,component-code.types,component-code.form.cy}.tsx`, `cms/queries/fragments.ts`.
Server: `srv/cmsFragment.service.ts`, `srv/cmsFragment.model.ts`, `srv/cmsContent.service.ts`, `srv/cmsCode.service.ts`.

### List (`?tab=fragments`, `FragmentsTab.tsx`)
- [ ] Server-paged table, `tableId` `cms-fragments-<siteKey>`, default sort kind ascending.
- [ ] Columns: Name, Key, Category, Kind (Header / Footer / Section; "Live component" when the html holds live blocks), Status (`PublishStatus`), Updated, Actions.
- [ ] Search: name, key. Filters: kind, name, key, is_published, updated_at.
- [ ] "New component" button; empty state.
- [ ] Row actions (`useFragmentRowActions.tsx`): Design (editor); Code (code dialog); Copy link (component preview link); Edit (dialog); Publish (hidden when published and unchanged); Versions (as pages); Delete (destructive confirm). Dropped: Manage reels.

### Component dialog (`fragment-form/fragment.types.tsx`)
- [ ] `name` 1-120 required; `key` slug required; `kind` select HEADER / FOOTER / SECTION, default SECTION; `category` <=60 with hint (groups the component in the editor's block list); `description` <=500 multiline.

### Code dialog (`ComponentCodeDialog.tsx`, `component-code-form`)
- [ ] Mode toggle HTML / Astro; Astro picked automatically when the markup starts with a `---` fence or uses `class:list=`, `set:html=` or `client:*=`; info note on the Astro subset (no frontmatter code, no `{expressions}`).
- [ ] Markup code field (HTML or Astro), <=2,000,000.
- [ ] SCSS code field <=500,000, hint "scoped to this component", token sidebar, server check.
- [ ] JS code field <=500,000, hint "runs once per placement, `root` is that placement".
- [ ] Save disabled while the server reports problems; save keeps the editor project when the markup is unchanged, else clears it so the visual editor reloads from HTML; keeps editor CSS; sends `base_updated_at`; CONFLICT shown.
- [ ] Unit test exists (`component-code.form.cy.tsx`): port the cases.

### Server rules
- [ ] Unique (site, key).
- [ ] Key cannot change while any page's draft or published HTML contains `<cms-fragment data-key="<key>">`.
- [ ] Delete refused while it is the site's header or footer, or used on pages; delete also deletes its versions.
- [ ] `blocks` computed from the HTML (`<cms-block data-block="...">`).
- [ ] SCSS scoped to `[data-cms-fragment="<key>"]` with `@use` hoisted; JS wrapped per placement with `root` bound; compile cache of 400.
- [ ] Draft, publish, versions, restore exactly as pages (group 4).

### MCP
- Duncit: `website_cms_fragments_table`, `website_cms_fragments`, `website_cms_fragment`, `website_create_cms_fragment`, `website_update_cms_fragment`, `website_save_cms_fragment_draft`, `website_publish_cms_fragment`, `website_delete_cms_fragment` (DESTRUCTIVE), `website_cms_component_preview_link`, `website_cms_validate_code`.
- [ ] dashapp: generic record tools on `fragments` (with the key-rename and delete guards) plus the design tools of group 4 with kind `fragments`, `website_component_preview_link`, `website_validate_code`.

### dashapp today
`dash/web/src/sites/Sites.tsx` (`ComponentsTab`: name, key, kind, status, Design; `ComponentDialog`: name, key, kind), `dash/web/src/sites/Designer.tsx` (CSS and Script tabs as plain text, script for owners and admins), `dash/portal.json` module `fragments`, `dash/server/src/rules.rs` (`wrap_component`, `expand_fragments`, depth 3).

Gaps:
- [ ] No paging, search, filters or sort; no Category or "Live component" column.
- [ ] Dialog lacks category and description.
- [ ] Row actions missing: Code, Copy link, Publish, Versions, Delete.
- [ ] No code dialog: no HTML/Astro mode, no SCSS, no per-placement script, no server check, no code editor.
- [ ] No key-rename guard and no delete guard.

---

## 6. Collections and entries (`collections-entries`)

Status: **shallow** (generic module only; no editor). Components: 12.
Duncit: `cms/collection-tab/{CollectionTab,EntriesTable}.tsx`, `cms/collection-tab/useOpenTemplate.ts`, `cms/entries/EntryEditorPage.tsx`,
`cms/entries/entry-form/{index,entry.form,entry.types,EntryMetaFields,EntrySeoFields,EntryCustomFields}.tsx`, `app/components/DateTimeField.tsx`, `cms/queries/entries.ts`, `pkg/rich-text/`.
Server: `srv/cmsEntry.service.ts`, `srv/cmsEntry.model.ts`, `srv/cmsRender.compose.ts`.

### Collection tab (`?tab=<collection slug>`)
- [ ] Buttons "Design list template" and "Design detail template" (`useOpenTemplate.ts`): find the template page by kind and collection; create it if missing with title "<Collection> - Design list|detail"; open the editor.
- [ ] "New entry - <collection label>" opens `/sites/:siteId/<slug>/new`.
- [ ] Entries table (`EntriesTable.tsx`): `tableId` `cms-entries-<siteKey>-<slug>`, default sort published_at descending. Columns: Cover (48x32 thumbnail), Title, Category, Status (Published / Draft), Published date, Updated (hidden by default), Actions (Edit, Delete with confirm).
- [ ] Search: title, slug, summary, category, author_name. Filters: title, slug, category, is_published, published_at, updated_at. Body never sent to the table.

### Entry editor (`/sites/:siteId/:collectionSlug/:entryId`, full page)
- [ ] Breadcrumbs back to the collection tab; loading, not-found states; save shows a toast and returns to the tab.
- Main column:
  - [ ] `title` 1-200 required.
  - [ ] `slug` optional, filled from the title; slug format.
  - [ ] `summary` <=600 multiline.
  - [ ] `body_html` rich text: bold, italic, underline, strike, headings, bullet and numbered lists, quote, add and remove link, clear formatting, undo, redo, image upload, table insert and edit menu, "Improve with AI"; min height 320.
  - [ ] Custom fields rows `{ key 1-60, value <=1000 }`, at most 30, add and remove; hint that templates read them as `{field:key}`.
- Side panel:
  - [ ] `is_published` switch.
  - [ ] `published_at` date and time (ISO), hint: a future time schedules the entry.
  - [ ] `cover_image` single image upload.
  - [ ] `category` <=80; `tags` comma list, each <=40, at most 20; `author_name` <=120; `sort_order` integer >= 0.
  - [ ] SEO: `seo_title` <=160, `seo_description` <=320, `seo_image`, `noindex`, sharing fields (group 1).
  - [ ] Save button, disabled while saving.

### Server rules
- [ ] `slug` = slugify(slug or title); unique (site, collection, slug), CONFLICT otherwise.
- [ ] `published_at`: the chosen time; else set to now on first publish; kept on later edits.
- [ ] An entry cannot move to another collection.
- [ ] Live = published and `published_at` <= now (scheduling).
- [ ] Rendering (`srv/cmsRender.compose.ts`): `<cms-field data-field>` binds title, summary, category, author_name (escaped), body_html (trusted), published_at as `<time>`, tags as spans, cover_image as `<img>`, `field:<key>`; CAREER gets an apply block; `<cms-entry-list data-variant="cards|rows|compact">`; built-in list and detail templates when none is designed; list page size 12 ordered sort_order then published_at descending, with pagination.

### MCP
- Duncit: `website_cms_entries_table`, `website_cms_entry`, `website_create_cms_entry`, `website_update_cms_entry`, `website_delete_cms_entry` (DESTRUCTIVE).
- [ ] dashapp: generic record tools on `entries` exist; the slug, published_at and fixed-collection rules must run on that path; add `website_open_template` (find or create the list/detail template).

### dashapp today
`dash/portal.json` module `entries` (title, site, collection, slug, status, publishDate as date, summary, body longtext <=10k, coverImageUrl, category, tags, author, customFields longtext, sortOrder, seoTitle, seoDescription, ogImageUrl, canonicalUrl, noindex), generic `ModuleSection` "entries", `dash/web/src/sites/Sites.tsx` `CollectionsTab` (summary cards: count, published, first five titles).

Gaps:
- [ ] No per-collection entries table inside the site, and no template buttons.
- [ ] No full-page entry editor; no rich text body (plain longtext capped at 10k); no image upload for the cover (URL text).
- [ ] `publishDate` is a date, not a date and time; no scheduling rule.
- [ ] Custom fields are one longtext, not rows; no og title, og description, twitter card, keywords, JSON-LD or meta tags on entries.
- [ ] Public API renders no collection list, detail or entry (`dash/server/src/public.rs` answers kind `page` only).

---

## 7. Design system and fonts (`design-system-fonts`)

Status: **shallow**. Components: 21.
Duncit: `cms/design-tab/DesignTab.tsx`, `cms/design-tab/design-form/{index,design.form,design.types,TokenRows,FontRows}.tsx`,
`cms/design-tab/fonts/{FontsSection,FontRow,GoogleFontDialog,GoogleFontResult,CustomFontDialog,useFontPreview,useRoleLabels}.tsx|ts`,
`cms/design-tab/fonts/google-font-form/{index,google-font.form,google-font.types}.tsx`, `cms/design-tab/fonts/custom-font-form/{index,custom-font.form,custom-font.types,CustomFontFile}.tsx`,
`cms/lib/useSiteTokens.ts`, `pkg/brand/src/cms-design.ts`.
Server: `srv/cmsSite.service.ts` (update design), `srv/cmsGoogleFonts.service.ts`, `srv/cms.validator.ts`.

- [ ] Tokens rows: `name` CSS variable `--[a-z0-9-]{1,60}`; `value` 1-400 without `; { } < >`; `group` <=40, default `color`; live colour swatch; add row default `{ name: '--', group: 'color' }`; remove; at most 300.
- [ ] Fonts list (`FontRow.tsx`): live specimen in that font; family; Google or Custom chip; `role` HEADING / BODY / ACCENT / NONE; `variable` CSS variable or blank; `fallback` <=120 without `; { } < >`; remove. At most 12 fonts.
- [ ] "Add Google font" dialog (`GoogleFontDialog.tsx`): search debounced 300 ms; category filter; 40 per page; result count; each result drawn in its own font (Google css2 `text=` subset); Choose opens the form: weights checkboxes from the font's weights (default 400 and 700 when present, else the first), italic switch when the font has italics, role default BODY, fallback from category (serif -> serif, monospace -> monospace, handwriting -> cursive, else sans-serif).
- [ ] "Upload font" dialog (`CustomFontDialog.tsx`): `family` required (font-family pattern); role default HEADING; fallback default sans-serif; file rows: weight 100-900 (first 400, added rows 700), style normal or italic, upload `.woff2`, `.woff`, `.ttf`, `.otf` (folder `/website/fonts`) with progress percent; at least 1 file; at most 18 files in total.
- [ ] Font stylesheet URL rows, https or blank, at most 10.
- [ ] `base_css` code field (SCSS, <=1M, token sidebar, server check).
- [ ] Save disabled while problems exist; each save writes a DESIGN revision.
- [ ] Computed CSS (`pkg/brand/src/cms-design.ts`): `:root` token variables; one Google css2 URL for every Google font with weights and italics (`display=swap`); `@font-face` per custom file; `--font-heading`, `--font-body`, `--font-accent` plus each font's own variable with its fallback stack.
- [ ] Google catalogue (`srv/cmsGoogleFonts.service.ts`): `fonts.google.com/metadata/fonts` (no key), cached 24 h in memory, stale copy served when the fetch fails, limit <=100 (default 40), categories, ordered by popularity.
- MCP Duncit: `website_update_cms_site_design`, `website_cms_google_fonts` (design read through `website_cms_site`).
- [ ] dashapp MCP: `website_get_site_design`, `website_save_site_design`, `website_google_fonts`.

dashapp today: `dash/web/src/sites/SiteDesign.tsx` (`DesignForm`: tokens name, value, group; fonts family, source, role, weights as text, fallback, file URL, italic; stylesheet links textarea; base CSS textarea), `dash/server/src/rules.rs` (`check_design`, `tokens_css`, `font_css`, `google_fonts_href`), `dash/server/src/routes.rs` (`GET/PUT sites/{id}/design`, owners and admins only).

Gaps:
- [ ] No Google font browser (search, category, live preview, weights and italics from the catalogue) and no catalogue endpoint.
- [ ] No custom font upload with weight and style per file (one URL text field instead).
- [ ] No per-font CSS variable; no live specimen; no colour swatch.
- [ ] Base CSS is plain CSS in a textarea: no SCSS, code editor, token sidebar or server check.
- [ ] Check limits match (tokens 300, fonts 12, files 18, URLs 10). Keep dashapp's owner/admin rule for design and code (stricter than Duncit) and say so in the UI.

---

## 8. Site code and the code editor (`site-code-and-code-editor`)

Status: **shallow**. Components: 9.
Duncit: `cms/code-tab/CodeTab.tsx`, `cms/code-tab/code-form/{index,code.form,code.types}.tsx`, `cms/components/CodeField.tsx`, `cms/components/code-field/{CodeTokens.tsx,useServerProblems.ts}`, `cms/components/useCodeProblems.ts`, `cms/queries/code.ts`.
Server: `srv/cmsCode.service.ts`.

- [ ] Code tab: warning alert (code runs on every page of the site); `head_html` (HTML, <=200k), `body_end_html` (HTML, <=200k), `custom_css` (SCSS, <=1M, tokens), `custom_js` (JS, <=200k); Save disabled while problems exist; each save writes a CODE revision.
- [ ] Code field (`CodeField.tsx`): Monaco loaded lazily; language per field; Format button; server problems checked 600 ms after typing and painted as editor markers; up to 5 problems listed under the editor with line and column; HTML is not checked.
- [ ] Token sidebar (`CodeTokens.tsx`): the site's tokens; click inserts `var(--name)`; colour swatches.
- [ ] Server check (`srv/cmsCode.service.ts`): SCSS compiled with Dart Sass (scoped wrap, `@use` hoisted); JS parsed (acorn, latest syntax); Astro compiled, refusing frontmatter code, empty fences and `{expressions}`; compile cache.
- MCP Duncit: `website_cms_validate_code`, `website_update_cms_site_code` (code read through `website_cms_site`).
- [ ] dashapp MCP: `website_get_site_code`, `website_save_site_code`, `website_validate_code`.

dashapp today: `dash/web/src/sites/SiteDesign.tsx` (`CodeForm`: four plain multiline fields), `dash/server/src/rules.rs` (`check_code`: size limits only), `dash/server/src/routes.rs` (`PUT sites/{id}/code`).

Gaps:
- [ ] No code editor, format, markers or token sidebar anywhere (site code, page code, component code, base CSS).
- [ ] No validate endpoint; no SCSS (CSS only); no JS syntax check.

---

## 9. Visual editor (`visual-editor`)

Status: **shallow**. Components: 9.
Duncit: `cms/editor/{CmsEditorRoute,CmsEditorPage,EditorToolbar}.tsx`, `cms/editor/{useEditorSave,useGrapesEditor,editorBlocks,editorComponents,blockFrame,useEditorLabels}.ts`, `pkg/brand/src/cms-block.ts`.
Server: `srv/cmsContent.service.ts`.

- [ ] Route `/sites/:siteId/:target/:docId/design`, keyed per document; loads the draft (project, html, css), site design and fragment options.
- [ ] Canvas styles: base CSS + token CSS + font CSS + Google fonts link + site custom CSS + every published component's CSS + placeholder CSS.
- [ ] Toolbar (`EditorToolbar.tsx`): Back, document title, "Unsaved" or "All saved" chip, Copy link, Save, Publish (saves first).
- [ ] Leave confirmation while there are unsaved changes.
- [ ] Editor (`useGrapesEditor.ts`): GrapesJS loaded lazily; no built-in storage; scripts off in the canvas; custom asset manager = media picker (upload to `/website/cms` or choose); site fonts listed first in the font-family control; dirty tracking.
- [ ] Blocks (`editorBlocks.ts`): Basic - section, 2 columns, 3 columns, heading, text, button, link, list, quote, divider, spacer, image, video (styled with token variables and fallbacks). Live - newsletter, social links, policy strip. Components - every published SECTION component except the document itself (`<cms-fragment data-key>`). Templates only - entry list (`<cms-entry-list data-variant=cards|rows|compact>`) and entry fields title, summary, body_html, cover_image, published_at, category, author_name (`<cms-field data-field>`).
- [ ] Component types (`editorComponents.ts`): live block with traits (newsletter: source, heading, text, variant; social links: heading; policy strip: heading, baseUrl), drawn as a frame of `https://<domain>/__block/<key>?origin=&props=` that resizes on the `cms-block-height` message (starts at 20rem, not clickable); placed component with a key select and an "Open" button, double-click opens its editor; entry field and entry list as non-editable stand-ins; exact HTML output.
- [ ] Snapshot = project JSON + body HTML + CSS; save sends `base_updated_at`; CONFLICT shows a "changed elsewhere, reload" alert.
- MCP: same as group 4 (`website_save_cms_page_draft`, `website_save_cms_fragment_draft`, publish tools).

dashapp today: `dash/web/src/sites/Designer.tsx` and `dash/web/src/sites/blocks.ts` (ordered list of heading, paragraph, image, button, list, quote, divider, spacer, HTML, component; per-block fields and CSS class; CSS tab; Script tab for owners and admins; sandboxed preview without scripts; save draft, publish, unpublish, versions restore; 409 with Reload).

Gaps:
- [ ] No drag-and-drop canvas, style manager, layers or traits; no section, columns, link or video blocks.
- [ ] No live blocks; no template-only blocks and no template rendering.
- [ ] No media picker; site fonts not offered in a font control.
- [ ] No double-click to open a placed component; no Copy link; no leave confirmation; no "All saved" chip.

---

## 10. Preview links and public rendering (`preview-and-public-render`)

Status: **missing** (preview) / **shallow** (render). Components: 3.
Duncit: `cms/components/PreviewDialog.tsx`, `cms/lib/preview.ts`, `cms/lib/useCopyPreviewLink.ts`.
Server: `srv/cmsPreviewLink.service.ts`, `srv/cmsRender.service.ts`, `srv/cmsRender.compose.ts`, `server/src/config/redisResponseCache.ts`.
Public queries: `cmsRender`, `cmsSitemap`, `cmsErrorPage`, `cmsRenderPreview`.

- [ ] Preview link: HMAC token, purpose `cms-preview`, valid 2 h, carries kind, id, version and entry id; URL `https://<domains[0]><path>?cms_preview=<token>`; components at `/__component/<key>`; a detail template previews the newest entry or a chosen one. Errors: "Add a domain to this site first", "Add an entry first".
- [ ] Every version row carries its own preview URL.
- [ ] Preview dialog: frame of the signed URL (sandbox allows scripts, same origin, forms, pop-ups); falls back to the server-composed HTML in a script-less frame; "Open on site" button.
- [ ] Render by host: active site by domain; published PAGE at the path; else a collection root (list, page size 12, `?page=`) or a detail by slug (live entries only); else the designed `/404` (status 404, noindex). `/500` and `/503` keep their status and are noindex.
- [ ] SEO merged with site defaults; meta tags = site's then page's.
- [ ] Components nested up to depth 3; header and footer follow show flags; CSS order header, page, main, footer, page custom CSS; JS order page script, own, components.
- [ ] Sitemap: published, not noindex, not error pages, plus collection roots and live entries.
- [ ] Error page by code (404, 500, 503) for the renderer's fallback copy.
- [ ] Cache: every CMS write invalidates the public render cache.
- MCP Duncit: `website_cms_render`, `website_cms_sitemap`, `website_cms_error_page`, `website_cms_preview`, `website_cms_preview_link`, `website_cms_component_preview_link`, `website_cms_render_preview`.
- [ ] dashapp MCP: `website_render_page` (site, path), `website_sitemap`, `website_preview_link`.

dashapp today: `dash/server/src/public.rs` `GET /public/o/{org}/sites/{key}/page?path=` (published kind `page` only, falls back to `/404`, header and footer, SEO merge, design and code), `GET .../sites/{key}/navigation`.

Gaps:
- [ ] No preview links, no preview dialog, no preview of drafts or versions.
- [ ] Lookup by site key only (no by-host lookup).
- [ ] No collection list or detail rendering; no sitemap; no error-page-by-code endpoint; no render cache.

---

## MCP summary

Duncit generates one tool per GraphQL field of the CMS module (`mcp/` category `website`, connector `website-app`), named
`website_<snake_case field>`. Writes need `mcp_reason`; names with delete, unpublish or restore are DESTRUCTIVE and need `mcp_confirm`.

Reads (21): `website_cms_render`, `website_cms_sitemap`, `website_cms_validate_code`, `website_cms_error_page`, `website_cms_preview`,
`website_cms_preview_link`, `website_cms_component_preview_link`, `website_cms_render_preview`, `website_cms_google_fonts`, `website_cms_site_dns`,
`website_cms_sites`, `website_cms_site`, `website_cms_pages_table`, `website_cms_page`, `website_cms_fragments_table`, `website_cms_fragments`,
`website_cms_fragment`, `website_cms_versions`, `website_cms_site_revisions`, `website_cms_entries_table`, `website_cms_entry`.

Writes (24): `website_create_cms_site`, `website_update_cms_site`, `website_update_cms_site_design`, `website_update_cms_site_code`,
`website_delete_cms_site`, `website_set_cms_site_arecord`, `website_create_cms_page`, `website_update_cms_page`, `website_save_cms_page_draft`,
`website_publish_cms_page`, `website_unpublish_cms_page`, `website_duplicate_cms_page`, `website_delete_cms_page`, `website_create_cms_fragment`,
`website_update_cms_fragment`, `website_save_cms_fragment_draft`, `website_publish_cms_fragment`, `website_delete_cms_fragment`,
`website_restore_cms_version`, `website_publish_cms_version`, `website_restore_cms_site_revision`, `website_create_cms_entry`,
`website_update_cms_entry`, `website_delete_cms_entry`.

dashapp must expose (read and write for every entity):
- [ ] Generic record tools on `sites`, `pages`, `fragments`, `entries` (exist) running the same rules as the HTTP API.
- [ ] Extension tools: `website_get_design`, `website_save_draft`, `website_publish`, `website_unpublish`, `website_list_versions`, `website_restore_version`, `website_publish_version`, `website_duplicate_page`, `website_preview_link`, `website_component_preview_link`, `website_validate_code`, `website_get_site_design`, `website_save_site_design`, `website_get_site_code`, `website_save_site_code`, `website_list_site_revisions`, `website_restore_site_revision`, `website_google_fonts`, `website_open_template`, `website_render_page`, `website_sitemap`, `website_site_dns`, `website_set_site_a_record`.
- [ ] Engine support for portal extension tools (see shared needs); today the website portal cannot add any.

---

## Excluded (Duncit only)

| Route or part | Reason |
| --- | --- |
| `/sites/:siteId?tab=fragments` row action "Manage reels" (`cms/fragments-tab/ReelsDialog.tsx`, `cms/reels-tab/ReelsTab.tsx`) | Embeds Duncit's legacy website reels manager, keyed by `legacy_site`; the reels screens are in `src/pages/website` (other agents). |
| `/sites/:siteId?tab=settings` field `legacy_site` (MAIN, PARTNERS, ADS, EARNWITH) | Maps a CMS site onto Duncit's old hard-coded sites. |
| `/sites/:siteId/:target/:docId/design` live block `earn-showcase` | "Earn with Duncit" promotion. |
| `/sites/:siteId/:target/:docId/design` live block `app-download` | Store badges for Duncit's own mobile app. |
| `/sites/:siteId/:target/:docId/design` live block `reel-slider` | Duncit reels tied to the legacy site; add back only if the dashapp website gains reels. |
| `/sites/:siteId/:collectionSlug/:entryId` AI context "Duncit website <label>" | Brand text only; keep "Improve with AI" with the organization's name. |
| Renderer legacy fallback (`website/cms-site`) | Forwards unknown paths to Duncit's old site containers. |

---

## Shared building blocks that are missing

Checked against `ui/` (exports in `ui/index.ts`: `ModuleSection` with search, filters, sort, paging and an undo snackbar;
`RecordTable`, `RecordDialog`, `FieldInput` with native date-time, `FileInput`, `FormDialog`, `Wizard`, `TreeEditor`,
`FlowEditor`, `LogView` with read-only `CodeBlock`) and `engine/` (`extension.rs` routes and public routes, `mcp.rs` generic
record tools, `files.rs` GridFS, `seal.rs` AES-GCM sealer and random tokens, `ratelimit.rs`, field types without rich text
or object lists).

UI:
- [ ] `CodeEditor`: Monaco field with languages html, css, scss, js, astro; Format; diagnostics as markers; side panel slot (tokens); size limit.
- [ ] `RichTextEditor`: TipTap-style toolbar (marks, headings, lists, quote, links, tables, images with upload), AI-improve hook, sanitized HTML out.
- [ ] `VisualPageBuilder`: GrapesJS-style canvas with block catalogue, custom component types and traits, style manager, layers, asset-manager hook, project JSON + HTML + CSS snapshot.
- [ ] `RowActionsMenu`, `ConfirmDialog` and an app-wide `notify` (toast): the snackbar inside `ModuleSection` is private.
- [ ] `VersionHistoryDialog`: versions or revisions list with section filter, Latest chip, preview link, copy, restore and publish with confirm.
- [ ] `MediaPicker` / `ImageUploadField`: upload or choose an image and get a public https URL with preview and progress (`FileInput` stores record files, not URLs for HTML).
- [ ] `RepeatableRows` field: object-list editor with add, remove, max rows and per-row errors (tokens, meta tags, custom fields, font files, collection paths).
- [ ] `RecordWorkspacePage`: detail page with breadcrumbs, header actions, `?tab=` tabs and a not-found state.
- [ ] `DataTable` outside `ModuleSection`: server-paged custom columns with row actions, saved views and column visibility.

Engine:
- [ ] Extension MCP tools: `Extension` has no hook for tools and `mcp.rs` write tools refuse extension-written modules.
- [ ] Signed expiring links: HMAC token with purpose and expiry (preview links, 2 h).
- [ ] Code check service: SCSS compile with scoping (for example the `grass` crate), JS syntax check (for example `oxc`), template check, compile cache.
- [ ] Field types `richtext` (sanitized HTML) and `rows` (list of objects) in `FieldType`.
- [ ] Public read cache invalidated on writes (render by host, sitemap).
- [ ] Cross-portal request and reply over the bus (website asks the Tech portal for DNS records) without direct coupling.
