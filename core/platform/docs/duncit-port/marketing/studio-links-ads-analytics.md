# Marketing: studio, links, notifications, ads, agents and analytics (Duncit parity checklist)

This checklist covers part of the Duncit **marketing** portal for the deep port into the dashapp `marketing` portal.
It includes Studio (banners, media library, Google Drive, video generation), short and external links with link privacy, the
app notification and pop-up history, ads (approvals, live, settings), automation agents and the five analytics pages.

Paths and conventions used below:

- Duncit (read only): `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all`.
  - `M/` means `portals/marketing/src/`.
  - `S/` means `server/src/`.
  - `MCP/` means `server/src/microservices/mcp/`.
- dashapp: `core/platform/`. The marketing portal is `portals/marketing/`, with `portal.json`, `web/src/*.tsx` and `server/src/*.rs`.
- Status values:
  - **missing**: nothing in dashapp.
  - **shallow**: a module or page exists but large parts of the Duncit behaviour are absent.
  - **equivalent**: a full match.
- **"DuncitTable standard"**: every Duncit list is a `DuncitTable` (`packages/table/src`). Each one has:
  - server-side search, sort and paging;
  - a filter per column, by column type (text, number, date range, enum, boolean), shown as active filter chips;
  - a column menu that brings back hidden columns, with the layout kept per `tableId` (`persistence.ts`);
  - a CSV/JSON download of the page or of every row (`toolbar/TableDataActions.tsx`, `export/tableExport.ts`);
  - a "Get API" dialog (`tableApi/`), a change-log drawer (`changeLog/`) and optional bulk delete (`bulk/`).

  dashapp's `RecordTable`/`ModuleToolbar` offer only search, select or boolean filters, sort and paging (see "Shared building blocks").
- **Duncit MCP naming**: Duncit generates one MCP tool per GraphQL Query or Mutation field.
  - The name is `<category>_<snake_case(field)>` (`MCP/catalog/build.ts`, `MCP/catalog/naming.ts`).
  - Categories (`MCP/catalog/categories.ts`):
    - `marketing` covers `shortLinkTypeDefs`, `mediaAssetTypeDefs`, `podBannerTypeDefs`, `marketingAnalyticsTypeDefs`, `marketingAgentTypeDefs`, `googleDriveTypeDefs` and `videoGenTypeDefs`.
    - `platform` covers `appPopupTypeDefs`.
    - `account` covers `notificationTypeDefs`.
    - `ads` covers `adsTypeDefs`.
  - Tools that need `mcp_confirm` are listed in `MCP/catalog/risk.ts`. Tools never exposed are listed in `MCP/catalog/denylist.ts`.
- **dashapp MCP today**: `engine/src/mcp.rs` exposes only `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`, `delete_record` and `summary`. Each write takes a `reason` and is audited to `_mcp_audit`. An `Extension` (`engine/src/extension.rs`: `init`, `bindings`, `on_event`, `csp`, `routes`, `public_routes`) **cannot add MCP tools**. Every domain action below therefore needs the shared "extension MCP tools" engine hook first.

## Summary

| # | Group | Duncit routes | Components | dashapp today | Status |
|---|---|---|---|---|---|
| 1 | banners | `/studio/banners`, `/new`, `/:bannerId` | 18 | `banners` module + `web/src/Banners.tsx` | shallow |
| 2 | media-library | `/studio/media` | 19 | `media` module (generic section) | shallow |
| 3 | google-drive | `/studio/google-drive` | 19 | none | missing |
| 4 | video-generation | `/create/video-generation`, `/:projectId`, public `/watch/:token` | 21 | none | missing |
| 5 | short-links | `/short-links`, `/short-links/:linkId` | 25 | `links` module + `web/src/Links.tsx` + `server/src/{links,api_links,api_public}.rs` | shallow |
| 6 | external-links-privacy | `/external-links` (links, privacy tabs), `/external-links/:linkId` | 8 | Links.tsx "External links" + "Privacy" tabs, `links/policy*` routes | shallow |
| 7 | app-notifications | `/campaigns/app/notifications` → Earlier tab | 6 | `notifications` module (kind push/in-app) | shallow |
| 8 | app-popups | `/campaigns/app/popups` → Earlier tab | 7 | `notifications` module (kind popup) + `/p/:org/popups*` | shallow |
| 9 | ads-approvals | `/ads-approvals` | 6 | none | missing |
| 10 | live-ads | `/live-ads` | 4 | none | missing |
| 11 | ads-settings | `/ads-settings` | 4 | none | missing |
| 12 | agents | `/automation/agents` | 5 | none in marketing (the AI portal's `agents` module is a different thing) | missing |
| 13 | analytics-shared | (frame of all analytics pages) | 2 | `web/src/Analytics.tsx` frame | shallow |
| 14 | analytics-overview | `/analytics/overview` | 1 | Analytics.tsx "Overview" tab | shallow |
| 15 | analytics-social | `/analytics/social` | 2 | Analytics.tsx "Social" tab | shallow |
| 16 | analytics-content | `/analytics/content` | 1 | Analytics.tsx "Content" tab | shallow |
| 17 | analytics-funnel | `/analytics/funnel` | 1 | Analytics.tsx "Funnel" tab | shallow |
| 18 | analytics-automation | `/analytics/automation` | 1 | Analytics.tsx "Automation" tab | shallow |

Routes come from `M/App.tsx`. The nav comes from `M/config/nav.ts`:

- CREATE: Video Generation, Banners, Media Library, Google Drive.
- PUBLISHING: podPromos (excluded).
- AUTOMATION: agents.
- ADS: adsApproval, liveAds, adsSettings.
- TOOLS > Links: shortLinks, externalLinks.
- ANALYTICS: overview, social, content, funnel, automation.

`forEditor` hides Approvals and Integrations from anyone who is not a manager (SUPER_ADMIN, MARKETING_MANAGER).

Roles used below map to dashapp like this:

- **read**: any portal member.
- **edit**: member with write access.
- **manager**: `canManage`.

The Duncit role sets are:

- Media and banners (`S/modules/crm/marketing/podPromo/podPromo.types.ts:46-47`):
  - READ = SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR, MARKETING_READER.
  - EDIT = READ minus MARKETING_READER.
- Short links (`S/modules/crm/marketing/shortLink.resolver.ts:10`): ADMIN = SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER.
- Drive (`M/pages/google-drive-page/roles.ts`):
  - DRIVE = SUPER_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR, AI_MANAGER.
  - MANAGE = SUPER_ADMIN, MARKETING_MANAGER, AI_MANAGER.
  - IMPORT = SUPER_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR.
- Video generation: VIDEO_GEN = SUPER_ADMIN, MARKETING_MANAGER, MARKETING_EDITOR, AI_MANAGER; MANAGERS = SUPER_ADMIN, MARKETING_MANAGER.
- Ads: MARKETING_REVIEW reviews (`S/modules/ads/ads.resolver.ts:11`).
- Analytics: READ includes MARKETING_READER (`S/modules/crm/marketing/analytics/marketingAnalytics.resolver.ts:8`).
- Agents: SUPER_ADMIN and MARKETING_MANAGER manage, everyone else reads (`M/pages/agents-page/copy.ts`).

---

## 1. banners

**Routes and sources**

- [ ] Routes `/studio/banners`, `/studio/banners/new` and `/studio/banners/:bannerId` (`M/App.tsx`); nav CREATE > Banners (`M/config/nav.ts`).
- [ ] UI: `M/pages/banners-page/**`, 24 files:
  - `BannersPage.tsx`, `bannerColumns.tsx`, `copy.ts`, `queries.ts`
  - `new/NewBannerPage.tsx`
  - `banner-form/{banner.form,banner.types,BannerLookFields,BannerResourceFields}.tsx`
  - `detail/{BannerDetailPage,BannerActions,BannerFacts,DesignJsonBlock,EditBannerDialog,PostBannerDialog}.tsx`
  - `assets/{AssetPickerDialog,AssetPickerField,AssetById}.tsx`
  - `pod/{PodTargetField,PodTargetCard,usePodTarget}`
- [ ] Code borrowed from other folders:
  - `M/pages/media-library-page/{queries,roles,copy,useConfirmedDelete}.ts`
  - `M/pages/pod-promos-page/banners/BannerThemeSelect.tsx` and `M/pages/pod-promos-page/copy.ts` (`BANNER_THEMES`, `BANNER_THEME_LABEL`)
  - `M/pages/pod-promos-page/promos/TrackingLink.tsx`
  - `M/pages/activity-page/RunsGuide.tsx`
  - `M/pages/social-accounts-page/publish/ComposerDialog.tsx` (social publishing, another part)
- [ ] Server: `S/modules/crm/marketing/podBanner/*` (schema, service, design validation, render).

**List** (`BannersPage.tsx`, `bannerColumns.tsx`)

- [ ] DuncitTable `marketing-pod-banners` over `podBannersTable`. Default sort is `created_at` desc. Search covers name and target title.
- [ ] Columns:
  - image thumb (56 px)
  - name
  - target (Duncit `PodTitleCell` → dashapp campaign or link title)
  - size (enum filter): Portrait 1080×1350, Square 1080×1080, Story 1080×1920, Landscape 1200×628, each with a usage hint (`copy.ts`)
  - engine (enum chip): TEMPLATE = primary, CUSTOM = info
  - created by name
  - created at (date)
- [ ] Clicking a row opens `/banners/:id`. The toolbar "New banner" button shows only for edit roles.
- [ ] `RunsGuide` intro: summary, 3 steps and tour anchors; can be dismissed.
- [ ] Empty state.

**Create** (`new/NewBannerPage.tsx`, `banner-form/*`)

- [ ] Read-only roles see a "not allowed" alert instead of the form.
- [ ] Target section (create only):
  - Duncit `PodTargetField`: a toggle between picking from a list and pasting a link, short link or id; a live lookup where only the latest request answers; `PodTargetCard` with photo, title, place, date and price.
  - **dashapp**: pick a campaign (`campaigns` ref) or paste a destination URL or short link, with a card preview of the target (title, image, destination). The pod-only fields are dropped.
- [ ] Look section (`BannerLookFields.tsx`):
  - size select with a hint per size (default PORTRAIT)
  - style `BannerThemeSelect` (`''` = auto; FESTIVE_BOLD, ELEGANT_SERIF, SPORT_NIGHT, PLAYFUL_PASTEL, CALM_WELLNESS)
  - headline ≤ 60
  - cta_text ≤ 18
  - name ≤ 80 (blank → server default)
- [ ] Resources section (`BannerResourceFields.tsx`), one `AssetPickerField` per slot:
  - background: kind BACKGROUND, max 1
  - photo: PHOTO or BACKGROUND, max 1
  - sticker: STICKER, max 1
  - logos: LOGO, max 3, with a "full" message
- [ ] zod rules (`banner.types.tsx`): target required on create; size enum; length limits name 80, headline 60, cta 18 (`BANNER_LIMITS`); logos ≤ 3. Defaults: size PORTRAIT, everything else blank.
- [ ] Submit label "Make". A server error shows above the form. On success: toast, then go to the detail page.

**Detail** (`detail/*`)

- [ ] Preview image at its own aspect ratio, max width 640.
- [ ] `BannerActions.tsx`:
  - Download.
  - Editors only:
    - **Post**: `PostBannerDialog`, which opens the social composer with `media_url` prefilled.
    - **Edit**: TEMPLATE only; `EditBannerDialog` with the same form in edit mode, labelled "Save and redraw", which redraws the image.
    - **Delete**: confirm, then go back to the list.
- [ ] `BannerFacts.tsx` shows:
  - target link
  - size
  - engine chip
  - theme (or "auto")
  - headline and CTA
  - resources used: `AssetById` thumbs, or "none" / "image unavailable"
  - tracking short link (copyable chip)
  - made by / made on
  - redrawn by / redrawn on, only when updated ≠ created
- [ ] `DesignJsonBlock.tsx` (CUSTOM only): an info alert and an accordion with pretty-printed `design_json`.

**Asset picker** (`assets/*`)

- [ ] `AssetPickerDialog`: search, a 4-column image grid, 24 per page with "Load more" (cap 100), kind fixed by slot, tick on selected items, and an "Open library" link.
- [ ] `AssetPickerField`: with max = 1 a pick replaces the current one; with max > 1 picks toggle. Each thumb can be removed. A "full" message shows at the limit.
- [ ] `AssetById`: thumb and name, or "image unavailable" for an archived or deleted asset.

**Server behaviour** (`S/modules/crm/marketing/podBanner/`)

- [ ] Queries:
  - `podBannersTable`: filters engine, size, target id, created_at; search name and target title.
  - `podBanner`.
  - `podBannerTarget`: resolves a pasted link, short link or id.
  - `podBannerCanvas(size)`: width, height, safe_margin, fonts by role (display, serif, sans, sans_bold), palettes per style.
- [ ] Mutations:
  - `createPodBanner`: TEMPLATE engine render.
  - `designPodBanner`: CUSTOM engine, from `design_json`.
  - `updatePodBanner`: TEMPLATE only, redraws.
  - `updatePodBannerDesign`: CUSTOM only.
  - `deletePodBanner`: hard-deletes the record and keeps the image file.
- [ ] `design_json` contract:
  - background `{color #RRGGBB, asset_id | photo, scrim {color, opacity}}`
  - at most 60 layers
  - layer kinds:
    - `text`: text, x, y, width, font, size 12–300, min_size, max_lines 1–12, color, align, upper, leading 0.8–2.5
    - `image`: source asset | photo | brand_logo | qr, asset_id, index, x, y, w, h, fit cover/contain, shape rect/round/circle, radius
    - `rect`: x, y, w, h, color, opacity, radius
    - `pill`: text, x, y, font, size, color, ink, radius, align, max_width
    - `wash`: y, h, color, from, to
  - JSON ≤ 100,000 characters; any text ≤ 400; strict validation with errors named by path.
- [ ] Asset rules: an asset must exist, be live (not archived) and be the right kind for its slot:
  - background = BACKGROUND
  - photo = PHOTO or BACKGROUND
  - logos = LOGO
  - sticker = STICKER
- [ ] Naming: a blank name becomes "<target title> · <Size>". On redraw a typed name is kept, but an old default name is replaced.
- [ ] Rendering is done on the server: a composite to JPEG at canvas size, stored per target. A tracking short link is made once and reused (`ensureTrackingLink`, which uses the links module).
- [ ] Audit: `created_by` and `updated_by` with names.
- [ ] Permissions: read = READ_ROLES; write = EDIT_ROLES.
- Dropped (Duncit only): pod target, pod picker, `pod_photo` / `venue_logo` / `host_logo` layer sources (generic `photo` / `brand_logo` replace them), `PodTitleCell`.

**MCP**

- Duncit tools:
  - `marketing_pod_banners_table`, `marketing_pod_banner`, `marketing_pod_banner_target`, `marketing_pod_banner_canvas`
  - `marketing_create_pod_banner`, `marketing_design_pod_banner`, `marketing_update_pod_banner`, `marketing_update_pod_banner_design`, `marketing_delete_pod_banner`
- [ ] dashapp must expose:
  - the generic `list/get/create/update/delete_record` on `banners`
  - `marketing_banner_canvas` (sizes, fonts, palettes)
  - `marketing_banner_design` (create or update a CUSTOM banner from design JSON, returning path-named errors)
  - `marketing_banner_redraw`
  - `marketing_banner_download_url`

**dashapp today: shallow**

What exists:

- `portal.json` module `banners`: name, size, style, headline, ctaText, background/photo/logo refs to `media`, image file, design longtext, campaign ref, status draft/ready/posted.
- Custom section `banners` → `portals/marketing/web/src/Banners.tsx` (354 lines): a card grid, a New/Edit dialog, Download and Delete. The image is drawn in the browser by `layout()`/canvas and uploaded.

Gaps:

- no table list (columns, filters, engine), no detail route, no facts or audit lines
- no server-side renderer, no CUSTOM design-JSON engine and validator, no canvas endpoint, no "redraw on edit" rule
- one logo instead of up to 3; no sticker slot; no asset-kind or archived checks
- no target picker or preview; no tracking short link; no "Post" hand-off to social publishing
- no default-name rule; no guide
- MCP has only the generic record tools

**Size**: 18 components, 24 files, 1,576 lines.

---

## 2. media-library

**Routes and sources**

- [ ] Route `/studio/media` with URL state `?folder=`, `?storage=` and `?selectedtab=` (`M/pages/media-library-page/useLibraryLocation.ts`).
- [ ] UI: `M/pages/media-library-page/**`, 31 files:
  - `MediaLibraryPage.tsx`, `MediaTable.tsx`, `mediaColumns.tsx`, `MediaDrawer.tsx`, `AssetPreview.tsx`, `CopyLinkButton.tsx`
  - `FolderBar.tsx`, `FolderTrail.tsx`, `FolderChips.tsx`, `LibraryDriveView.tsx`, `MoveFileDialog.tsx`
  - `MediaAssetDialog.tsx`, `MediaFolderDialog.tsx`
  - `media-asset-form/{media-asset.form,media-asset.types,MediaFileField,TagsField}.tsx`
  - `media-folder-form/*`
  - `useLibraryBrowse.ts`, `useConfirmedDelete.ts`, `driveFile.ts`, `roles.ts`, `copy.ts`, `queries.ts`
- [ ] Shared packages: `@duncit/media-picker` (device upload, crop, progress) and `M/pages/occasions-page/rhf-fields`.
- [ ] Server: `S/modules/crm/marketing/mediaAsset/*`.

**Screens**

- [ ] Kind tabs: all, logos, backgrounds, photos, stickers, videos, audio. Kept in `?selectedtab`.
- [ ] `FolderBar.tsx`:
  - a `FolderTrail` breadcrumb
  - a store filter (all / IMAGEKIT / VPS), hidden inside a Drive folder
  - "New folder" (editors, not inside a Drive folder)
  - "Edit folder"
  - "Delete folder": confirm, then go to the parent folder
  - `FolderChips` with file and folder counts, and a Drive chip
- [ ] `LibraryDriveView.tsx` for a Drive-linked folder:
  - a live Drive listing
  - "Add" opens the add dialog prefilled with the Drive link, name and kind
  - it shows the "reads as" or "share with" email, or a warning when Drive is not set up
  - depends on group 3
- [ ] `MediaTable.tsx`: `mediaAssetsTable` filtered by `folder_id` (ROOT for the top level), storage and kind. Search, default sort `created_at` desc, and a toolbar "Add file" button for editors.
- [ ] Columns (`mediaColumns.tsx`):
  - thumb (image, or a video/audio thumb)
  - name
  - kind chip: LOGO primary, BACKGROUND info, PHOTO success, STICKER warning, VIDEO secondary, AUDIO default
  - dimensions (images only)
  - size (`formatBytes`)
  - tags
  - source UPLOAD / LINK / DRIVE (enum filter)
  - store
  - added by
  - added on
- [ ] `MediaDrawer.tsx` (right side, 480 px):
  - header: name, kind chip, close button
  - `AssetPreview`: img; video with poster; audio controls
  - details: dimensions · bytes · MIME; store; tags as chips; source and `source_url`; added by and when
  - "Open file" and "Copy link" (`CopyLinkButton`: idle / copied / failed)
  - editors also get Edit, Move and Delete (with confirm)
- [ ] `media-asset-form` (`MediaAssetDialog.tsx`):
  - name: required, ≤ 80, filled from the URL (`nameFromUrl`)
  - kind: on edit, only kinds of the same family
  - storage: AUTO / IMAGEKIT / VPS (add only)
  - url (add only): an image upload, or `MediaFileField` taking an https link or an upload with a progress bar (video/audio)
  - tags: free-entry chips, ≤ 10 tags, each ≤ 30 characters, duplicates removed
  - a line saying "saved in <folder>" or "at top"
- [ ] `media-folder-form` (`MediaFolderDialog.tsx`):
  - name: required, ≤ 60, no "/"
  - source: LIBRARY / DRIVE (locked on edit)
  - LIBRARY → storage select
  - DRIVE → `drive_url`: required on add; left blank on edit, it keeps the current link
- [ ] `MoveFileDialog.tsx`: step through library folders only; "Move here" stays disabled while the folder is unchanged; calls `moveMediaAssets`.
- [ ] `RunsGuide` intro.

**Server behaviour** (`S/modules/crm/marketing/mediaAsset/`)

- [ ] Kinds: LOGO, BACKGROUND, PHOTO, STICKER, VIDEO, AUDIO.
- [ ] Images must be PNG, JPEG, WebP or GIF, ≤ 10 MB, 16–10,000 px on each side. SVG is refused.
- [ ] Every file, including one added by link, is copied into the media store (ImageKit ≤ 20 MB under AUTO, otherwise VPS). In dashapp this is the engine file store.
- [ ] Delete is a soft archive (`archived_at`); banners that use the file keep it.
- [ ] Folders:
  - name unique among its siblings
  - depth ≤ 6; ≤ 200 folders per parent
  - delete only when empty ("Move or remove … N files and M folders")
  - deleting a Drive folder only unlinks it
- [ ] Move takes 1–100 ids.
- [ ] Queries: `mediaAssetsTable` (filters kind, source, created_at; search name and tags), `mediaAsset`, `mediaLibraryBrowse`, `mediaFolder`, `mediaLibraryDriveFolder`, `mediaLibraryDriveStatus`.
- [ ] Mutations: `addMediaAsset`, `updateMediaAsset`, `moveMediaAssets`, `deleteMediaAsset`, `createMediaFolder`, `updateMediaFolder`, `deleteMediaFolder`.
- [ ] Permissions: read = READ_ROLES; write = EDIT_ROLES.

**MCP**

- Duncit tools:
  - `marketing_media_assets_table`, `marketing_media_asset`, `marketing_media_library_browse`, `marketing_media_folder`, `marketing_media_library_drive_folder`, `marketing_media_library_drive_status`
  - `marketing_add_media_asset`, `marketing_update_media_asset`, `marketing_move_media_assets`, `marketing_delete_media_asset`
  - `marketing_create_media_folder`, `marketing_update_media_folder`, `marketing_delete_media_folder`
- [ ] dashapp must expose:
  - generic record tools on `media` and on a new `media-folders` module
  - `marketing_media_browse` (folder → files and folders with counts)
  - `marketing_media_move` (ids, folder)
  - `marketing_media_import_url` (https link, kind, folder)

**dashapp today: shallow**

What exists:

- `media` module: name, kind (logo/background/photo/sticker/document), file (required), folder (free text), tags, altText.
- Rendered by the generic `ModuleSection` (table and `RecordDialog`).

Gaps:

- no folder entity, tree, breadcrumbs, counts or move
- no video or audio kinds; no previews; the engine file store has no video/audio MIME types and no Range streaming
- no import from an https link
- no checks for image size, dimensions or SVG
- no soft-archive semantics
- no drawer and no "Copy link"
- no kind tabs; no store or source columns
- no Drive-linked folders

**Size**: 19 components, 31 files, 2,153 lines.

---

## 3. google-drive

**Routes and sources**

- [ ] Route `/studio/google-drive` with tabs browse | accounts | insights | diagnostics, kept in the URL.
- [ ] UI: `M/pages/google-drive-page/**`, 28 files:
  - `GoogleDrivePage.tsx`, `IdentityBanner.tsx`, `roles.ts`, `copy.ts`, `queries.ts`
  - `accounts/{AccountsPanel,ConnectResult,accountColumns,useAccountActions}`
  - `browse/{BrowsePanel,BrowseToolbar,DriveTrail,FileDrawer,FilePermissions,FilePreview,ImportToLibraryButton,driveColumns,listing,useDriveListing}`
  - `insights/{InsightsPanel,StorageCard,insightColumns}`
  - `diagnostics/DiagnosticsPanel.tsx`
  - `share-form/{google-drive-share.form,google-drive-share.types}.tsx`
- [ ] Server: `S/modules/platform/googleDrive/*` (about 2,441 lines).

**Screens**

- [ ] Someone without read access sees an info alert.
- [ ] `IdentityBanner`, one of three states:
  - not set up: warning with a link to the Accounts tab
  - OAuth: success, "reads as <email>"
  - service account: info, "share with <email>"
- [ ] Accounts tab (`accounts/*`):
  - `ConnectResult` reads `?connected` / `?error` after the OAuth return and can be dismissed.
  - Hint text, plus a warning showing the `redirect_uri` when OAuth is not set up.
  - `ServiceAccountCard`: email, "in use" or "fallback", and "Use service account".
  - Accounts table columns:
    - email
    - state: failing (with `last_error`) / default / connected
    - connected_at
    - actions: Make default; Reconnect (with `login_hint`); Disconnect (confirm; the message differs when the account is the default)
  - "Connect" (manager, OAuth set up) runs `startGoogleDriveConnect` and redirects.
- [ ] Browse tab (`browse/*`):
  - Place select: My Drive / Shared with me / Everything / each Shared Drive.
  - Search over names and contents (≤ 200 characters, submit button).
  - Kind chips: All, VIDEO, IMAGE, AUDIO, PDF, DOCUMENT, FOLDER.
  - `DriveTrail` breadcrumb. Folders open in place.
  - Pages of 100 with "Load more" (`next_page_token`). An alert shows when the listing is incomplete.
  - Columns: name with thumb, kind chip, size, owners, modified.
- [ ] `FileDrawer.tsx` (520 px):
  - `FilePreview` (video, audio or image)
  - Open in Drive; Download (signed link valid for a few hours)
  - `ImportToLibraryButton`: import role, kinds VIDEO/IMAGE/AUDIO, shows the outcome per file
  - facts: size, dimensions, MIME, owner, created, modified
- [ ] `FilePermissions.tsx`:
  - each permission shows name, email or domain, type and a role label
  - remove (never the owner; confirm)
  - the share form shows when the user is a manager and `can_share` is true
- [ ] Share form (`share-form/*`):
  - type: USER / GROUP / DOMAIN / ANYONE
  - role: READER / COMMENTER / WRITER (ANYONE + WRITER is refused)
  - email: required for USER and GROUP, ≤ 254
  - domain: a hostname for DOMAIN, ≤ 253
  - notify switch (default on)
  - message ≤ 1,000, only when notify is on
- [ ] Insights tab (`insights/*`):
  - `StorageCard`: who, a usage/limit bar that turns red at ≥ 90% (or "unlimited"), Drive bytes and trash bytes.
  - Scan form (optional folder link or id):
    - `googleDriveMediaStats`: files, total_bytes, folders_scanned, truncated/incomplete, and a table by kind
    - `googleDriveDuplicates`: groups by md5 + size, with count, size of each, wasted bytes and file links
- [ ] Diagnostics tab (`diagnostics/DiagnosticsPanel.tsx`):
  - re-run button; "as <source/email> at <time>"
  - checks oauth_client, service_account, accounts, scope, identity, reach, token, drive_api and listing
  - each check is PASS / WARN / FAIL / SKIPPED, with detail and fix

**Server behaviour** (`S/modules/platform/googleDrive/`)

- [ ] Queries:
  - `googleDriveAccounts`, `googleDriveMyDrive`, `googleDriveSharedWithMe`, `googleDriveFolderTree`
  - `googleDriveMediaStats`, `googleDriveDuplicates(max_groups)`, `googleDriveStorage`
  - `googleDriveDiagnostics`, `googleDriveStatus`, `googleDriveSearch`
  - `googleDriveFile`, `googleDrivePermissions`, `googleSharedDrives`
- [ ] Mutations:
  - `startGoogleDriveConnect`
  - `setGoogleDriveDefaultAccount` (including SERVICE_ACCOUNT)
  - `disconnectGoogleDriveAccount` (revokes access at Google)
  - `uploadGoogleDriveFile` (from an https link, chunked)
  - `importGoogleDriveFilesToMediaLibrary` (files, library folder, kind, storage)
  - `createGoogleDriveFolder`, `renameGoogleDriveFile`, `moveGoogleDriveFile`, `copyGoogleDriveFile`
  - `shareGoogleDriveFile`, `removeGoogleDrivePermission` (never the owner)
  - `trashGoogleDriveFile` (kept 30 days), `restoreGoogleDriveFile`
- [ ] Identity: several connected OAuth accounts with a default, and a service-account fallback. A failing account records `last_error`.
- [ ] Permissions: DRIVE (read), MANAGE (connect, share, trash, default account), IMPORT (import into the library).

**MCP**

- Duncit tools: `marketing_google_drive_*`, one per field above.
  - Need `mcp_confirm` (`MCP/catalog/risk.ts:328-335`): `share`, `trash`, `move`, `set_default_account`, `disconnect_account`.
- [ ] dashapp must expose these read and write tools. Writes that move, share or delete content must require a reason and confirmation:
  - `marketing_drive_accounts`, `marketing_drive_list` (place, folder, page token), `marketing_drive_search`, `marketing_drive_file`, `marketing_drive_permissions`
  - `marketing_drive_storage`, `marketing_drive_media_stats`, `marketing_drive_duplicates`, `marketing_drive_diagnostics`
  - `marketing_drive_upload_url`, `marketing_drive_import_to_library`, `marketing_drive_create_folder`, `marketing_drive_rename`, `marketing_drive_move`, `marketing_drive_copy`
  - `marketing_drive_share`, `marketing_drive_unshare`, `marketing_drive_trash`, `marketing_drive_restore`
  - `marketing_drive_set_default_account`, `marketing_drive_disconnect`

**dashapp today: missing**

- [ ] Design decision first. dashapp keeps provider keys only in the Integrations portal (`portals/integrations/server/src/{oauth,providers,vault}.rs`; providers today: email, WhatsApp, SMS, calls, social, maps), and portals never call each other.
  - Option 1: add a `google-drive` OAuth provider to `portals/integrations/providers.json`, plus a Drive proxy that marketing reaches by request/reply over RabbitMQ (needs the shared "bus request/reply" engine helper).
  - Option 2: document an exception that lets the marketing extension hold Drive tokens.

**Size**: 19 components, 28 files, 1,821 lines.

---

## 4. video-generation

**Routes and sources**

- [ ] Routes `/create/video-generation` and `/create/video-generation/:projectId` (`VIDEO_GENERATION_PATH` in `M/lib/routes.ts`); nav CREATE > Video Generation. Public watch page at `/watch/:token` (server watch router).
- [ ] UI: `M/pages/video-generation/**`, 22 files:
  - `index.tsx`, `VideosTable.tsx`, `useVideoSetup.ts`, `useVideoAction.ts`, `copy.ts`, `queries.ts`
  - `status/{StatusCard,browserGpu}`
  - `setup/{SetupGuide,ModelList,bridge}`
  - `project/index.tsx`
  - `think/{ThinkTab,ScoreCard}`
  - `clips/{ClipsTab,ClipCard,useClips}`
  - `edit/{EditTab,EmbeddedStudio}`
  - `final/{FinalTab,ShareCard,InsightsPanel}`
- [ ] Forms: `M/forms/video-brief/*`, `M/forms/video-scenes/*`, `M/forms/video-share/*` (9 files, 380 lines).
- [ ] Server: `S/modules/ai/videoGen/*` (about 3,701 lines):
  - schema and service
  - bridge router: `/sync`, `/unpair`, `/jobs/:id/progress|upload|complete|fail`
  - watch router
  - `budget.ts`, `retention.ts`, `toReel.ts`, `workflow.build.ts`, `profile.seed`

**List page** (`index.tsx`)

- [ ] `PageHeader` with "New video", which opens the `VideoBriefForm` dialog. `RunsGuide` with 4 steps.
- [ ] `StatusCard.tsx`:
  - device name; a ready / locked chip
  - gate reasons: NO_DEVICE, BRIDGE_OFFLINE, BRIDGE_OUTDATED, COMFY_NOT_DETECTED, NO_COMPATIBLE_GPU, LOW_VRAM
  - facts: GPU, VRAM free/total, CPU cores, RAM, compute tier LOW/MEDIUM/HIGH, ComfyUI URL and version, bridge online status and version, ComfyUI queue
  - a browser GPU hint (WebGL, `browserGpu.ts`)
  - "Remove device" (confirm)
- [ ] `SetupGuide.tsx`, shown while the device is not ready:
  - steps: download ComfyUI, download Node, run the bridge
  - "Pair" (`startVideoGenPairing`; the code is valid 10 minutes)
  - a copyable bridge command: `npx --yes <origin>/gpu-bridge/<bridge>.tgz start --code X --server <api>`
- [ ] `ModelList.tsx`, one row per model:
  - chips: off / too big / recommended / installed / missing
  - sound; notes; download size in GB; maximum clip length; licence link
  - missing files, each with its folder and a "get" link
  - custom nodes
  - "Test", which calibrates the model
- [ ] `VideosTable.tsx` (client-side table): name, platform, scenes, score, updated, and open / delete actions. Search covers name, idea and created_by.
- [ ] The setup is polled every 5 s.

**Project page** (`project/index.tsx`)

- [ ] `BackHeader` with "Edit brief". `StatusCard` and `SetupGuide` sit above the tabs think | clips | edit | final (URL param `selectedtab_video`). The plan is polled every 2.5 s while PLANNING.
- [ ] Think tab (`think/*`):
  - "Deep Think" run, and "Run again" (confirm)
  - the idea text, planning progress, the error when planning failed
  - plan summary: hook; caption and hashtags (copy buttons); CTA; pacing SLOW/MEDIUM/FAST; music mood
  - `ScoreCard`: the total, plus parts HOOK, CLARITY, VISUALS, CTA, PLATFORM_FIT and RENDERABLE, each with a reason and a bar
  - `VideoScenesForm` (≤ 12 scenes):
    - `visual_prompt`: required, ≤ 900
    - negative prompt ≤ 900
    - `on_screen_text` ≤ 90
    - seconds 2–8 (a new scene defaults to 4)
- [ ] Clips tab (`clips/*`):
  - quality DRAFT / FINAL
  - model select: only models that are enabled, fit the device and are installed; recommended first
  - estimates per scene: size, duration, ETA, and notes CLIP_SHORTENED / LOW_RAM / TILED_DECODE
  - generate all, or one scene (confirm shows the total time)
  - `ClipCard`:
    - status QUEUED, RUNNING, UPLOADING, READY, FAILED, CANCELLED
    - phase WAITING_MEMORY, QUEUED, LOADING, SAMPLING, DECODING, SAVING, UPLOADING
    - step x/y; jobs queued ahead; a live preview frame (polled); a progress bar
    - a note when the device had to "step down" to a smaller size
    - READY: render time and GPU, pick / picked, download
    - cancel (while open); retry (when failed or cancelled)
  - clips are polled every 2 s while any clip is open
  - the clip used for a scene is the picked one, otherwise the newest READY
- [ ] Edit tab (`edit/*`):
  - "Build reel" / "Rebuild reel" (confirm) runs `buildVideoGenReel`. It lays the clips on a Reel Studio timeline with captions, logo, a name strip and a closing card.
  - "Open in studio"; an embedded Reel Studio (`EmbeddedStudio.tsx`). Reel Studio belongs to another part.
- [ ] Final tab (`final/*`):
  - reel exports (READY, with `download_url`), each with Download and Share (`createVideoGenShare` starts PRIVATE)
  - `ShareCard.tsx`:
    - public switch: PUBLIC at once for a manager; otherwise "awaiting approval" in Approvals
    - copy the watch link and the short link; download
    - edit the share (`video-share` form): title required ≤ 100; description ≤ 500; cta_label ≤ 60; cta_url https ≤ 500
    - link stats link → `/short-links/:id`; remove (confirm)
  - `InsightsPanel.tsx`, polled every 15 s: views, known viewers, link clicks, CTA clicks, average watch time, engagement %, completion %, retention at 25 / 50 / 75 / 100%
  - `GenerationStats`: model, GPU, total render time, score
- [ ] Brief form (`M/forms/video-brief/*`):
  - name: required, ≤ 80
  - idea: 10–2,000
  - audience ≤ 300
  - platform REELS / SHORTS / LINKEDIN
  - aspect PORTRAIT / SQUARE / LANDSCAPE
  - length 6–90 s (default 24)
  - tone ≤ 120
  - cta_label ≤ 60
  - cta_url https, ≤ 500

**Server behaviour** (`S/modules/ai/videoGen/`)

- [ ] Device pairing:
  - a pairing code valid 10 minutes
  - the bridge calls `/sync` (heartbeat with GPU, VRAM, RAM, ComfyUI and queue), then `/unpair`
  - jobs report back through `/jobs/:id/progress|upload|complete|fail`
- [ ] Gate reasons and compute tier come from the device profile. `budget.ts` works out size, frames and steps from VRAM and RAM.
- [ ] Deep Think:
  - a reasoning-model plan, then a second reviewer call that scores it
  - score weights: HOOK 25, CLARITY 15, VISUALS 20, CTA 15, PLATFORM_FIT 10, RENDERABLE 15
  - a plan older than `PLAN_STALE_MS` (6 min) counts as interrupted
- [ ] Jobs move QUEUED → RUNNING → UPLOADING → READY, or FAILED / CANCELLED. Users can cancel, retry and pick a take. `calibrateVideoGen` tests a model. `updateVideoGenModel` is for managers only.
- [ ] `toReel.ts` builds the reel timeline. `workflow.build.ts` builds the ComfyUI workflow. `retention.ts` computes watch retention.
- [ ] Shares:
  - PRIVATE / PUBLIC
  - a public request from a non-manager opens an approval run (`approval_run_id`)
  - each share gets a short link
  - the public watch page records views and watch progress (`watchVideo`, `startWatchVideo`, `recordWatchVideo`)
- [ ] Queries: `videoGenSetup`, `videoGenProjects`, `videoGenProject`, `videoGenJobs`, `videoGenJob`, `videoGenEstimate`, `videoGenShares`, `watchVideo`.
- [ ] Mutations:
  - `startVideoGenPairing`, `removeVideoGenDevice`
  - `createVideoGenProject`, `updateVideoGenProject`, `deleteVideoGenProject`
  - `planVideoGen`, `saveVideoGenScenes`
  - `generateVideoGenClips`, `calibrateVideoGen`, `cancelVideoGenJob`, `retryVideoGenJob`, `pickVideoGenTake`
  - `buildVideoGenReel`, `updateVideoGenModel`
  - `createVideoGenShare`, `updateVideoGenShare`, `setVideoGenShareVisibility`, `deleteVideoGenShare`
  - `startWatchVideo`, `recordWatchVideo`

**MCP**

- Duncit tools: `marketing_video_gen_*`, one per field.
  - Need confirm (`MCP/catalog/risk.ts:319-324`): plan, generate_clips, calibrate, build_reel, update_model, set_share_visibility.
  - Never exposed (`MCP/catalog/denylist.ts:186-190`): `startVideoGenPairing`, `watchVideo`, `startWatchVideo`, `recordWatchVideo`.
- [ ] dashapp must expose:
  - `marketing_video_setup`
  - `marketing_video_projects`, `marketing_video_project`
  - `marketing_video_create`, `marketing_video_update`, `marketing_video_delete`
  - `marketing_video_plan` (confirm)
  - `marketing_video_save_scenes`
  - `marketing_video_estimate`
  - `marketing_video_generate` (confirm)
  - `marketing_video_jobs`, `marketing_video_cancel_job`, `marketing_video_retry_job`, `marketing_video_pick_take`
  - `marketing_video_build_reel` (confirm)
  - `marketing_video_models`, `marketing_video_update_model` (manager, confirm)
  - `marketing_video_shares`, `marketing_video_share_create`, `marketing_video_share_update`, `marketing_video_share_visibility` (confirm), `marketing_video_share_delete`
  - `marketing_video_insights`

**dashapp today: missing**

- [ ] Nothing exists: no modules, bridge routes, public watch route, AI plan call or approval hook.
- [ ] The Claude/AI key lives in the AI or Integrations portal, so the plan call must be an event or a bus request/reply, not a direct call.

**Size**: 21 components, 31 files, 2,548 lines (with the forms).

---

## 5. short-links

**Routes and sources**

- [ ] Routes `/short-links` and `/short-links/:linkId` (`M/App.tsx`). `ShortLinkDetailPage` also serves `/external-links/:linkId`.
- [ ] UI: `M/pages/short-links-page/**`, 37 files:
  - `ShortLinksPage.tsx`, `columns.tsx`, `CopyableUrl.tsx`, `CreateShortLinkDialog.tsx`, `EditShortLinkDialog.tsx`, `ShortLinkDetailPage.tsx`, `queries.ts`
  - `link-list/{LinkList,variants}`
  - `short-link-form/{short-link.form,short-link.types,ShortLinkUtmFields,CustomPathField,LinkPreviewSection,LinkPreviewCard,short-link-destination,short-link-meta,short-link-path,useCustomPathCheck,useDestinationMeta}`
  - `detail/{ShortLinkSummary,DetailActions,StatsRange,ClicksOverTime,daily-series,BreakdownGrid,BreakdownCard,FunnelCard,funnel-steps,ClickTables,clickColumns,journeyColumns,JourneyTimelineDialog,ExternalLinkNote}`
- [ ] Server: `S/modules/crm/marketing/`:
  - `shortLink.{schema,resolver,service,codes,customCode,destination,meta,preview,crawler,router,analytics,options,model}.ts`
  - `shortLinkClick.{model,service}.ts`, `shortLinkJourney.service.ts`

**List** (`link-list/LinkList.tsx`, `columns.tsx`, `variants.ts`)

- [ ] DuncitTable over `shortLinksTable`, default sort `created_at` desc, with a "New" button.
  - The ALL variant shows every link.
  - The EXTERNAL variant pins the filter `is_external is_true` and adds a destination-host column.
- [ ] Columns:
  - link: label in bold, and `/code` in mono
  - destination host (external variant only)
  - "Created for" source (enum; options from the server)
  - medium (enum)
  - campaign (enum; names from `shortLinkCampaigns`)
  - clicks; last click
  - status Active / Retired
  - created
  - actions: view, delete
- [ ] Delete goes through a `ConfirmDialog` that shows the server error inline.

**Create and edit form** (`short-link-form/*`, `CreateShortLinkDialog.tsx`, `EditShortLinkDialog.tsx`)

- [ ] label: required, 3–120.
- [ ] destination: required.
  - First-party destinations are the org's own hosts plus `play.google.com` and `apps.apple.com`.
  - External destinations must be public https, with no credentials; not our own hosts or the app stores; no localhost, IP addresses or reserved suffixes (`short-link-destination.ts`).
- [ ] source: required; `source_other` is required when the source is OTHER.
- [ ] medium: required; `medium_other` is required when the medium is OTHER.
- [ ] Options come from `shortLinkOptions` (value, label, utm_value, requires_text).
- [ ] campaign: optional, with a "none" option (`shortLinkCampaigns`, kinds SHARE | EMAIL).
- [ ] Custom path (`CustomPathField`, `useCustomPathCheck`, create only):
  - 3–40 characters, lowercase URL slug
  - a live server check, debounced 400 ms (`shortLinkCodeCheck`)
  - problems INVALID / RESERVED / TAKEN; "available → <url>"
- [ ] Link preview (`LinkPreviewSection`, `useDestinationMeta`): live destination metadata (600 ms debounce) shown as a card with site, title, description and image.
- [ ] Override switch:
  - prefilled from the live metadata
  - title required ≤ 120; description ≤ 300; image https (upload to `/short-links`)
  - changing the destination clears the override and shows an alert
- [ ] Edit dialog: no UTM fields; destination locked when `share_target` is set; only label, destination and metadata are sent (`updateShortLink`).
- [ ] Submit is disabled while the form is invalid or the path has a problem. Create goes to the detail page.

**Detail** (`ShortLinkDetailPage.tsx`, `detail/*`)

- [ ] Back goes to the matching list (short or external). Actions (`DetailActions`):
  - Edit
  - Erase click data: confirm; reports the number erased
  - Retire / Reactivate (`setShortLinkActive`)
- [ ] `ExternalLinkNote` shows for an external link.
- [ ] Period select (`StatsRange`): all time (default), 7, 30, 90 days.
- [ ] `ShortLinkSummary`:
  - stats: total clicks, unique visitors, countries, last click, privacy-minimised count
  - copy `short_url`; copy `tagged_url`
  - `utm_source` / `utm_medium` / `utm_campaign`
  - status, first click, created
  - QR image (`shortLinkQr`, a PNG data URL) and a `/code` chip
- [ ] `ClicksOverTime`: a 30-day bar chart. Missing days are filled with zero (UTC). Axis ticks use the ladder 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10 (`daily-series.ts`).
- [ ] `BreakdownGrid` / `BreakdownCard`: 7 cards with bars relative to the top value: came from (platform), referrer, country, city, device, OS, browser.
- [ ] `FunnelCard` (`funnel-steps.ts`, first-party links only):
  - steps CLICKED, LANDED, SIGNED_UP, SURVEY_DONE, VIEWED_ITEM (Duncit VIEWED_POD), CHECKOUT_STARTED, PAID
  - share relative to the first step; drop from the previous step; conversion %; revenue in the org currency (Duncit INR)
- [ ] Journeys table (`journeyColumns.tsx`, first-party only):
  - columns: clicked; who (name/email, or "not signed in"); furthest step (enum chip); paid (amount, "N payments"); came from; location
  - a row opens `JourneyTimelineDialog`: an info grid, a payment list, the step timeline, and a "never reported back" note
- [ ] Every-click table (`clickColumns.tsx`):
  - columns: when; came from and referrer host; location (city, region, country); device MOBILE/TABLET/DESKTOP/BOT/UNKNOWN with OS · browser; OS (hidden); browser (hidden); privacy signal chip
  - filters on platform, country, OS and browser

**Server behaviour**

- [ ] Codes (`shortLink.codes.ts`):
  - a generated code is 8 base62 characters with at least one digit and one capital (`SHORT_CODE_PATTERN`), shuffled with a CSPRNG
  - a custom code is 3–40 characters, lowercase words and digits, not reserved (`shortLink.customCode.ts`)
  - `isLinkCode` gates every lookup
- [ ] Tagged destination (`buildDestination`):
  - parameters already in the URL win
  - UTM tags come from the options' `utm_value`
  - adds a click id marker (`dlc`), a code marker (`dl`) and a share flag
  - `utmSlug` lowercases and collapses runs of other characters
- [ ] Redirect (`shortLink.router.ts`):
  - refuses paths that are not code-shaped before touching the database
  - preview crawlers get a card (`shortLink.crawler.ts`): a list of unfurler user-agent tokens; the card is built live from the current destination and override; `no-cache`; nothing is counted
  - people get a **302, never a 301**
  - the original referrer is forwarded as `dr`
  - the click is recorded after the response and not awaited
- [ ] Landing visit report `GET /v` (public, wildcard CORS):
  - `dlc` stamps LANDED on that click
  - `dl` alone mints a click from the landing page (the redirect was skipped)
  - unknown markers record nothing
- [ ] Consent:
  - GPC is read first, then DNT, then the marketing consent cookie (redirect) or `?c=1` (landing)
  - with a signal, the click is minimised: counted, but nothing that could single the visitor out is kept (`shortLinkClick.service.ts`)
- [ ] Click facts (`shortLink.analytics.ts`):
  - IP hashed with the server-held salt
  - offline geo lookup
  - user-agent parsing, with Edge, Chrome and Safari tested in order; bot regex
  - platform from the referrer host and the in-app browser token
- [ ] Stats (`shortLinkClick.service.ts` `stats(days)`): totals, unique visitors (`ip_hash` set), countries, minimised count, breakdowns, daily series. `days <= 0` means all time.
- [ ] Journeys (`shortLinkJourney.service.ts`):
  - `recordStep` is idempotent (the first time is kept); it returns whether the click exists
  - `attributePayment`: last touch within 30 days
  - `funnel`, `journeys` (table) and `journey` (timeline)
- [ ] Meta preview (`shortLink.meta.ts`, `shortLink.preview.ts`): reads the destination's OG and title tags safely.
- [ ] QR: `shortLinkQr` returns a PNG data URL.
- [ ] Erase (`eraseShortLinkClicks`) removes every stored click and keeps the lifetime counter. Each link keeps `click_count`, `first_clicked_at` and `last_clicked_at`.
- [ ] Queries:
  - `shortLinkCampaigns`, `shortLinkOptions`, `shortLinksTable`, `shortLink`, `shortLinkDestinationMeta`, `shortLinkCodeCheck`
  - `shortLinkLive`, `shortLinkQr`, `shortLinkStats`, `shortLinkClicks`, `shortLinkFunnel`, `shortLinkJourneys`
- [ ] Mutations: `createShortLink`, `updateShortLink`, `setShortLinkActive`, `deleteShortLink`, `eraseShortLinkClicks`, `recordShortLinkJourney`.
- [ ] Permissions: ADMIN roles only. In dashapp: managers write, members read.
- Dropped (Duncit only):
  - member share links for pods, clubs, venues, hosts, profiles, referrals and food menus (`shortLink.share.ts`, `shareLink` mutation)
  - the website 404 handshake (`shortLinkLive`); dashapp serves `/r/:org/:code` itself
  - `VIEWED_POD`, which becomes `VIEWED_ITEM`
  - INR, which becomes the org currency
  - payments, signups and surveys: these arrive as RabbitMQ events from the portals that own them, never as direct calls

**MCP**

- Duncit tools:
  - `marketing_short_link_campaigns`, `marketing_short_link_options`, `marketing_short_links_table`, `marketing_short_link`
  - `marketing_short_link_destination_meta`, `marketing_short_link_code_check`, `marketing_short_link_live`, `marketing_short_link_qr`
  - `marketing_short_link_stats`, `marketing_short_link_clicks`, `marketing_short_link_funnel`, `marketing_short_link_journeys`
  - `marketing_create_short_link`, `marketing_update_short_link`, `marketing_set_short_link_active`, `marketing_delete_short_link`
  - `marketing_erase_short_link_clicks`, `marketing_record_short_link_journey`, `marketing_share_link`
  - Curated docs: `MCP/catalog/docs/short-links.docs.ts`.
- [ ] dashapp must expose:
  - generic record tools on `links`
  - `marketing_link_create` (runs the server rules: code, classification, tagging)
  - `marketing_link_check_code`, `marketing_link_destination_meta`, `marketing_link_qr`
  - `marketing_link_stats` (days), `marketing_link_clicks` (paged, filters), `marketing_link_funnel`, `marketing_link_journeys`, `marketing_link_journey`
  - `marketing_link_set_active`, `marketing_link_erase_clicks` (confirm)
  - `marketing_link_options`

**dashapp today: shallow**

What exists:

- `links` module: label, code, destination, kind short/external, channel (20 options), channelOther, medium (21 options), mediumOther, campaign ref, utmSource/Medium/Campaign, previewTitle/Description/Image, active, clicks, firstClickAt, lastClickAt.
- `web/src/Links.tsx` (348 lines):
  - tabs Short / External / Privacy
  - a plain MUI table: search only, fixed 100 rows, no column filters, sort, paging, export or delete
  - `NewLinkDialog`
  - `LinkDetailView`: period select, 5 stats, a daily `TrendChart`, 7 breakdown tables, Retire/Reactivate, Erase
- Server:
  - `api_links.rs`: `/links/new`, `/links/check`, `/links/:id/stats`, `/links/:id/erase`, policy routes
  - `links.rs`: codes, UTM, classification, user-agent, platform, consent, stats
  - `api_public.rs` `/r/:org/:code`: redirect with a crawler card, salted IP hash, GPC/DNT

Gaps:

- the list is not a full data table; it has no delete action
- no campaign picker in the form; the form does not do a live custom-path check (the `/check` route exists), a live destination-metadata preview or a metadata override with prefill
- no edit dialog: label, destination and metadata cannot be edited through the UI rules
- the detail page has no copy for short or tagged URLs, no QR, no UTM facts, no first click or created date
- no funnel, no journeys table or timeline, no every-click table
- no `/v` landing report, no journey steps, no payment attribution (needs events from the owning portals)
- no destination-metadata or QR endpoints; no "nice ticks" daily chart (TrendChart is enough)
- no link-specific MCP tools

**Size**: 25 components, 37 files, 3,662 lines.

---

## 6. external-links-privacy

**Routes and sources**

- [ ] Route `/external-links` with tabs `links` and `privacy` (`useTabParam`), plus `/external-links/:linkId`, which reuses the detail page from group 5.
- [ ] UI: `M/pages/external-links-page/**`, 11 files:
  - `ExternalLinksPage.tsx`, `ExternalLinksTab.tsx` (`LinkList variant="EXTERNAL"`)
  - `link-privacy-form/{link-privacy.form,link-privacy.types,index}.tsx`
  - `privacy/{LinkPrivacyTab,PrivacyFacts,PrivacyActions,PrivacyNotice}.tsx`
  - `queries.ts`
- [ ] Server: `S/modules/crm/marketing/shortLinkPolicy.model.ts`, `shortLinkPolicy.service.ts`, `shortLink.retention.ts`.

**Privacy tab**

- [ ] Form (`link-privacy.types.tsx`):
  - `retention_days`: required, a whole number, 30–1,095; hint "min–max"; server default 395 (13 months)
  - `honour_consent_signals`: switch with help text
  - `blocked_domains`: multiline, one per line, no spaces inside a line
  - mode onChange; Save is disabled unless the form is valid **and** changed
  - the form is keyed on `updated_at`, so a refetch rebuilds it
  - toast on save; an inline error on failure
- [ ] `PrivacyFacts`, a 3-column grid:
  - clicks stored
  - past retention
  - minimised on request
  - deleted below (the retention cutoff date)
  - last sweep: "<when> · <count>", or "not run yet"
  - salt last rotated
- [ ] `PrivacyActions`:
  - "Rotate salt": confirm with title, body and confirm label; success toast
  - "Purge now": colour error; the hint shows the count past retention; confirm; the toast shows the count removed
  - errors appear inside the confirm dialog; after either action the policy is refetched
- [ ] `PrivacyNotice`: "What a click records", with one row each for when, platform, device, geo and IP hash, each with why it is kept, plus the legal-basis paragraph.

**Server behaviour**

- [ ] One policy document per org, created on first read. It is cached 60 s on the redirect path.
- [ ] `cleanDomains`: reduce each entry to a host (from a URL, a `www.` prefix or a bare host), drop entries with no host, remove duplicates, sort. A blocked domain also blocks its subdomains.
- [ ] The view counts:
  - `clicks_stored`
  - `clicks_beyond_retention`
  - `consent_minimised`, using `$in` over the stored signal values
  - `retention_cutoff`
- [ ] The salt is never returned. Rotating it makes every old hash unlinkable, so unique-visitor counts split at the rotation.
- [ ] `purge` deletes clicks older than the cutoff and records `last_purge_at` and `last_purged_count`.
- [ ] Daily retention sweep (`shortLink.retention.ts`): first run 10 minutes after boot, then every 24 h as a cluster job. It deliberately does not use a TTL index, because the window is configurable.
- [ ] Queries and mutations: `shortLinkPolicy`, `updateShortLinkPolicy`, `rotateShortLinkIpSalt`, `purgeShortLinkClicks`.

**MCP**

- Duncit tools: `marketing_short_link_policy`, `marketing_update_short_link_policy`, `marketing_rotate_short_link_ip_salt`, `marketing_purge_short_link_clicks`.
- [ ] dashapp must expose:
  - `marketing_link_policy`
  - `marketing_link_policy_update`
  - `marketing_link_policy_rotate_salt` (confirm)
  - `marketing_link_policy_sweep` (confirm)

**dashapp today: shallow (close)**

What exists:

- `Links.tsx` `Privacy()`: 4 stats (stored, past retention, minimised, salt rotated) and a form with retention, consent, blocked domains and dashapp's own "Own domains".
- Buttons "Run retention sweep now" and "Rotate address salt" (no confirm).
- `api_links.rs`: GET/PUT `/links/policy`, `/policy/sweep`, `/policy/rotate`. `jobs.rs` `sweep_clicks` runs daily.

Gaps:

- no confirm dialogs for rotate or purge
- no "last sweep" time and count; no retention-cutoff date
- the purge hint does not show the count
- no "What a click records" notice
- Save is not disabled when the form is unchanged
- no MCP tools

**Size**: 8 components, 11 files, 665 lines.

---

## 7. app-notifications

**Routes and sources**

- [ ] Not routed on its own. It is the "Earlier" tab of `/campaigns/app/notifications` (`M/pages/campaigns/registry.tsx`, `CHANNEL_SCREENS.NOTIFICATION.Earlier`). The old route `/notifications` redirects there. The campaigns part belongs to another agent.
- [ ] UI: `M/pages/notifications-page/**`, 14 files:
  - `NotificationsPage.tsx`, `helpers.tsx`, `queries.ts`
  - `notification/notification.form.ts`
  - `NotificationFormDialog/{NotificationFormDialog,AudienceTargetFields}.tsx`
  - `NotificationsTable/{NotificationsTable,cells}.tsx`
- [ ] Server: `S/modules/engagement/notification/*`:
  - `notification.{resolver,schema,service,model,push,inbox,stream,events,validator}.ts`
  - `social-notify.ts`

**List** (`NotificationsTable/*`)

- [ ] DuncitTable `marketing-notifications` over `notificationsTable`. Default sort `created_at` desc. Search covers title and body. Empty text "No notifications yet".
- [ ] Columns:
  - title in bold, with "→ link_url" below
  - body (caption, 280 px)
  - audience (enum, `ScopeChip` with an icon; GLOBAL shown as primary)
  - delivered (success chip)
  - failed (warning chip when > 0)
  - sent (`d MMM yyyy, HH:mm`)
  - hidden columns: location (enum), zone, silent (boolean)
  - actions: delete (confirm "Delete notification "<title>"?")
- [ ] Toolbar "New Notification". A snackbar shows "Sent · delivered N · failed M".

**Send dialog** (`NotificationFormDialog/*`, `notification/notification.form.ts`)

- [ ] title: required, 3–120.
- [ ] body: required, 5–1,000, multiline.
- [ ] image: `MediaPickerField` (device upload or Pexels), folder `/notifications`.
- [ ] link_url: optional; may be an in-app path.
- [ ] silent switch: in-app only, no push.
- [ ] audience scope:
  - Duncit scopes: GLOBAL, LOCATION, ZONE, USER, AUDIENCE_LIST
  - **dashapp** scopes: everyone, specific contacts, saved audience
  - changing the scope clears every target field
- [ ] Reach alert (`reachOf`):
  - everyone → total users
  - specific contacts → the number picked
  - audience → the list's `member_count`
  - a warning when it reaches nobody
- [ ] Target fields: an audience-list select showing "name · count", with "Membership is recomputed when you send". A multi-select of users or contacts.
- [ ] `superRefine` rules: a list is required for AUDIENCE_LIST; at least one user for USER; no users allowed for any other scope.
- [ ] Button "Send now" / "Sending…".

**Server behaviour**

- [ ] `createNotification` validates the scope:
  - LOCATION needs `location_id`
  - ZONE needs location and zone
  - USER needs `target_user_ids`
  - AUDIENCE_LIST needs `audience_list_id`
- [ ] The recipients are resolved when it is sent. The audience list is recomputed live (`audienceListService.memberIds`).
- [ ] It is stored in each recipient's in-app inbox. A GLOBAL notification goes to everyone's inbox.
- [ ] Push fan-out goes to browsers (web-push, VAPID) and phones (Expo, in chunks of 100). The delivered and failed counts are tallied and stored. A silent notification skips push.
- [ ] `deleteNotification` removes it. Roles: ADMIN_WRITE.
- [ ] Member side (out of scope here, but the data is shared): `myNotifications`, `myUnreadNotificationCount`, `markNotificationRead`, `markAllNotificationsRead`, plus push subscription and token registration.
- Dropped (Duncit only): LOCATION and ZONE scopes (Duncit cities and zones). Use a saved audience filtered by city instead.

**MCP**

- Duncit tools (category `account`): `account_notifications_table`, `account_notifications`, `account_create_notification` (confirm: `MCP/catalog/risk.ts:475`, pushes to phones), `account_delete_notification`.
- [ ] dashapp must expose:
  - generic record tools on `notifications` with kind push/in-app
  - `marketing_notification_reach` (scope → count)
  - `marketing_notification_send` (confirm; returns delivered and failed)

**dashapp today: shallow**

What exists:

- `notifications` module: title, kind push/in-app/popup, body, image file, linkUrl, audience ref, platform, startAt, endAt, ctaLabel, ctaUrl, closeButton, silent, enabled, status draft/scheduled/live/sent/ended, delivered, failed, campaign ref.
- Generic module section. `jobs.rs` `app_messages` starts and ends messages. `api_social.rs` `POST /notifications/check`.

Gaps:

- no "send now" flow with the delivered/failed snackbar
- no reach preview; no "specific users" scope
- delivery counts depend on the Integrations push provider
- no table niceties (audience chip, failed highlight)
- no MCP send or reach tools

**Size**: 6 components, 14 files, 1,006 lines.

---

## 8. app-popups

**Routes and sources**

- [ ] The "Earlier" tab of `/campaigns/app/popups` (`M/pages/campaigns/registry.tsx`, `CHANNEL_SCREENS.POPUP.Earlier`). The old route `/app-popups` redirects there.
- [ ] UI: `M/pages/app-popups-page/**`, 10 files:
  - `AppPopupsPage.tsx`, `queries.ts`
  - `AppPopupsTable/{AppPopupsTable,cells}.tsx`
  - `app-popup-form/{app-popup.form,app-popup.types,PopupScheduleFields,PopupAudienceFields}.tsx`
- [ ] Server: `S/modules/engagement/appPopup/appPopup.{model,resolver,schema,service,validator}.ts`.

**List** (`AppPopupsTable/*`)

- [ ] DuncitTable `marketing-app-popups` over `appPopupsTable`. Default sort `created_at` desc. Search covers the name.
- [ ] Columns:
  - popup: 40 px rounded image, name, and "→ cta_label: cta_url"
  - status (boolean filter), derived:
    - Disabled when not enabled
    - Live when enabled and inside its window (success)
    - Scheduled when the start is in the future (info)
    - Ended otherwise
  - platform chip
  - audience: "All users", or the list name
  - starts; ends
  - close button (hidden column)
  - actions: edit, delete (confirm "It stops showing in the app immediately")
- [ ] Header text: "Each person sees a popup once — closing it is remembered."

**Create and edit dialog** (`app-popup-form/*`)

- [ ] name: required, 3–120, hint "Only you see this".
- [ ] image: required (`SingleImageUploadField`, square, folder `/app-popups`).
- [ ] Schedule (`PopupScheduleFields`):
  - `start_at` and `end_at` DateTimePickers; the end must be after the start
  - default window: now to now + 7 days
  - platform BOTH / IOS / ANDROID (default BOTH)
  - enabled switch (default on); close-button switch (default on)
- [ ] Audience (`PopupAudienceFields`):
  - `audience_type` ALL_USERS / AUDIENCE_LIST; the list is required for AUDIENCE_LIST
  - `cta_label` ≤ 60 and `cta_url` (https, http or an in-app `/path`) go together: both or neither
- [ ] Submit "Create popup" / "Save changes". The form is remounted for each edited row.

**Server behaviour**

- [ ] Every rule above is checked again on the server: name required, valid dates, end after start, list required.
- [ ] Switching back to ALL_USERS clears the list.
- [ ] A popup owned by a campaign cannot be edited here ("End or delete it from Campaigns").
- [ ] `activeAppPopup(platform)` is read on app open:
  - conditions: enabled, inside its window, platform match (BOTH counts for both), not dismissed by this user
  - newest first; the first one that passes the audience check wins, so only one popup shows
- [ ] `dismissAppPopup` writes one row per person per popup (unique index, so it is idempotent).
- [ ] Nothing is scheduled: the window is evaluated when the popup is read.
- [ ] Roles: MARKETING_WRITE.

**MCP**

- Duncit tools (category `platform`): `platform_app_popups_table`, `platform_create_app_popup`, `platform_update_app_popup`, `platform_delete_app_popup`. `activeAppPopup` and `dismissAppPopup` are member calls.
- [ ] dashapp must expose:
  - generic record tools on `notifications` (kind popup)
  - `marketing_popup_preview_active` (platform, audience) → which popup would show
  - `marketing_popup_stats` (seen and dismissed counts)

**dashapp today: shallow**

What exists:

- The `notifications` module with kind=popup (startAt, endAt, platform, ctaLabel, ctaUrl, closeButton, enabled).
- `api_public.rs`: `GET /p/:org/popups?platform&visitor`, `POST /p/:org/popups/:id/seen`, `GET /p/:org/popups/:id/image`.

Gaps:

- no dedicated popup list with derived Live / Scheduled / Ended / Disabled status, thumbnail or CTA line
- the generic dialog has no conditional fields (CTA pair, list when audience) and no 7-day default window
- no "one popup at a time, newest wins" rule to verify, and no audience-list membership check on the public read (needs the audience recount)
- no "campaign-owned" lock
- no MCP preview

**Size**: 7 components, 10 files, 1,008 lines.

---

## 9. ads-approvals

**Routes and sources**

- [ ] Route `/ads-approvals`; nav ADS > Ads Approval.
- [ ] UI: `M/pages/ads-approvals-page/**`, 8 files: `AdsApprovalsPage.tsx`, `AdsApprovalsToolbar.tsx`, `AdsApprovalsTable.tsx`, `columns.tsx`, `helpers.ts`, `queries.ts`, `ReviewDialog.tsx`, `ReviewDetails.tsx`.
- [ ] Shared: `M/lib/ad-positions.ts`.
- [ ] Server: `S/modules/ads/ads.{schema,resolver,service,model}.ts` (1,146 lines).

**Screens**

- [ ] Header "Ads Approval": "Approval freezes the cost at the current pricing."
- [ ] Toolbar toggle Pending (default) / Approved / Rejected / All. It pins the stored status into the query; the Approved tab also shows the derived LIVE and EXPIRED rows.
- [ ] DuncitTable `marketing-ads-approvals` over `adRequestsTable`. Default sort `created_at` desc. Search covers trace id and title. Clicking a row opens the review.
- [ ] Columns:
  - trace id
  - kind (enum): Placement / "Product · <name>" / "Brand · <name>"
  - ad title
  - submitted by (not sortable or filterable)
  - position (enum)
  - media IMAGE / VIDEO (chip)
  - starts; days
  - estimated cost (with the row's currency symbol)
  - status (`StatusChip`: PENDING warning, APPROVED info, LIVE success, REJECTED error, EXPIRED default)
  - requested
  - action "Review"
- [ ] `ReviewDialog`, titled "<trace_id> · <title>":
  - `ReviewDetails`:
    - media preview (video with controls, or image)
    - `BudgetCard`: estimated total, per-day × days · position, and "Approved cost … (frozen at approval)"
    - details: trace id, status, submitted by, position, media type, schedule start → end, redirect link, target audience, requested at, reviewed at, description, marketing remarks
  - remarks field (only while PENDING): "Explain your decision, especially for rejections"
  - Reject (outlined error) and Approve (contained success)
  - a reviewed row opens read-only with only "Close"

**Server behaviour**

- [ ] Stored statuses are PENDING, APPROVED and REJECTED. LIVE and EXPIRED are derived from the date window of an APPROVED ad and never stored.
- [ ] Only PENDING can be reviewed. Approving freezes `approved_cost` from the current pricing.
- [ ] **One person cannot approve their own ad.** The refused attempt is logged.
- [ ] The advertiser is emailed at three moments (submitted, approved, rejected); this is best effort.
- [ ] The `trace_id` sequence comes from `nextAdTraceId`.
- [ ] Submission (from the advertiser portal; the form is not in this scope):
  - `start_at` and `duration_days` must fall inside the min/max booking window
  - estimated cost = per-day price of the position × days
  - PRODUCT_AD and BRAND_AD check that the submitter owns the product or brand
- [ ] Roles: ADS_SUBMIT (advertisers) and MARKETING_REVIEW (review, price, approve).
- Dropped (Duncit only):
  - positions VENUE_LIST, CLUB_LIST, POD_LIST, POD_DETAILS (placements become a configurable list)
  - the product-ownership check against the Duncit store (keep a free-text product name)

**MCP**

- Duncit tools (category `ads`): `ads_ad_requests_table`, `ads_ad_request`, `ads_review_ad_request`, plus the advertiser tools `ads_my_ad_requests_table`, `ads_my_ads_dashboard` and `ads_submit_ad_request`.
- [ ] dashapp must expose:
  - generic record tools on `ad-requests` (read)
  - `marketing_ad_review` (approve or reject with remarks; confirm; refuses a self-review)
  - `marketing_ad_submit` (for an advertiser or agent, with server pricing)

**dashapp today: missing**

- [ ] No `ad-requests` module, no pricing settings, no public rate card. A new extension-written module `ad-requests` is needed (`writes: extension`).

**Size**: 6 components, 8 files, 678 lines.

---

## 10. live-ads

**Routes and sources**

- [ ] Route `/live-ads`.
- [ ] UI: `M/pages/live-ads-page/**`, 5 files: `LiveAdsPage.tsx`, `LiveAdsTable.tsx`, `columns.tsx`, `LiveAdDetailsDialog.tsx`, `queries.ts`. It reuses `ads-approvals-page/{ReviewDetails,columns,helpers}`.

**Screens**

- [ ] DuncitTable `marketing-live-ads` over `liveAdsTable` (APPROVED and inside the window now). Default sort `end_at` asc. Search covers trace id and title.
- [ ] Columns:
  - ad: title and trace id
  - advertiser: brand name, else submitter
  - placement (enum)
  - type
  - status
  - ends
  - cost: approved cost, else estimated
  - actions: stop (warning icon), delete
- [ ] `LiveAdDetailsDialog` (md): overline trace id, title, status chip, `ReviewDetails`, and the buttons Close / Delete / Stop ad.
- [ ] Confirm copy:
  - **Stop**: "stops showing immediately. The record is kept for billing, and it cannot be restarted."
  - **Delete**: "removed permanently, along with its billing record."
- [ ] The error appears inside the confirm dialog. The toast names the ad.

**Server behaviour**

- [ ] `stopAdRequest` sets `end_at` to now (it is coherent even before the start). It cannot be restarted.
- [ ] `deleteAdRequest` deletes permanently.
- [ ] `liveAdsTable` and `activeAds(position)` give the ads live now. AUTO ads are eligible in every placement.

**MCP**

- Duncit tools: `ads_live_ads_table`, `ads_active_ads`, `ads_stop_ad_request`, `ads_delete_ad_request`.
- [ ] dashapp must expose `marketing_ads_live`, `marketing_ad_stop` (confirm), `marketing_ad_delete` (confirm) and `marketing_ads_for_placement` (the public read for the app or site).

**dashapp today: missing**

**Size**: 4 components, 5 files, 463 lines.

---

## 11. ads-settings

**Routes and sources**

- [ ] Route `/ads-settings`.
- [ ] UI: `M/pages/ads-settings-page/**`, 7 files: `AdsSettingsPage.tsx`, `queries.ts`, `ads-pricing-form/{ads-pricing.form,ads-pricing.types,PlacementCopyFields,index}.tsx`.
- [ ] Uses `M/lib/ad-positions.ts`.

**Screens**

- [ ] The header says approved ads keep the cost frozen at approval.
- [ ] One per-day price per placement: number, ≥ 0, step 0.01, required.
  - Duncit's nine are AUTO, HOME_BOTTOM, SIDEBAR, EXPLORE_SCROLL, STATUS, VENUE_LIST, CLUB_LIST, POD_LIST, POD_DETAILS.
  - **dashapp**: a placement list the org manages. AUTO means every placement.
- [ ] `currency_symbol`: required, ≤ 4 characters.
- [ ] `min_days` and `max_days`: whole numbers ≥ 1. A refinement checks max ≥ min and puts the error on `max_days`.
- [ ] `PlacementCopyFields`: the public rate-card wording per placement. Label ≤ 80, note ≤ 240. A blank field brings back the default.
- [ ] `AdsPricingExample`: a live estimate from the unsaved values, "<placement> × N days = <money>", with a placement select and a days field bounded by min and max.
- [ ] Save is disabled while invalid; toast "Ad pricing updated".

**Server behaviour**

- [ ] `adPricing` returns the default wording already resolved, so an untouched placement shows its shipped name.
- [ ] `updateAdPricing` refuses (does not clamp) a booking window outside the rules. Only the placements named are touched.
- [ ] `publicAdRateCard` has no auth and is read by the public site before the advertiser has an account. Its slider limits come from the same min/max.

**MCP**

- Duncit tools: `ads_ad_pricing`, `ads_public_ad_rate_card`, `ads_update_ad_pricing`.
- [ ] dashapp must expose `marketing_ad_pricing`, `marketing_ad_pricing_update` (manager) and `marketing_ad_rate_card` (public).

**dashapp today: missing**

**Size**: 4 components, 7 files, 672 lines.

---

## 12. agents

**Routes and sources**

- [ ] Route `/automation/agents`; nav AUTOMATION > Agents.
- [ ] UI: `M/pages/agents-page/**`, 10 files: `AgentsPage.tsx`, `AgentCard.tsx`, `AgentRunStatus.tsx`, `useAgentActions.ts`, `copy.ts`, `queries.ts`, `agent-form/{agent.form,agent.types,index}.tsx`.
- [ ] It uses `M/pages/activity-page/{RunsGuide,RunStatusChip,runFormat,queries}` and `M/pages/social-accounts-page/{copy,queries}` (PLATFORMS).
- [ ] Server: `S/modules/crm/marketing/agents/agent.{catalog,schema,resolver,service,model,schedule,scheduler,runner,plan,tools,cost}.ts` (1,043 lines).

**Screens**

- [ ] `PageHeader`, then a `RunsGuide` with 3 steps and a 3-stop tour (switch, schedule, run).
  - States: loading bar; error with Retry; empty state; "none enabled" compact empty state; a read-only notice for anyone who is not a manager.
- [ ] One `AgentCard` per agent:
  - name and description (from the catalogue copy, falling back to the server's)
  - manager: an on/off switch that saves at once; others: an ON/OFF `StatusChip`
  - `AgentRunStatus`:
    - last run status chip, or "never"; last run time; "Open last run" → Activity, filtered to the AGENT workflow
    - next run (shown in the admin's time zone), or "off"
    - "Run now" (managers)
  - an approval note when `needs_approval` is set
- [ ] `AgentForm`:
  - every DAY / WEEK
  - weekday (shown for WEEK, Monday first)
  - hour 0–23
  - shown only when `has_params`: brief ≤ 500; networks as checkboxes (empty = every connected network); `posts_per_week` 1–7
  - Save is disabled unless valid and changed; read-only for editors
  - toasts "saved" and "run started"; the list is refetched after each action

**Server behaviour**

- [ ] The agents are defined in code (`agent.catalog.ts`):
  - CONTENT_PLANNER:
    - weekly, Monday 09:00
    - tools: `social.list_accounts`, `social.generate_ideas`, `social.create_post`
    - needs approval; default 3 posts a week
  - COMMUNITY_WATCH:
    - daily at 08:00
    - tools: `social.list_accounts`, `comments.analyze`
    - no params; no approval
  - ACCOUNT_DOCTOR:
    - daily at 07:00
    - tools: `social.list_accounts`, `accounts.health_check`
    - no params; no approval
- [ ] Next-run maths (`agent.schedule.ts`):
  - DAY: today at the hour if still ahead, else tomorrow
  - WEEK: the next matching weekday
  - always in the admin's time zone
- [ ] Orchestrator (`agent.scheduler.ts`): every 15 minutes on the scheduler leader, after a delay at boot. Each due agent becomes a child run of one orchestrator run.
- [ ] Plan (`agent.plan.ts`):
  - one Claude call using a prompt pair from the AI library (`agents.<key>` and `agents.<key>.user`)
  - ≤ 10 actions; summary ≤ 1,000; max tokens 4,000
  - one line per connected account, saying whether its network accepts a post without media
- [ ] Tools (`agent.tools.ts`):
  - the plan may only call the agent's own tools
  - inputs are validated: ideas ≤ 10; post text ≤ 5,000; ≤ 20 accounts
  - a write is filed under the person who pressed "Run now", or the manager who switched the agent on
- [ ] Runner (`agent.runner.ts`): writes the run to the marketing run log with the summary, the approval note and one line per action. The cost is recorded from token usage (`agent.cost.ts`).
- [ ] Queries and mutations: `marketingAgents`, `updateMarketingAgent(key, {enabled, schedule, params})`, `runMarketingAgent(key)` (returns the run id).

**MCP**

- Duncit tools: `marketing_marketing_agents`, `marketing_update_marketing_agent`, `marketing_run_marketing_agent`.
- [ ] dashapp must expose:
  - `marketing_agents`
  - `marketing_agent_update` (manager)
  - `marketing_agent_run` (manager; returns the run id)
  - `marketing_agent_runs` (filter on the runs log)

**dashapp today: missing**

- [ ] The marketing portal has no agents: no catalogue, scheduler, plan call or agent tools.
- [ ] The runs log (`api_insights.rs` `GET /o/:org/runs`) and the approvals queue exist and can be reused.
- [ ] The Claude call has to reach the AI provider through Integrations or the AI portal over the bus, never directly.

**Size**: 5 components, 10 files, 644 lines.

---

## 13. analytics-shared (frame)

**Sources**

- [ ] `M/pages/analytics-shared/{AnalyticsLayout,AnalyticsFilterBar,useAnalyticsWindow,copy,format,queries}.ts(x)` (6 files, 519 lines).
- [ ] It uses `M/pages/social-accounts-page/analytics/{LineTrendChart,BarBreakdownChart}.tsx` and `copy.ts` (`PLATFORM_LABEL`).

**Behaviour**

- [ ] `useAnalyticsWindow`:
  - the window is kept in the URL as `from`, `to` (yyyy-MM-dd) and `platforms` (comma list)
  - default: the last 30 days
  - presets 7, 30, 90
  - a custom range comes from two date pickers; a start after the end moves the other end along
  - changes replace the history entry instead of adding one
  - the window follows one commit later, to avoid a double fetch during a React transition
- [ ] `AnalyticsFilterBar`: preset toggle, From and To pickers, and a network multi-select ("All networks" when empty). The network select is hidden on pages where networks do not apply.
- [ ] `AnalyticsLayout`:
  - `PageHeader` with the subtitle "from – to"
  - `PageIntro`: summary and 3 steps, dismissible
  - filter bar, plus extra filters
  - then one of: error alert, skeleton, a single empty state (rather than a grid of zeros), or the content
- [ ] `KpiGrid` of `StatCard` tiles (label, value, hint saying what is counted). `MetricCard`: a titled card with a help tip explaining the metric. `CardGrid`: 2 columns on large screens.
- [ ] `format.ts`: count and percent (≤ 2 decimals) in the locale; AI cost in USD; link revenue in the org currency (Duncit INR).
- [ ] Server (`S/modules/crm/marketing/analytics/marketingAnalytics.window.ts`):
  - the window is calendar days in the admin's time zone, both ends included
  - at most 366 days; an error otherwise
  - day keys are computed with `$dateToString` in the zone
- [ ] Roles: READ, which includes MARKETING_READER.

**MCP**

- Duncit: none (it is a frame).
- [ ] dashapp: every analytics tool below takes `{from, to, networks[]}` and refuses windows over 366 days.

**dashapp today: shallow**

What exists: `web/src/Analytics.tsx` (293 lines) has a 7/30/90 toggle, network chips and tabs Overview / Funnel / Content / Social / Contacts / Automation. It also has dashapp's own "Worth a look" insights card (`GET /o/:org/insights`), which should be kept.

Gaps:

- no custom From/To date pickers
- the window is not in the URL (no shareable link)
- no per-card help tips; no KPI hints on most tiles
- no single empty state per page
- no 366-day limit in the UI (the server has `analytics::window`)

**Size**: 2 components, 6 files, 519 lines.

---

## 14. analytics-overview

- [ ] Route `/analytics/overview`. Source `M/pages/analytics-overview-page/index.tsx` (73 lines). Query `marketingAnalyticsOverview(input)` (`S/modules/crm/marketing/analytics/marketingAnalytics.service.ts`).
- [ ] 15 KPI tiles, each with a hint:
  - followers; follower growth; engagement; engagement rate
  - posts from this portal; reels posted
  - new leads; converted; promoted
  - runs; success rate; AI cost (USD)
  - link clicks; link conversions; link revenue
- [ ] Trend chart: daily engagement, new leads and link clicks (one line each).
- [ ] Server: the headline of each analytics page, plus what the links earned in the window (clicks, clicks with an attributed payment, revenue). Networks do not filter link clicks.
- [ ] MCP:
  - Duncit: `marketing_marketing_analytics_overview`.
  - dashapp: `marketing_analytics_overview`.
- [ ] **dashapp today: shallow.** The Overview tab has followers, posts, engagement, views, link clicks, new contacts, flagged comments, email opens, a daily trend and "Most clicked links".
  - Gaps: no reels posted, no promoted, no runs, success rate or AI cost, no link conversions or revenue; the trend has no new-leads series.
- [ ] Size: 1 component.

## 15. analytics-social

- [ ] Route `/analytics/social`. Sources `M/pages/analytics-social-page/{index,TopPostsTable}.tsx` (144 lines). Query `marketingAnalyticsSocial` (`marketingAnalytics.social.ts`).
- [ ] KPIs: followers, follower growth, posts, views, engagement, engagement rate.
- [ ] Charts:
  - daily engagement and views
  - by network (bar: engagement, posts)
  - follower growth per account (bar)
- [ ] `TopPostsTable`: DuncitTable with client-side search over text and account.
  - Columns: post (link to the permalink, or "untitled"), network, account, published, views, engagement.
  - Default sort engagement desc. Top 10.
- [ ] Empty when there are no accounts and no posts.
- [ ] Server:
  - `engagementRate` = engagement / posts / followers × 100, the same definition as the Social Accounts tab
  - figures are aggregated from the synced post and follower-snapshot rows
- [ ] MCP:
  - Duncit: `marketing_marketing_analytics_social`.
  - dashapp: `marketing_analytics_social`.
- [ ] **dashapp today: shallow.** The Social tab has an accounts table, sentiment and inbox tallies.
  - Gaps: no daily views/engagement trend, no by-network chart, no per-account growth chart, no sortable or searchable top-posts table.
- [ ] Size: 2 components.

## 16. analytics-content

- [ ] Route `/analytics/content`. Source `M/pages/analytics-content-page/index.tsx` (112 lines). Query `marketingAnalyticsContent` (`marketingAnalytics.content.ts`).
- [ ] KPIs:
  - posts from this portal; posts from the networks
  - reels made; reels posted; reel views
  - best time ("<weekday> <hour>", or "not enough posts")
- [ ] Charts:
  - formats (CAROUSEL, VIDEO, SINGLE, TEXT: posts and engagement)
  - top 10 reels by views ("deleted reel" when its name is gone)
  - average engagement per post by weekday (Monday first)
  - average engagement per post by hour
- [ ] Server:
  - format rules: two or more pieces = carousel; one clip = video; one picture = single; nothing = text
  - only posts that went out (PUBLISHED or PARTIAL) count; post figures join the scheduled post to its synced network post
  - best slot = highest average (not total) engagement, ties going to the earlier slot, in the admin's time zone
- [ ] Reel figures depend on Reel Studio (another part).
- [ ] MCP:
  - Duncit: `marketing_marketing_analytics_content`.
  - dashapp: `marketing_analytics_content`.
- [ ] **dashapp today: shallow.** The Content tab has best hour and day, top posts, engagement by hour, posts by status and by format.
  - Gaps: no own-vs-network split, no reel KPIs, no top reels, no by-weekday chart, no format engagement series.
- [ ] Size: 1 component.

## 17. analytics-funnel

- [ ] Route `/analytics/funnel`. Source `M/pages/analytics-funnel-page/index.tsx` (119 lines). Query `marketingAnalyticsFunnel(input, pipeline)` (`marketingAnalytics.funnel.ts`).
- [ ] A pipeline picker kept in `?pipeline` (All, or one pipeline). Networks are hidden on this page; only the days are sent.
- [ ] KPIs: new leads, converted, promoted (handed to the CRM).
- [ ] Charts:
  - daily new leads
  - funnel steps "<stage> · <rate>" with the number reached
  - new leads by source
  - median hours spent in each stage
- [ ] Server:
  - ladder NEW → CONTACTED → REPLIED → QUALIFIED → CONVERTED (LOST leaves the ladder)
  - the cohort is leads created in the window; a lead counts as having reached a rung if it is there now or its timeline says it was (`STAGE` entries "FROM → TO: note")
  - stage moves in the window come with the time spent in the stage the lead left; the median is per stage
  - "promoted" = leads handed to the CRM, by kind of record
- Dropped (Duncit only): pipelines VENUE and HOST. BRAND, INFLUENCER, ADVERTISER and GENERAL become an org-configurable list. "Promoted" comes from a CRM portal event (no direct call).
- [ ] MCP:
  - Duncit: `marketing_marketing_analytics_funnel`.
  - dashapp: `marketing_analytics_funnel` (pipeline).
- [ ] **dashapp today: shallow.** The Funnel tab has "From contact to customer" and the average time in each stage. The server has `analytics::funnel`, `time_in_stage` and `rung`.
  - Gaps: no pipeline picker, no promoted count, no by-source chart, no daily new-leads trend.
  - dashapp shows the average where Duncit uses the median: check that it is the median.
- [ ] Size: 1 component.

## 18. analytics-automation

- [ ] Route `/analytics/automation`. Source `M/pages/analytics-automation-page/index.tsx` (98 lines). Query `marketingAnalyticsAutomation` (`marketingAnalytics.automation.ts`).
- [ ] KPIs:
  - runs; success rate; AI cost (USD); tokens
  - approvals waiting
  - median decision time (minutes)
- [ ] Charts:
  - daily runs and cost
  - cost by workflow (only workflows that ran: runs and cost)
  - runs by status (only statuses above zero)
  - runs by agent
- [ ] Server:
  - success rate = completed / (completed + partial + failed); running and cancelled runs are left out
  - cost is the sum of each run's own `cost.amount`, never re-priced
  - decision time runs from the run asking to the person answering
  - the agents' own runs are grouped per agent
- [ ] MCP:
  - Duncit: `marketing_marketing_analytics_automation`.
  - dashapp: `marketing_analytics_automation`.
- [ ] **dashapp today: shallow.** The Automation tab has runs, succeeded, failed, runs by workflow, sequence enrollments and outreach tasks.
  - Gaps: no AI cost or tokens, no approvals waiting or decision time, no daily trend, no by-status or by-agent charts. The runs log has no cost or tokens fields yet.
- [ ] Size: 1 component.

---

## Excluded routes and dropped parts

| Route or part | Reason |
|---|---|
| `/publish/pod-promos` (`M/pages/pod-promos-page/**`, 38 files; server `S/modules/crm/marketing/podPromo/*`) | Duncit only: automatic promotion of upcoming pods (pod candidates, pod banner slides, pod schedule and pod funnel figures). Its generic pieces (the five banner themes `BannerThemeSelect` and `copy.ts` `BANNER_THEMES`, and the `TrackingLink` chip) are carried in group 1. |
| `/notifications` (legacy) | Only a redirect to `/campaigns/app/notifications`. The "Earlier" list is group 7; the campaign channel screens belong to the campaigns part. |
| `/app-popups` (legacy) | Only a redirect to `/campaigns/app/popups`. The "Earlier" list is group 8; the campaign screens belong to the campaigns part. |
| `/analytics/contacts` | Not in this part. It is the contacts page (contacts-page part), even though it sits under the ANALYTICS nav. |
| Short-link member share links (`shareLink`, `S/modules/crm/marketing/shortLink.share.ts`) | Duncit only: share links for pods, clubs, venues, hosts, profiles, referrals and food menus made by the member apps. |
| `shortLinkLive` (website 404 handshake) | Duncit website plumbing. dashapp serves `/r/:org/:code` directly. |
| Banner pod target (`M/pages/banners-page/pod/*`, `M/components/PodTitleCell.tsx`) | Duncit only (pods). Replaced by a campaign or link target in group 1. |
| Ad placements VENUE_LIST, CLUB_LIST, POD_LIST, POD_DETAILS; the product-ad ownership check against the store | Duncit only (venues, clubs, pods, pet store). Replaced by an org-configurable placement list. |
| Notification scopes LOCATION and ZONE | Duncit cities and zones. Use saved audiences instead. |
| Funnel pipelines VENUE and HOST | Duncit host and venue leads. |
| Campaign tracking router `/o`, `/c`, `/i`, `/w`, `/u` (`S/modules/crm/marketing/tracking.router.ts`) | Belongs to email and WhatsApp campaigns (campaigns part), not to short links. |

## Shared building blocks the deep port needs

These were checked against `ui/src` (`index.ts`, `kit/`, `records/`, `sections/`, `charts/`) and `engine/src`. Only what is missing is listed.

**engine**

- [ ] **Extension MCP tools**: an `Extension::mcp_tools()` hook that registers named, typed tools with read/write scope, `reason`, `confirm` and audit to `_mcp_audit`. Without it none of the domain actions above (review an ad, erase clicks, rotate the salt, run an agent, generate clips, Drive share or trash) can be reached by MCP. `engine/src/mcp.rs` serves only generic record tools.
- [ ] **Video and audio files**:
  - add video and audio MIME types (mp4, webm, mov, mp3, m4a, wav, ogg) to `files::KNOWN_TYPES`
  - HTTP Range (206) responses for streaming
  - a larger per-field size limit
  - `engine/src/files.rs` knows only images, PDFs and Office files, caps uploads at 25 MB, and has no Range support
- [ ] **Image probe and validation**: read width and height from the bytes, refuse SVG, enforce min/max pixels per field (media rule 16–10,000 px, 10 MB).
- [ ] **Import from URL**: fetch an https file into the file store with size and type limits (media "add by link", Drive import, video-share download).
- [ ] **Safe outbound fetch**: DNS resolve, refuse private and reserved IPs, cap redirects, size and time, read `<title>` and OG tags. Needed for the short-link destination preview and override prefill, and for import from URL. Only a host check (`links::is_public_host`) exists today.
- [ ] **Server-side image rendering**:
  - text layout with font roles, image layers with fit and shape, rect, pill and wash layers, output JPEG or PNG
  - runs the banner TEMPLATE engine and the CUSTOM design-JSON engine
  - dashapp draws banners in the browser today
- [ ] **QR code PNG**: for the short-link QR and the banner `qr` layer.
- [ ] **Extension scheduled jobs**: interval or cron jobs with a single leader per job, a delay at boot and a run log. Needed for the 15-minute agents orchestrator, the daily click-retention sweep and video plan staleness. Each portal hand-rolls `jobs.rs` today.
- [ ] **Bus request/reply**: RPC over RabbitMQ with a timeout. Marketing can then ask Integrations (Google Drive OAuth and API, push delivery counts) or the AI portal (Claude plan or score calls) for an answer without calling another portal. Only fire-and-forget events and reactions exist.

**ui**

- [ ] **RecordDetailPage**: a routed details page (`/<section>/:id`) with a header and actions, a facts panel (`KeyValues`), tabs kept in a URL param, side panels and back navigation. Used by banner detail, short-link detail and video project. Opening a row today only opens `RecordDialog`.
- [ ] **DataTable upgrades** for `RecordTable` and `ModuleToolbar`:
  - per-column filters for text, number range, date range, enum and boolean, with active filter chips
  - a column chooser with hidden-by-default columns and layout kept per table
  - CSV/JSON download of the page or every row
  - bulk select and delete
  - row actions column
  - today only select and boolean filters, sort and paging exist
- [ ] **ConfirmDialog / useConfirm**: title, message, confirm colour, busy label and an inline error. Used by rotate, purge, stop, delete, erase and generate. There is no confirm kit today (only `FormDialog`).
- [ ] **DetailDrawer**: a right-side drawer (480–520 px) for media and Drive file details.
- [ ] **CopyButton / CopyField** (idle, copied, failed) and a **QrImage** display.
- [ ] **AssetPicker** (dialog and field): an image grid from the `media` module with search, kind filter, load-more, max N, ticks and removable thumbs, plus **MediaPreview** (img, video with poster, audio controls).
- [ ] **FolderBrowser**: breadcrumb trail, folder chips with counts, and a "move to folder" stepper dialog. `TreeEditor` edits a tree; it is not a browser.
- [ ] **UploadField with progress and URL import**: `uploadFile` has no progress, no https-link mode and no crop.
- [ ] **BreakdownBars card** (top-N with bars relative to the top value) and a **FunnelChart** (share of the first step, drop from the previous step, conversion). `SpecChart` covers only bar, line and doughnut.
- [ ] **AnalyticsWindow**: From/To date pickers with 7/30/90 presets, kept in the URL, a network multi-select and the 366-day guard. Plus a `MetricCard` with a help tip and KPI hints. (`KpiTiles` exists but is not wired to a window.)
- [ ] **Live server-checked field**: a debounced async validation hook (custom-path availability, destination metadata preview).
- [ ] **PageGuide**: dismissible intro steps and an anchored tour (`RunsGuide`/`PageIntro`).
- [ ] **usePolling**: poll at an interval while a condition holds (video setup 5 s, plan 2.5 s, clips 2 s, insights 15 s).
