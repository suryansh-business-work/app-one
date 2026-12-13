# Duncit port: Admin, part "catalog and settings"

This is the parity checklist for the Duncit Admin console areas that become the dashapp **admin** portal:
branding, the category tree, service locations and launch waitlists, membership, badges, partners, the home promo
rail ("Something for you"), app settings, the account-deletion sweep, upload settings, per-portal header features
and contact submissions.

Every `- [ ]` line is one thing to build or check, and each cites the Duncit file it comes from. The backend is
Rust (the admin `Extension` in `portals/admin/server/src`); the UI is React and MUI on `@dashapp/platform-ui`.

Path shorthand. The Duncit root is `C:/Users/Suryansh Srivastava/Desktop/Projects/duncit-all` (read-only).
- `A/` = `portals/admin/src/pages/`
- `S/` = `server/src/modules/`
- `U/` = `portals/uploads/src/pages/`
- `P/` = `packages/`

The dashapp root is `core/platform/` in this repository.

Duncit MCP tools are generated from GraphQL fields: one tool per Query or Mutation, named
`<category>_<snake_case(field)>` (`server/src/microservices/mcp/catalog/naming.ts`). The category comes from
`server/src/microservices/mcp/catalog/categories.ts`, and the tools run the same resolver and RBAC as the console.

In dashapp, the engine MCP (`engine/src/mcp.rs`) offers these tools:
- `list_organizations`, `describe_portal`, `list_records`, `get_record`, `create_record`, `update_record`,
  `delete_record` and `summary`.
- It refuses writes to `"writes": "extension"` modules. So branding, app-settings, upload-settings and categories
  have no MCP write path today.

Roles map as follows:
- Duncit SUPER_ADMIN or TECH_MANAGER become the dashapp org owner or admin (`manager()` in
  `portals/admin/server/src/routes.rs`).
- Duncit CITY_ADMIN, ZONAL_ADMIN, WEBSITE_MANAGER and SUPPORT_USER become permission-matrix grants from the
  roles part.

---

## 1. Branding (`branding`)

**Duncit routes:** `/branding`.
**Sources:**
- `A/BrandingPage.tsx`, `A/branding-page/*` (18 files, 12 components)
- `S/platform/settings/settings.{schema,resolver,service,model}.ts`, `S/platform/settings/color-themes.ts`,
  `S/platform/settings/theme-tokens.ts`

**dashapp today:**
- Custom section `branding` is `portals/admin/web/src/Branding.tsx` (188 lines). Module `branding` is written by
  the extension.
- Routes: `GET/PUT /api/o/{org}/admin/settings/branding`, with `check_branding` in `server/src/settings.rs`.
- Fields: appName, tagline, primaryColor, accentColor, colorMode, fontFamily (9 fonts), four images, support
  email and phone, website, terms, privacy and email footer.
- **Status: shallow.**

### Screen: Branding page (accordion of sections, one "Save branding" button, snackbar on save)
- [ ] Page layout: an MUI Accordion per section, with the first expanded and a sticky Save button. The page loads
  `branding`, sends `updateBranding` with only the changed sections, and shows a snackbar "Branding saved" or the
  API error. Source: `A/branding-page/index.tsx`, `A/branding-page/BrandingAccordion.tsx`, `A/branding-page/queries.ts`.

**Identity section.** Source: `A/branding-page/IdentitySection.tsx`.
- [ ] Live preview Avatar: the logo, or the first letter of the app name on the primary colour.
- [ ] Fields:
  - `app_name` (text, required)
  - `home_header_tagline` (text; default "It All Starts Here!" in Duncit, generic default blank)
  - `logo_url` (media picker, image, folder `branding`)
  - `primary_color` (ColorField)
  - `support_email` (email)
  - `support_phone` (tel; placeholder `+919999999999`)
- [ ] Writing `primary_color` writes `primary`, `primaryHover` (mixed with black 0.1), `primaryActive` (mixed
  with black 0.2) and `onPrimary` (the best text colour on it) into **both** the light and dark token tables.
  Source: `A/branding-page/IdentitySection.tsx`, `A/branding-page/theme-tokens/tokenRows.ts`.

**Colour themes section.** Source: `A/branding-page/color-themes/ColorThemesSection.tsx`.
- [ ] `default_color_theme`: a swatch picker of 9 themes, in order: violet, duncitRed (rename to "red"), coral,
  saffron, emerald, teal, ocean, indigo, berry. Default `violet`.
- [ ] `default_color_mode`: a toggle LIGHT / DARK / SYSTEM. Duncit's default is DARK; dashapp keeps `system`.
- [ ] `enabled_color_themes`: checkbox chips. Empty means every theme is offered. The default theme is always
  offered and its chip is locked (checked and disabled).
- [ ] Server: an unknown theme id is rejected with "Unknown colour theme "x"". The enabled list is stored in
  catalogue order. Source: `S/platform/settings/color-themes.ts`.

**Theme tokens section.** Sources: `A/branding-page/theme-tokens/ThemeTokensSection.tsx`, `ThemeTokensTable.tsx`,
`ThemeTokenRow.tsx`, `tokenRows.ts`, `S/platform/settings/theme-tokens.ts`.
- [ ] A LOCAL / SERVER switch: preview the bundled tokens, or the server overrides.
- [ ] Two tables, light and dark, of 19 tokens: bg, surface, soft, ink, muted, border, inputBorder, primary,
  primaryHover, primaryActive, onPrimary, accent, onAccent, brand, success, warning, error, info, onSemantic.
- [ ] Columns: token, usage hint, bundled value with swatch, server value (ColorField, blank = use bundled), and
  a WCAG contrast chip.
  - Text tokens are checked against bg, surface and soft with AA 4.5:1.
  - `inputBorder` is checked at 3:1.
  - The chip shows the worst ratio and pass or fail.
- [ ] Validation, client and server (`normalizeThemeTokens`): blank, `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or
  `rgb()`/`rgba()`. Anything else is a field error on that token.

**Per-platform assets section.** Sources: `A/branding-page/PlatformAssetsSection.tsx`, `A/branding-page/sizeGuides.ts`.
- [ ] Tabs mWeb / Mobile / Portals (in dashapp: web, mobile, portals). For each: favicon, logo, splash image or
  video, and `splash_type` IMAGE/VIDEO (a toggle that switches the picker to video and shows a video preview).
- [ ] Each field shows its size guide: the recommended pixel size and format from `sizeGuides.ts`, shown as
  helper text.

**Legal links section.** Source: `A/branding-page/LegalLinksSection.tsx`.
- [ ] `terms_url` and `privacy_url` must be http(s). Blank resets to the default.
- [ ] Server `assertLegalUrl` rejects other schemes with a field error.

**Fonts section.** Sources: `A/branding-page/FontsSection.tsx`, `A/branding-page/googleFonts.ts`.
- [ ] Tabs Mobile / mWeb / Portals, each with an Autocomplete of 40 Google fonts:
  Quicksand, Inter, Roboto, Open Sans, Lato, Montserrat, Poppins, Nunito, Nunito Sans, Raleway, Rubik, Work Sans,
  DM Sans, Manrope, Outfit, Sora, Urbanist, Plus Jakarta Sans, Figtree, Lexend, Mulish, Karla, Source Sans 3,
  Noto Sans, IBM Plex Sans, Space Grotesk, Josefin Sans, Comfortaa, Cabin, Assistant, Barlow, Heebo, Hind,
  Fira Sans, PT Sans, Merriweather, Playfair Display, Lora, Bitter, Archivo.
- [ ] Live preview: inject the Google Fonts CSS link for the chosen family and render sample text. Empty means
  the default font (Quicksand in Duncit, Inter in dashapp).

**Website assets section** (generic part only). Source: `A/branding-page/WebsiteAssetsSection.tsx`.
- [ ] Website header logo, footer logo and favicon (media pickers).
- Dropped: `android_app_url`, `ios_app_url`, `app_min_supported_version` (Duncit app builds).

### Server behaviour
- [ ] `branding` is a **public** read: apps load it before sign-in. Add `GET /api/o/{org}/admin/public/branding`
  with no session, returning only public fields. `updateBranding` needs SUPER_ADMIN or TECH_MANAGER; in dashapp,
  `manager()`. Source: `S/platform/settings/settings.resolver.ts`.
- [ ] One settings document per org, `singleton_key: "branding"`, with partial updates: unsent sections keep their
  values. Source: `S/platform/settings/settings.service.ts`.
- [ ] Apply the branding: the dashapp shell (`ui/src/theme.ts`, `ui/src/PortalApp.tsx`) must read the org's public
  branding (primary and accent, token overrides, default theme and mode, font, logo, favicon) and build the MUI
  theme from it. **Today nothing reads it.**

### MCP
- Duncit: `platform_branding`, `platform_update_branding`.
- [ ] dashapp tools: `admin_get_branding` and `admin_update_branding(values, expected_version, reason)`, with the
  same `check_branding` and token and theme validation.

### Gaps (dashapp vs Duncit)
- No colour-theme catalogue, enabled-themes list or default theme.
- No theme token tables or WCAG contrast checks.
- No per-platform (web, mobile, portals) favicon, logo, splash image or video, or size guides.
- No per-platform fonts or Google-font picker (9 fixed fonts instead of 40), and no font preview loading.
- No primary-colour derivation of hover, active and onPrimary.
- No website header and footer logos.
- No public read endpoint, and the shell theme does not apply branding.
- Images are upload-only: no URL, stock-photo or crop media picker.
- No MCP write tool.

---

## 2. Category tree (`category-tree`)

**Duncit routes:** `/categories`.
**Sources:**
- `A/categories-page/*` (38 files, 24 components)
- `S/pods/category/category.{schema,resolver,service,model}.ts`

**dashapp today:**
- Custom section `categories` is `web/src/Categories.tsx` (210 lines). It uses `TreeEditor` with cards and a
  side detail card, and `CategoryDialog` with name, description, icon (text), order, active and image upload.
- Server `server/src/categories.rs`: level rules, unique sibling names by slug, slug from the name, level and parent
  fixed after creation, and cascade delete.
- **Status: shallow.**

### Screen: 3-column drill-down
Sources: `A/categories-page/CategoriesPage/CategoriesPage.tsx`, `CategoriesPage/dialogState.ts`,
`A/categories-page/CategoriesColumns.tsx`.
- [ ] Three side-by-side columns: Super Categories, Categories and Sub-Categories. Selecting a row in one column
  loads the next column. Sort is `sort_order`, then name.
- [ ] Column panel. Source: `A/categories-page/ColumnPanel/ColumnPanel.tsx`.
  - The header has a count and a "+" create button.
  - "+" is disabled with a tooltip until the parent column has a selection: "Select a super category on the left",
    "Select a category on the left".
  - Loading skeleton, and an empty state per column.
- [ ] Column row. Source: `A/categories-page/ColumnPanel/ColumnRow.tsx`.
  - Avatar: the image, an MUI icon by name, or the first letter.
  - Name, with chips "System" (`is_system`) and "Inactive".
  - Description cut to 50 characters.
  - Edit and delete icon buttons, and a chevron when it has a child level.
  - The selected row is highlighted.
- [ ] Phone layout: the columns stack, and choosing a row scrolls to the next column.

### Dialog: create or edit a category
Sources: `A/categories-page/CategoryFormDialog/*`, `A/categories-page/category/category.{form,types,validation}.ts`.
- [ ] Layout:
  - MUI Dialog maxWidth `md`, fullScreen on phones.
  - Tabs `general`, `appearance` and `media`, kept in the URL as `?selectedtab_category=` (useTabParam).
  - Each tab shows an error-count badge.
  - Sources: `CategoryFormDialog/CategoryFormTabs.tsx`, `formLayout.ts`.
- [ ] Collapsible FormSections. The first section of each tab opens by default; a section with errors gets a red
  tint and a count. Source: `CategoryFormDialog/FormSection.tsx`.
- [ ] Section "basics". Source: `CategoryFormDialog/GeneralFields.tsx`.
  - `name`: text, required, 2–80 characters.
  - `sort_order`: integer 0–9999, default 0.
  - `status`: active/inactive select, **edit only**; new categories are active.
- [ ] Section "about": `description`, text up to 2000 characters, multiline.
- [ ] Section "icon". Sources: `CategoryFormDialog/IconFields.tsx`, `DarkIconField.tsx`.
  - Toggle ICON / IMAGE. ICON opens the MUI icon picker (searchable, emoji allowed). IMAGE opens the media
    picker (png/webp).
  - `icon_dark`: optional image (png/webp) used on dark surfaces.
  - The icon-contrast panel (below) is shown under the pickers.
- [ ] Section "layout", **CATEGORY level only**. Source: `A/categories-page/IconLayoutSection.tsx`.
  - Toggle mWeb / Native surface.
  - For each surface: `position` TOP/BOTTOM/LEFT/RIGHT, `width` and `height` 1–200.
  - Stored as `icon_layout_mweb` and `icon_layout_native` `{position, width, height}`.
- [ ] Section "gallery".
  - `mediaText` is a textarea with one URL per line, up to 4000 characters.
  - On save each line becomes a `media[]` item. A URL ending `.mp4`, `.mov` or `.webm` is VIDEO; anything else is
    IMAGE.
  - Source: `CategoryFormDialog/CategoryFormPanels.tsx`, `category/category.form.ts`.
- [ ] Validation:
  - It runs only after the first save attempt, then live on each change.
  - The server CONFLICT "A sibling with that name already exists" is pinned to `name`.
  - Source: `category/category.validation.ts`, `CategoryFormDialog/CategoryFormDialog.tsx`.

### Dialog: delete a category
- [ ] Confirm dialog naming the category and how many descendants go with it: "This also deletes every category
  under it. This cannot be undone." A destructive button. Source: `A/categories-page/CategoryDeleteDialog.tsx`.

### Icon contrast panel
Sources: `A/categories-page/icon-contrast/{IconContrastPanel,ContrastStateRow}.tsx`, `iconContrast.ts`,
`readIconColor.ts`, `useIconColor.ts`.
- [ ] Draw the icon image onto a 64px canvas and average the opaque pixels inside the circle.
- [ ] Compute the contrast against each offered theme in three states:
  - light (surface)
  - dark (surface)
  - selected (primary, light and dark)
- [ ] Report the worst ratio. The minimum is 3:1.
- [ ] Row states: themed (an MUI icon follows the theme), checking, unreadable (CORS or load error), transparent,
  unmeasurable, pass, fail.

### Server behaviour (`S/pods/category/category.service.ts`, `category.resolver.ts`)
- [ ] Reads:
  - `categories(filter{level, parent_id, search})`, `category(id)`, `categoryTree` (nested).
  - In dashapp: `GET /api/o/{org}/admin/categories/tree`, and list filters on level and parent.
- [ ] Writes need SUPER_ADMIN or CITY_ADMIN; in dashapp, `manager()` or a `categories:write` grant.
- [ ] Parent rules:
  - SUPER has no parent; CATEGORY's parent is a SUPER; SUB's parent is a CATEGORY.
  - The level is fixed after creation.
  - Already in dashapp `categories.rs`.
- [ ] The slug comes from the name. `(parent, slug)` is unique, else a 409 CONFLICT "A sibling with that name
  already exists". Already in dashapp.
- [ ] `icon_layout_*` is accepted only on CATEGORY level; other levels reject it with a field error.
- [ ] `is_system` categories cannot be deleted, and their level or parent cannot change.
- [ ] `line_icon_url` (deprecated) accepts https only; dashapp keeps no deprecated field.
- [ ] Delete cascades to all descendants. The Duncit cascade into clubs, pods, FAQs and pings is dropped. dashapp
  instead emits `admin.categories.deleted` per removed id, so other portals' refs can clear.

### MCP
- Duncit: `pods_categories`, `pods_category`, `pods_category_tree`, `pods_create_category`,
  `pods_update_category`, `pods_delete_category`.
- [ ] dashapp tools:
  - `admin_list_categories(level?, parent?, q?)`
  - `admin_category_tree`
  - `admin_get_category`
  - `admin_create_category`, `admin_update_category(expected_version)`, `admin_delete_category(reason)`
  - All on the same rules as `categories.rs`, because the engine `update_record` refuses extension modules.

### Gaps
- `TreeEditor` cards instead of the three-column drill-down.
- No URL-synced tabs, collapsible sections or error counts.
- No ICON/IMAGE toggle, MUI icon picker, dark icon or icon contrast check.
- No per-surface icon layout and no media gallery.
- No `is_system` protection; no status select (only the active switch).
- No delete count in the confirm dialog.
- No MCP tools.

---

## 3. Category rail display (`category-rail-display`)

**Duncit routes:** `/categories` (header cards above the columns).
**Sources:**
- `A/categories-page/AllVibeIconCard.tsx`, `AllVibeIconLayout.tsx`, `VibeHeadingCard.tsx` (3 components)
- Settings fields in `S/platform/settings/settings.schema.ts`

**dashapp today:** nothing. **Status: missing.**

- [ ] Card "All tab icon":
  - `home_all_vibe_icon_url` (light) and `home_all_vibe_icon_dark_url` (dark), both media pickers.
  - The icon-contrast panel.
  - `home_all_vibe_icon_layout` `{position TOP|BOTTOM|LEFT|RIGHT, width 1–200, height 1–200}`, default size 40.
  - Switch `home_show_all_vibe_categories` (show the "All" tab on the home rail).
  - Its own Save button, enabled only when the card is dirty.
  - Source: `A/categories-page/AllVibeIconCard.tsx`, `AllVibeIconLayout.tsx`.
- [ ] Card "Category heading": `home_vibe_heading` and `home_vibe_subheading` (text), with its own Save button,
  enabled only when dirty. Source: `A/categories-page/VibeHeadingCard.tsx`.
- [ ] Server:
  - These live on the branding singleton.
  - The layout size is clamped to 1–200, default 40; the position must be one of four.
  - Public read (they render on the member home).
  - Source: `S/platform/settings/settings.service.ts`.
- [ ] dashapp: store them as a `rail` block on the branding settings record, or a `category-display` settings
  record, with `GET/PUT /api/o/{org}/admin/settings/category-display` and the public read.
- [ ] MCP: Duncit covers this through `platform_update_branding`. dashapp needs `admin_get_category_display` and
  `admin_update_category_display`.

---

## 4. Service locations (`service-locations`)

**Duncit routes:** `/locations`.
**Sources:**
- `A/locations-page/*` (16 files, 9 components)
- `S/platform/location/location.{schema,resolver,service,model,validator,geo}.ts`
- `S/ai/ai/ai.resolver.ts` (`aiFillLocationAreas`)

**dashapp today:**
- Module `locations` (generic module section, API writes) holds **office** locations: name, type
  (head-office, branch-office, warehouse, store, co-working, other), parent, address, city, state, country,
  postalCode, areas tags, timeZone, latitude, longitude, gstin, phone, managerEmail, photo, headcount, openedOn,
  active.
- KPI: active locations. Widget: headcount by location.
- **Status: shallow.** The service-city concept (zones with PIN codes and launch state) is absent.

### Screen: locations table (`DuncitTable` id `admin-locations`)
Sources: `A/locations-page/LocationsTable.tsx`, `LocationsToolbar.tsx`, `launchFilter.ts`, `LocationsPage.tsx`.
- [ ] Columns:
  - image: avatar of `location_image`
  - **city**: bold, with the country underneath
  - state
  - localities: the first two zone names as chips, then "+N more" with a tooltip listing the rest
  - country: hidden by default, in the column chooser
  - Active chip
  - **Launch status** chip: Launched (green) or Not launched (amber), with an enum filter LAUNCHED/NOT_LAUNCHED
    mapped to `is_launched` is_true/is_false
  - created date
  - actions: edit, delete
- [ ] Row tint: launched rows green and not-launched rows amber, at alpha 0.14.
- [ ] Default sort: city ascending.
- [ ] Search placeholder "Search state, city, area or PIN". Server search fields: city, state, country, zone
  locality, zone PIN.
- [ ] Toolbar: "Launch page media" button (opens the dialog below) and "New location" button.
- [ ] Empty state "No locations yet". Delete asks for confirmation.

### Dialog: create or edit a location
Sources: `A/locations-page/LocationFormDialog.tsx`, `LocationHierarchyFields.tsx`, `LocationLaunchFields.tsx`,
`LocationZonesField.tsx`, `location/location.form.ts`, `utils/geo`.
- [ ] Hierarchy:
  - `country`: Autocomplete with flag emoji, required.
  - `state`: freeSolo Autocomplete from the country's states, required.
  - `city`: freeSolo Autocomplete from the state's cities (the dataset loads lazily), required.
- [ ] `is_active` switch, **edit only**.
- [ ] Launch settings fieldset:
  - `is_launched` switch; a new city defaults to **not launched**.
  - `launch_target`: integer 1–1,000,000, default `DEFAULT_LAUNCH_TARGET`. It is the subscriber goal shown on
    the public launch page.
  - `community_url` (Duncit `whatsapp_group_url`, which must match `^https://chat\.whatsapp\.com/\S+$`). Generic
    rule: an https URL.
  - A "Launch media override" accordion: hero video and hero image URLs for this city.
- [ ] `location_image`: media picker, **required**.
- [ ] Zones editor:
  - Rows of `{locality, pin}`, with "Add zone". A new row scrolls into view and takes focus.
  - The last row cannot be removed.
  - Every zone needs a PIN.
- [ ] "Fill with AI" button: calls the AI with the prompt `generate.city_zones` for city, state and country. It
  returns up to 80 zones with duplicates removed and merges them into the empty rows.
- [ ] Validation: country, state and city required; at least one zone; every zone has a PIN; image required.
  **Save is disabled while invalid.**

### Dialog: launch page media (global)
Sources: `A/locations-page/LaunchMediaDialog.tsx`, `LaunchMediaFields.tsx`.
- [ ] Global `launch_media.hero_video_url` and `hero_image_url`, stored on branding. They must be full web
  addresses ("Launch page media must be a full web address").
- Dropped: the host, venue and club_admin video and image pairs (Duncit partner funnels).

### Server behaviour
- [ ] Writes need SUPER_ADMIN or CITY_ADMIN.
- [ ] `location_id` is a slug from city and state, unique, else CONFLICT.
- [ ] Table config: search, sort and filter allowlists. Default sort city ascending.
- [ ] Computed `subscriber_count` per location, from the launch waitlist (group 5).
- [ ] Geocoding: on save, look up latitude and longitude from city, state and country with Google Maps; it fills
  `latitude` and `longitude`. Source: `S/platform/location/location.geo.ts`.
- [ ] Job `backfillLaunched` stamps `is_launched=true` on rows saved before the switch existed. This is a one-off
  migration in `Extension::init`.
- Dropped: `active_club_count` (clubs).

### MCP
- Duncit: `platform_locations`, `platform_locations_table`, `platform_location`, `platform_create_location`,
  `platform_update_location`, `platform_delete_location`, `ai_ai_fill_location_areas`.
- [ ] dashapp: the engine `list_records`, `get_record`, `create_record`, `update_record` and `delete_record` on
  `locations`, once the new fields exist. Add `admin_fill_location_zones(city, state, country)` and
  `admin_set_location_launched(id, launched, reason)`.

### Gaps
- No zones with PIN codes (only `areas` tags).
- No `is_launched`, `launch_target`, community link or per-city launch media.
- No required image, and no country, state and city pickers from a dataset.
- No AI zone fill, geocoding or row tint.
- No launch-status filter, subscriber count or global launch media.
- Decide whether office locations and service cities share one module with `type` = `service-city`, or use a
  separate `service-areas` module. Recommended: add `service-city` to `type`, and show the launch and zone fields
  only for that type.

---

## 5. Location launch waitlist (`location-launch-waitlist`)

**Duncit routes:** `/location-subscriptions`.
**Sources:**
- `A/location-subscriptions/*` (5 files, 3 components)
- `S/platform/locationSubscription/locationSubscription.{schema,resolver,service,model,validator,send}.ts`

**dashapp today:** nothing. **Status: missing.**

### Screen: launch cities (client table)
Source: `A/location-subscriptions/LaunchCitiesTable.tsx`.
- [ ] Columns:
  - city, with avatar
  - Launched chip
  - `subscriber_count`, `notified_count`, `pending_count`
  - a **Send** button
- [ ] Send is disabled, with a tooltip, unless the city is launched and pending > 0. The tooltip says why: "Launch
  the city first" or "Nobody is waiting".
- [ ] Send opens a confirm dialog "Message N people in {city}?" and calls `sendLocationLaunchMessage(location)`.
  The toast reads "Queued N messages".
- [ ] Clicking a row selects that city (yellow highlight) and filters the table below. Default sort: subscribers
  descending.

### Screen: subscribers (server table, external filter `location_doc_id`)
Source: `A/location-subscriptions/SubscribersTable.tsx`.
- [ ] Columns:
  - name
  - whatsapp number
  - city
  - status chip: PENDING (default), SENT (success), SKIPPED (warning) or FAILED (error), with the reason in a
    tooltip
  - `location_shared` yes/no
  - subscribed at, notified at
- [ ] Search on name and number. Filters: status, city. Default sort: subscribed at, descending.

### Server behaviour
- [ ] `subscribe`:
  - From the member app or web, signed in.
  - The phone comes from the profile, never from input.
  - Upsert on `(user, location)`.
  - `location_shared` records whether the person shared their device location.
- [ ] `locationLaunchStatus(location)` is **public**: launched, subscriber count and target, for the launch page.
- [ ] `cities()` aggregate: per location, subscribers, notified and pending.
- [ ] Send rules:
  - SENDABLE statuses are PENDING, FAILED and SKIPPED.
  - Sending runs in the background in batches of 25.
  - Each outcome is written as it arrives, so a restart loses at most one batch.
  - "Already sent" counts as SENT.
  - A SENT row is never overwritten (`status: {$ne: 'SENT'}`).
  - Source: `S/platform/locationSubscription/locationSubscription.send.ts`.
- [ ] Provider: Duncit uses WhatsApp through AiSensy (event `USER_CITY_LAUNCHED`). dashapp instead:
  - emits `admin.launch.notify` per recipient;
  - Communications creates a `messages` record (channel whatsapp or email, origin automation, template
    `city-launched`);
  - its status comes back through `communications.messages.updated` and updates the row.
- [ ] Permissions: ADMIN_WRITE (SUPER_ADMIN, CITY_ADMIN) to read the tables and send.

### MCP
- Duncit: `platform_location_launch_status`, `platform_location_subscriptions_table`,
  `platform_location_subscription_cities`, `platform_subscribe_location_launch`,
  `platform_send_location_launch_message`.
- [ ] dashapp: `list_records` on a new module `launch-subscribers` (`writes: extension`), plus
  `admin_launch_cities` and `admin_send_launch_message(location, reason)`. The send asks the user first.

### Gaps
- The whole feature: a `launch-subscribers` module, the public subscribe and status routes, the cities
  aggregate, the batched send job through Communications, status write-back and both tables.

---

## 6. Membership plans and benefits (`membership-plans-benefits`)

**Duncit routes:** `/membership/plans` (tabs PLANS / BENEFITS).
**Sources:**
- `A/membership/{MembershipPlansPage,PlansPanel,PlansTable,PlanFormDialog,BenefitsPanel,BenefitsTable,BenefitFormDialog}.tsx`,
  `A/membership/membership-plan/*`, `A/membership/membership-benefit/*`, `A/membership/queries.ts`
- `S/engagement/membership/membership.{schema,resolver,service,admin.service,model,seed}.ts`

**dashapp today:**
- Custom sections `plans` and `benefits` are `web/src/Membership.tsx` (377 lines): plan cards, and a benefits
  matrix grouped by `group` with one column per plan.
- Modules `membership-plans` and `membership-benefits` (API writes).
- **Status: shallow.**

### Screen: membership page
- [ ] Header with a "Coming soon" chip and an info alert explaining that the plans show on the public pricing page
  when the `membership` flag is on.
- [ ] Tabs PLANS / BENEFITS kept in the URL. Source: `A/membership/MembershipPlansPage.tsx`.

**Plans table** (`admin-membership-plans`). Source: `A/membership/PlansTable.tsx`.
- [ ] Columns:
  - tier: an accent-colour bar, the name and the tagline
  - key, in a monospace `code`
  - price: price label, with the price note under it
  - status: Active or Hidden chip, plus the badge label chip
  - sort
  - actions: edit, delete
- [ ] Default sort `sort_order`. Search "Search name or key".

**Plan dialog** (RHF + zod). Sources: `A/membership/PlanFormDialog.tsx`,
`A/membership/membership-plan/membership-plan.form.ts`.
- [ ] `key`: required, up to 40 characters, slug pattern `^[a-z0-9]+(?:-[a-z0-9]+)*$`, **locked on edit**.
- [ ] `name`: required, up to 60.
- [ ] `tagline` ≤200, `price_label` ≤40, `price_note` ≤80, `badge_label` ≤40, `cta_label` ≤40.
- [ ] `accent_color`: hex or blank (ColorField).
- [ ] `sort_order` 0–999, default 0. `is_active`, default true.

**Benefits table.** Source: `A/membership/BenefitsTable.tsx`.
- [ ] Columns:
  - label, with a second line "Plan: value · Plan: value"
  - section (group)
  - status
  - sort
  - actions

**Benefit dialog.** Sources: `A/membership/BenefitFormDialog.tsx`, `membership-benefit.form.ts`.
- [ ] Fields:
  - `group`: required, ≤60.
  - `label`: required, ≤120.
  - One cell per **active** plan, ≤60 each. `✓` renders as a tick; `—` or blank renders as a dash.
  - `sort_order` 0–999.
  - `is_active`.
- [ ] "New benefit" is disabled when there are no plans. Plans refetch when the plans list version changes.

### Server behaviour
- [ ] Writes need ADMIN_WRITE.
- [ ] `createPlan`: the key is lowercased and unique, else CONFLICT. **Removing a plan pulls that plan's cell from
  every benefit.**
- [ ] `membershipPricing` is **public**, and gated by the `membership` feature flag (the tech portal
  `feature-flags`). It returns active plans and benefits in sort order.
- [ ] `seedDefaults` with `$setOnInsert`: plans free, access, connect, elite and luxe, and their benefit rows. In
  dashapp it seeds on org creation, or through a "Load starter plans" action.
- [ ] Bulk delete of plans and of benefits.

### MCP
- Duncit: `engagement_membership_pricing`, `engagement_membership_plans`, `engagement_membership_plans_table`,
  `engagement_membership_benefits`, `engagement_membership_benefits_table`, `engagement_create_membership_plan`,
  `engagement_update_membership_plan`, `engagement_delete_membership_plan`, `engagement_create_membership_benefit`,
  `engagement_update_membership_benefit`, `engagement_delete_membership_benefit`.
- [ ] dashapp: the engine CRUD covers both modules. Add `admin_membership_pricing` (the public shape).

### Gaps
- No searchable or sortable plans table (cards only).
- No URL tabs and no "coming soon" or info header.
- No slug-pattern key check or key lowercasing; check the dashapp field limits against the ones above.
- Removing a plan leaves orphan cells in benefits.
- No public pricing endpoint or feature-flag gate.
- No seed defaults and no bulk delete.

---

## 7. Membership notify list (`membership-subscribers`)

**Duncit routes:** `/membership/subscribers`.
**Sources:**
- `A/membership/MembershipSubscribersPage.tsx`, `A/membership/queries.ts`
- `S/engagement/membership/membership.service.ts`

**dashapp today:**
- Module `membership-subscribers`: email (unique), name, plan ref, status (subscribed, member, unsubscribed),
  channel, notes. Generic module section.
- KPI: subscribers. Widgets: subscribers by plan, sign-ups over time.
- **Status: shallow.**

- [ ] Read-only table:
  - Columns: email, name, signed-up date.
  - Search "Search email or name".
  - Default sort: created, descending.
  - Empty state "Nobody has asked to hear about membership yet".
- [ ] Server: `subscribeMembershipNews` from a signed-in member. The email comes from the profile and the call is
  idempotent: there is one row per user (unique `user_id`). dashapp needs `POST /api/o/{org}/admin/public/membership/subscribe`
  (session member, or email + captcha from the website), which upserts by email with `channel` = app or website.
- [ ] MCP:
  - Duncit: `engagement_membership_news_subscribers_table`, `engagement_subscribe_membership_news`.
  - dashapp: the engine `list_records` on `membership-subscribers`, and `admin_subscribe_membership(email, name?)`.
- [ ] Gaps:
  - No public or member subscribe route, so the list only fills by hand.
  - No link to the user account (`user` ref).

---

## 8. Badges (`badges`)

**Duncit routes:** `/badges`.
**Sources:**
- `A/badges-page/*` (9 files, 4 components)
- `S/engagement/badge/badge.{schema,resolver,service,model,seed}.ts`

**dashapp today:**
- Custom section `badges` is `web/src/Badges.tsx` (192 lines): a card grid, and a dialog with title, description,
  image, condition, threshold, role and category, and active.
- Module `badges` (API writes) with conditions manual, profile-complete, tenure-days, records-created,
  role-granted and category-activity.
- **Status: shallow.** Badges are defined but never awarded.

### Screen: badge grid
Sources: `A/badges-page/BadgesPage.tsx`, `BadgeCard.tsx`.
- [ ] Responsive grid of 1, 2 or 3 columns. Each card shows:
  - the image at 56px
  - the title, with an "Inactive" chip
  - the rule "condition ≥ threshold", in words
  - a 2-line clamped description
  - edit and delete buttons
- [ ] Header with a "New badge" button. Empty state. Delete asks for confirmation and warns that earned badges are
  removed too.

### Dialog: badge
Sources: `A/badges-page/BadgeFormDialog.tsx`, `BadgeScopeFields.tsx`, `badge/badge.form.ts`.
- [ ] Fields:
  - `title`: required.
  - `description`.
  - `image`: media picker.
  - `condition`: select.
  - Scope: `category` (shown only for a category condition) and `role` (shown only for ROLE_GRANTED).
  - `threshold`: integer ≥1, **disabled** for ROLE_GRANTED and MANUAL.
  - `sort_order`.
  - `active`.
- [ ] Conditions kept: MANUAL and ROLE_GRANTED, plus dashapp's generic profile-complete, tenure-days,
  records-created and category-activity.
- Dropped: POD_JOIN, POD_HOST, CLUB_JOIN, POD_REFERRAL, POD_ATTEND, CATEGORY_POD_ATTEND, PLUS_ONE_POD,
  DISTINCT_CATEGORY, MONTHLY_POD_ATTEND.

### Server behaviour (`S/engagement/badge/badge.service.ts`)
- [ ] Writes need SUPER_ADMIN, CITY_ADMIN or ZONAL_ADMIN.
- [ ] `badge_id` is a slug of the title plus a base-36 time, unique.
- [ ] Progress is **computed live** per user and condition: current value against threshold, and earned
  true/false. `stampAward` writes a `user_badges` row with `awarded_at` the first time the condition is met,
  idempotently.
- [ ] `awardBadgeManually(user, badge, reason)` and `revokeBadge(user, badge, reason)` are admin mutations. MANUAL
  badges are only earned this way.
- [ ] Deleting a badge deletes its `user_badges` rows.
- [ ] Seed default badges, generic set only.
- [ ] Reads: `myBadges`, `userBadges(user)`, `myBadgeProgress`, `userBadgeProgress(user)`.
- [ ] dashapp event inputs:
  - `admin.members.*` for tenure and profile
  - role grants from the roles part
  - `*.created` events for records-created and category-activity
  - Awarding emits `admin.badges.awarded`, which Communications can notify.

### MCP
- Duncit: `engagement_badges`, `engagement_badge`, `engagement_my_badges`, `engagement_user_badges`,
  `engagement_my_badge_progress`, `engagement_user_badge_progress`, `engagement_create_badge`,
  `engagement_update_badge`, `engagement_delete_badge`, `engagement_award_badge_manually`,
  `engagement_revoke_badge`.
- [ ] dashapp: the engine CRUD on `badges`, plus `admin_user_badges(user)`, `admin_badge_progress(user)`,
  `admin_award_badge(user, badge, reason)` and `admin_revoke_badge(user, badge, reason)`.

### Gaps
- No `user-badges` module, award engine, progress, manual award or revoke, or cascade on delete.
- No sort order and no seed.
- The user-details page needs a badges tab; that tab belongs to the user-details part.

---

## 9. Partner people (`partner-people`)

**Duncit routes:** `/partners`.
**Sources:**
- `A/partners-page/PartnersPage.tsx` (1 component)
- `partnersTable` in `S/access/user/user.schema.ts` (users holding partner roles)

**dashapp today:**
- Module `partners`: a partner-organization CRM with name, type, status, contact, location, owner, commission,
  agreement and notes.
- KPI: active partners. Widget: partners by type.
- **Status: shallow.** It is a different concept: Duncit lists *people* who hold partner roles.

- [ ] Read-only table of people who hold any role flagged as a partner role:
  - Columns: partner (name, with email or phone under it), type chips (one per partner role, with an enum
    filter), phone, joined date.
  - Default sort: joined, descending.
  - Clicking a row opens the user details (`/users/:id`).
  - Source: `A/partners-page/PartnersPage.tsx`.
- [ ] dashapp: add an `isPartner` boolean on roles (roles part), and
  `GET /api/o/{org}/admin/partner-people?q&page&sort&f.role`.
- Dropped: the Duncit role types HOST, VENUE_OWNER, ECOMM_MANAGER and CLUB_ADMIN.
- [ ] MCP: Duncit has `users_partners_table`. dashapp needs `admin_list_partner_people`.
- [ ] Gaps: no partner flag on roles, no people view, and no link from a partner organization to its people
  (optional `members` ref on `partners`).

---

## 10. Home promo rail, "Something for you" (`promo-rail`)

**Duncit routes:** `/something-for-you`.
**Sources:**
- `A/something-for-you/*` (5 files, 4 components)
- `S/content/somethingForYou/somethingForYou.{schema,resolver,service,model,validator}.ts`
- `SOMETHING_FOR_YOU_ROUTES` in `P/utils`

**dashapp today:** nothing. **Status: missing.**

### Screen: card list
Sources: `A/something-for-you/SomethingForYouPage.tsx`, `ItemRow.tsx`.
- [ ] Each row shows:
  - a portrait thumbnail, 64×88
  - the title, with a "Hidden" chip
  - the bottom text
  - the action description ("Opens /path" or "Opens https://…" or "No action")
  - the order
  - edit and delete buttons
- [ ] A new card gets `sort_order` equal to the list length. Empty state. Delete asks for confirmation.

### Dialog: card
Sources: `A/something-for-you/ItemFormDialog.tsx`, `CallToActionSection.tsx`.
- [ ] `title`: required, ≤30 characters, with a live counter.
- [ ] `image_url`: media picker (portrait crop), ≤600.
- [ ] `bottom_text`: ≤60.
- [ ] CTA toggle NONE / ROUTE / URL:
  - ROUTE: a searchable Autocomplete of known app routes (`SOMETHING_FOR_YOU_ROUTES`: label and path), free text
    allowed. Must match `^(\/[\w\-/:.]*)?$`, ≤200, required when ROUTE is chosen.
  - URL: a full `https://` address, ≤600, required when URL is chosen ("Use a full address, including https://").
- [ ] `sort_order` ≥0.
- [ ] `is_active` switch, "Show on home".
- [ ] Server errors are shown inside the dialog, which stays open.

### Server behaviour
- [ ] Reads: SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, SUPPORT_USER, WEBSITE_MANAGER. Writes: SUPER_ADMIN, CITY_ADMIN,
  ZONAL_ADMIN, WEBSITE_MANAGER.
- [ ] `publicSomethingForYou` is **public** and returns only active items that have an image, sorted.
- [ ] Each half of the CTA is required only when it is the one in use. A legacy row with no action reads as ROUTE
  if it has a path.
- [ ] dashapp: module `promo-cards` (`writes: extension`), routes `POST/PUT/DELETE /api/o/{org}/admin/promo-cards`,
  and `GET /api/o/{org}/admin/public/promo-cards`. The route list is an app-settings list, or a `routes` field on
  the website portal.

### MCP
- Duncit: `website_something_for_you_items`, `website_public_something_for_you`,
  `website_create_something_for_you_item`, `website_update_something_for_you_item`,
  `website_delete_something_for_you_item`.
- [ ] dashapp: the engine `list_records` and `get_record` on `promo-cards`, plus `admin_create_promo_card`,
  `admin_update_promo_card` and `admin_delete_promo_card`, with the CTA rules.

---

## 11. App settings: formats, time and sign-up age (`app-settings`)

**Duncit routes:** `/settings` (sections Appearance, Display formats, Time source, Minimum age).
**Sources:**
- `A/SettingsPage.tsx`, `A/settings-page/AppearanceSection.tsx`, `A/settings-page/DisplayFormatsSection/*`,
  `A/settings-page/TimeSourceSection.tsx`, `A/settings-page/time-source.ts`, `A/settings-page/MinAgeSection.tsx`
- `S/platform/settings/settings.{schema,resolver,service}.ts`

**dashapp today:**
- Custom section `app-settings` is `web/src/AppSettings.tsx` (163 lines).
- Fields: dateFormat and timeFormat (presets or custom), timeZone (9 zones), currency, weekStart, minSignupAge,
  and chatPortals and appsPortals.
- `check_app` in `settings.rs` validates the format pattern and the time zone.
- **Status: shallow.**

- [ ] Appearance: a local dark-mode toggle (this browser only, not saved to the server). dashapp `ThemeToggle`
  covers this; add it to the page for parity. Source: `A/settings-page/AppearanceSection.tsx`.
- [ ] Display formats. Sources: `A/settings-page/DisplayFormatsSection/{DisplayFormatsSection,FormatFields}.tsx`,
  `constants.ts`.
  - Date presets: `dd MMM yyyy`, `dd/MM/yyyy`, `MM/dd/yyyy`, `yyyy-MM-dd`, `EEE dd MMM yyyy`.
  - Time presets: `hh:mm a`, `HH:mm`, `h:mm a`, `HH:mm:ss`.
  - A "Custom pattern" option.
  - A live preview of now in the chosen pattern.
  - A typed-placeholder hint (what an input will show, e.g. `DD/MM/YYYY`).
  - A 12- or 24-hour clock hint.
  - **Save is blocked** when the pattern has tokens the date picker cannot use. Allowed: d, dd, M, MM, MMM, MMMM,
    yyyy, EEE, HH, hh, mm, ss, a.
- [ ] Time source. Sources: `A/settings-page/TimeSourceSection.tsx`, `time-source.ts`.
  - `time_zone`: a select of 9 IANA zones, or free text (validated as IANA).
  - `time_source`: SERVER / BROWSER / CUSTOM.
  - CUSTOM shows a `custom_time` datetime anchor; the server stamps `custom_time_set_at`, and the app clock runs
    from that anchor.
  - A live ticking preview of the effective time.
- [ ] Minimum age: `min_signup_age`, integer 1–120, default 18. Source: `A/settings-page/MinAgeSection.tsx`.
- [ ] Server:
  - `updateAppSettings` needs SUPER_ADMIN or TECH_MANAGER.
  - Unknown fields are passed through and known ones cleaned.
  - `setAppTimeSettings` writes the time fields.
  - `publicAppSettings` is **public** and includes `server_time`, so clients can offset their clock.
  - Source: `S/platform/settings/settings.service.ts`.
- [ ] MCP:
  - Duncit: `platform_app_settings`, `platform_public_app_settings`, `platform_update_app_settings`.
  - dashapp: `admin_get_app_settings`, `admin_update_app_settings(values, expected_version, reason)`.
- [ ] Gaps:
  - No time source (SERVER, BROWSER or CUSTOM) and no custom anchor.
  - No free-text IANA zone.
  - No picker-token check on custom patterns (dashapp `format_ok` checks shape only); verify it against the
    allowed list.
  - No live preview or clock hints.
  - No public app-settings read with `server_time`.
  - The shell's date formatting (`ui/src/format.ts`, `ui/src/dates.ts`) does not read org formats or the time
    zone.
  - Max age 120 is not enforced.
  - No MCP write tool.
- Dropped: the Venue offers section (`A/settings-page/venue-offers/*`).

---

## 12. Account deletion sweep schedule (`account-deletion-sweep`)

**Duncit routes:** `/settings` (Account deletion section, SUPER_ADMIN only).
**Sources:**
- `A/settings-page/account-deletion/{index,ScheduleFields,ScheduleSummary,RunHistoryDialog}.tsx`, `schema.ts`,
  `queries.ts`, `useAccountDeletionSettings.ts` (4 components)
- `S/access/accountDeletion/accountDeletion.{cron,scheduler,lock,notify,retention,purge,service,resolver,schema,model}.ts`

**dashapp today:**
- The tech portal has the `deletion-requests` module and a KPI for pending deletions.
- `portals/tech/server/src/deletions.rs` schedules each request by the retention days.
- `portals/tech/server/src/settings.rs` holds `retentionDays` (1–365).
- **Status: shallow.** Nothing carries out due requests, and there is no schedule, run history or "Run now".

- [ ] Retention:
  - `retention_days` 1–365, saved by its own mutation `updateAccountDeletionSettings` (TECH_REVIEW = SUPER_ADMIN
    or TECH_MANAGER).
  - The helper text says it applies to the **next** request; existing requests keep their date.
  - Source: `S/access/accountDeletion/accountDeletion.retention.ts`.
- [ ] Schedule fields (`updateAccountDeletionCron`, SUPER_ADMIN only). Source:
  `A/settings-page/account-deletion/ScheduleFields.tsx`, `schema.ts`.
  - `cron_enabled` switch; a warning alert shows when on.
  - `cron_frequency` DAILY/WEEKLY.
  - `cron_time` HH:mm.
  - `cron_weekday` 0–6 (Sunday first), shown only for WEEKLY.
  - `cron_batch_size` 1–500.
- [ ] Summary chips:
  - Next run and last run.
  - An alert with the count due now (`accountDeletionDueCount`).
  - Source: `A/settings-page/account-deletion/ScheduleSummary.tsx`.
- [ ] "Run now": a destructive confirm, disabled when nothing is due, calling `runAccountDeletionPurgeNow`. The
  toast gives the run id.
- [ ] Run history dialog. Source: `A/settings-page/account-deletion/RunHistoryDialog.tsx`.
  - A server table with columns run_id (`DUN-ADX-XXXXXX`; dashapp `ADX-XXXXXX`), started, trigger
    SCHEDULED/MANUAL, status RUNNING/SUCCEEDED/FAILED, eligible, purged, and failed (shown in red).
  - An expandable per-request results list: request id, email, outcome PURGED/FAILED, records removed, error.
  - Search on run_id and error. Filters: status, trigger. Default sort: started_at, descending.
- [ ] Job. Sources: `accountDeletion.cron.ts`, `accountDeletion.scheduler.ts`.
  - A one-minute tick; the first tick waits 2 minutes after boot.
  - `isDue` follows the schedule, catching up after downtime.
  - `claimRun`: a conditional update on `last_run_at` makes exactly one process own a window.
  - An in-process `inFlight` guard stops two manual runs at once.
  - Eligible requests are `status PENDING` and `scheduled_delete_at <= now`, oldest first, up to the batch size.
  - Each request is claimed (`purge_started_at`) before purging and released if the purge fails.
  - One failure never stops the sweep.
  - Every run writes a row, even with 0 eligible. A failure message is capped at 500 characters.
- [ ] Emails (transactional, never throw), to the email snapshot on the request:
  - `account-deletion-requested` (with the delete-on date)
  - `account-deletion-rejected` (with a note)
  - `account-deletion-completed`
  - Each includes a contact URL.
  - Source: `S/access/accountDeletion/accountDeletion.notify.ts`.
  - In dashapp these go through Communications `messages` (channel email, category transactional).
- [ ] MCP:
  - Duncit: `users_account_deletion_settings`, `users_update_account_deletion_settings`,
    `users_account_deletion_cron_settings`, `users_update_account_deletion_cron`, `users_account_deletion_due_count`,
    `users_account_deletion_runs`, `users_run_account_deletion_purge_now`.
  - dashapp (tech portal extension): `tech_deletion_schedule_get`, `tech_deletion_schedule_update`,
    `tech_deletion_due_count`, `tech_deletion_runs`, `tech_deletion_run_now(reason)`. Ask the user first.
- [ ] Gaps:
  - No schedule settings, sweep job, run records or history UI.
  - No Run now or due count.
  - No claim and lock.
  - No requested, rejected or completed emails.
- [ ] Placement: the settings UI can sit on the admin App settings page, but the job and data belong to the tech
  portal, which owns `deletion-requests`. The UI calls the tech API through its own section, or tech owns the page.
  It must not couple portals.

---

## 13. Upload settings (`upload-settings`)

**Duncit routes:**
- `/upload-settings/portals|mobile|mweb`: `A/upload-settings/UploadSettingsMovedPage.tsx`, a "moved" alert
  linking to the Uploads console `/settings/{surface}`.
- The real page: `U/upload-settings/{UploadSettingPage,SizesFormatsAccordion,CropPresetsAccordion,CompressionAccordion,AiMonitoringAccordion,PortalsUploadSettingPage,MobileUploadSettingPage,MwebUploadSettingPage}.tsx`
  (8 components).
- Server: `S/platform/uploadSetting/uploadSetting.{schema,resolver,service,model}.ts`.

**dashapp today:**
- Custom section `upload-settings` is `web/src/UploadSettings.tsx` (219 lines): tabs Portals / Mobile app /
  Web app, cards for images, videos and crop presets, and a review switch.
- Server `settings.rs` `UploadSettings::apply`, with the same clamps as Duncit.
- **Status: shallow.** The UI and rules match, but nothing applies the settings to uploads.

- [ ] Sizes and formats accordion (default expanded). Source: `U/upload-settings/SizesFormatsAccordion.tsx`.
  - `max_image_mb` and `max_video_mb`: whole numbers ≥1; the server clamps to 1–100 and 1–500.
  - Image formats: a chip Autocomplete from `jpg, jpeg, png, webp, gif, avif, heic`.
  - Video formats: a chip Autocomplete from `mp4, mov, webm, m4v, 3gp`.
  - Values are lowercased. Save is disabled if a size is invalid or a format list is empty.
  - Its own "Save sizes" button.
- [ ] Crop presets accordion. Source: `U/upload-settings/CropPresetsAccordion.tsx`.
  - Each preset: label, width × height (0–8192; `NO_CROP` locked at 0×0), and an enabled switch.
  - `default_crop_key` must be an enabled preset.
  - Save is disabled while the default is invalid or a dimension is invalid.
- [ ] Compression accordion. Source: `U/upload-settings/CompressionAccordion.tsx`.
  - `image_compression_enabled`, `image_quality` slider 1–100, `image_max_dimension` ≥320 (clamp 320–8192).
  - `video_compression_enabled`, `video_crf` slider 18–40, `video_max_height` ≥240 (clamp 240–4320).
  - Inputs are disabled when their switch is off.
- [ ] AI monitoring accordion: `ai_image_monitoring_enabled` switch. Source: `U/upload-settings/AiMonitoringAccordion.tsx`.
- [ ] Server:
  - Read: ADMIN_READ (SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, SUPPORT_USER, TECH_MANAGER, UPLOADS_MANAGER).
  - Write: SUPER_ADMIN, TECH_MANAGER, UPLOADS_MANAGER.
  - `uploadSettings(surface)` can be read by any signed-in user, for the client's own surface.
  - An unknown surface is BAD_USER_INPUT. `default_crop_key must match a crop preset`.
  - Already ported in `settings.rs`.
- [ ] Apply the settings:
  - The engine upload (`engine/src/files.rs`, `DEFAULT_SIZE_MB` 10 and `MAX_SIZE_MB` 25) must read the org's
    upload settings for the caller's surface: maximum size, allowed formats, image compression and quality and max
    dimension, video limits, and the AI review flag.
  - The media picker must offer the enabled crop presets, defaulting to `default_crop_key`.
- [ ] MCP:
  - Duncit: `platform_upload_settings`, `platform_all_upload_settings`, `platform_update_upload_settings`.
  - dashapp: `admin_get_upload_settings(surface?)`, `admin_update_upload_settings(surface, values, expected_version, reason)`.
- [ ] Gaps:
  - Settings are not enforced at upload.
  - Formats are a comma-separated text field instead of chip pickers from fixed lists.
  - Quality and CRF are number fields instead of sliders.
  - One Save for the whole page instead of a Save per accordion (acceptable).
  - No MCP tools.

---

## 14. Portal header features (`portal-header-features`)

**Duncit routes:** `/portal-app-settings`.
**Sources:**
- `A/portal-app-settings/{index.tsx,queries.ts,PortalAppSettingsTable/{PortalAppSettingsTable,FeatureCell,index}.tsx}`
  (4 components)
- `S/platform/portalMode/portalMode.{schema,resolver,service,model}.ts`

**dashapp today:**
- `app-settings` has `chatPortals` and `appsPortals` multiselects of the 16 portals, shown as checkbox cards in
  `AppSettings.tsx`.
- **Nothing reads them:** the shell (`ui/src/shell/Shell.tsx`, `AppLauncher.tsx`) shows its buttons regardless.
- **Status: shallow.**

- [ ] Table (`admin-portal-app-settings`), one row per registered portal:
  - **Portal**: the bold name, with the key and a kind chip (Portal, Website or App) under it.
  - **Link**: the URL without the scheme or a trailing slash, with an open-in-new icon, or "—".
  - **Chat with a coworker**: a switch.
  - **Apps button**: a switch.
- [ ] A row that is not a console shows "Not applicable" instead of switches.
- [ ] Switch behaviour:
  - It is disabled while its row saves.
  - Its tooltip shows On or Off.
  - It sends one flag per request.
  - The toast reads "Chat turned on for {portal}"; the table then refetches.
- [ ] Info alert explaining what the two buttons are. Default sort: kind, then name. Search on name and key.
- [ ] Server:
  - `portalModesTable` and `setPortalAppFeatures(key, chat_enabled?, apps_enabled?)` need SUPER_ADMIN or
    TECH_MANAGER.
  - Unknown keys are rejected.
  - A missing flag means true (`!== false`).
  - The registry is seeded with `$setOnInsert`.
  - The public `portalMode(key)` returns the flags to each app at load.
- [ ] dashapp:
  - Keep the two lists in `app-settings`, but render them as this table, with portal URLs from the engine
    catalogue (`engine/src/catalog.rs`).
  - Expose `GET /api/o/{org}/admin/public/portal-features?portal=x`.
  - The shell hides the Chat and Apps buttons accordingly.
- [ ] MCP:
  - Duncit: `platform_portal_modes_table`, `platform_set_portal_app_features`.
  - dashapp: `admin_portal_features`, `admin_set_portal_features(portal, chat?, apps?, reason)`.
- [ ] Gaps:
  - The flags are not applied by the shell.
  - No table view with kind and link.
  - No per-row immediate save.
  - No MCP.

---

## 15. Contact submissions (`contact-submissions`)

**Duncit routes:** none. `A/contact-submissions-page/ContactDetailsDialog.tsx` is an orphan component (1
component), and the list lives in the website console.
**Server:** `S/crm/contact/contact.{schema,resolver,service,model}.ts`.

**dashapp today:**
- The website portal module `submissions` has name, email, phone, company, subject, formType, message,
  attachments, pageUrl and status (new, in-progress, resolved, archived, spam).
- The support portal reaction `website.submissions.created` creates a ticket.
- **Status: equivalent** for the admin scope, with the small gaps below.

- [ ] Details dialog:
  - The subject as the title, and "From {name} ({email}) · {date}".
  - The message with pre-wrap.
  - Attachment thumbnails at 96px, opening in a new tab.
  - A status select NEW, IN_PROGRESS, RESOLVED or ARCHIVED, with Save.
  - The dashapp record view covers this.
- [ ] Server rules:
  - `submitContactForm` requires a captcha.
  - name ≤120, email ≤160, subject ≤200, message 5–5000, attachments ≤10 URLs.
  - On submit it creates a support ticket (dashapp: reaction ✓) and sends the "contact-received" acknowledgement
    email.
  - Roles: SUPER_ADMIN, CITY_ADMIN, WEBSITE_MANAGER.
  - Table: search name, email and subject; filter status.
- [ ] MCP:
  - Duncit: `website_contact_submissions`, `website_contact_submissions_table`, `website_submit_contact_form`,
    `website_update_contact_status`.
  - dashapp: the engine CRUD on website `submissions` covers this.
- [ ] Gaps (owned by the website part):
  - No captcha on the public submit (only the rate limiter in `portals/website/server/src/public.rs`).
  - No acknowledgement email reaction in Communications.
  - Check the length limits.

---

## Excluded (Duncit-only)

| Duncit route or part | Reason |
| --- | --- |
| `/studio-apps` (`A/studio-apps/*`, 2 components) | Duncit's own partner apps (Venue, Host, Club Admin, Brand and Gig studios) and their store listings: Duncit mobile app builds. |
| `/settings`, Venue offers section (`A/settings-page/venue-offers/*`) | Venue commercial offers for Duncit venues. |
| `/branding`, Host card and Discover card images (`A/branding-page/color-themes/HostCardSection.tsx`) | Duncit host and venue discovery cards. |
| `/branding`, Android and iOS app URLs and `app_min_supported_version` (`A/branding-page/WebsiteAssetsSection.tsx`) | Duncit's own mobile app builds and store links. |
| `/categories`, gift card artwork (`A/categories-page/GiftCardArtworkSection.tsx`) | Duncit gift cards. |
| `/categories`, group size, co-hosts and min pax (`A/categories-page/CategoryFormDialog/CoHostSection.tsx`) | Pod hosting rules. |
| `/categories`, challenge mapping (`A/categories-page/CategoryChallengeTools.tsx`) | Duncit challenges tied to pods. |
| `/categories`, delete cascade into clubs, pods, FAQs and pings | Pods and clubs domain; dashapp emits a delete event instead. |
| `/locations`, `active_club_count` and launch media for host, venue and club admin | Clubs and the partner recruitment funnels. |
| `/location-subscriptions`, AiSensy WhatsApp provider | Replaced by the Communications message pipeline; the feature itself is kept. |
| `/badges`, pod and club conditions (POD_JOIN, POD_HOST, CLUB_JOIN, POD_REFERRAL, POD_ATTEND, CATEGORY_POD_ATTEND, PLUS_ONE_POD, DISTINCT_CATEGORY, MONTHLY_POD_ATTEND) | Pods and clubs domain. |
| `/partners`, role types HOST, VENUE_OWNER, ECOMM_MANAGER and CLUB_ADMIN | Duncit partner roles; the generic "people with partner roles" view is kept. |
| `/upload-settings/portals`, `/upload-settings/mobile`, `/upload-settings/mweb` (the redirect page itself) | Only a "moved" notice; dashapp keeps the settings page in admin (group 13). |

---

## Shared building blocks still missing

These were checked against `ui/src` (kit, records, sections, shell) and `engine/src`.

### UI (`ui/src`)
- [ ] **MediaPickerField** (`P/media-picker`, `portals/admin/src/components/MediaPickerField.tsx`):
  - A URL text field with pick and open-in-new adornments and a 64px preview.
  - A dialog with tabs for device upload, stock photos and stock videos (Pexels).
  - Crop to the enabled presets, honouring the org upload settings; video compression.
  - Today there is only `FileInput`, `FileChips` and `uploadFile`.
- [ ] **ColorField**: a hex text field with a native colour swatch and validation of #rgb(a), #rrggbb(aa) and
  rgb()/rgba(). Source: `portals/admin/src/components/ColorField.tsx`.
- [ ] **IconPickerField**: searchable over all MUI icons, emoji allowed; `isImageIconValue` (data:image, http(s)
  or a leading "/"); renders an icon value anywhere. Source: `portals/admin/src/components/IconPickerField.tsx`.
- [ ] **Contrast utilities**: WCAG contrast ratio, AA 4.5 and 3.0, a contrast chip, and an image average-colour
  reader (64px canvas, opaque pixels inside the circle). Source: `A/categories-page/icon-contrast/*`.
- [ ] **GoogleFontPicker**: an Autocomplete of the 40 families, loading the font CSS for a live preview. Source:
  `A/branding-page/googleFonts.ts`.
- [ ] **DataTable for custom pages** (equivalent of `@duncit/table` `DuncitTable`):
  - server or client fetch
  - search, sort, enum, boolean and date filters, external filters
  - column chooser, saved views per `tableId`
  - row selection with bulk actions, CSV export
  - `getRowStyle` row tint, custom cell renderers, empty text
  - Today `RecordTable` is module-bound, without column chooser, saved views, bulk actions, export or tint, and
    custom pages hand-roll MUI `Table`.
- [ ] **useTabParam**: tabs kept in the URL, for pages and dialogs (`P/tabs`).
- [ ] **FormSection**: a collapsible form section with an error tint and count, and tab error badges (from
  `A/categories-page/CategoryFormDialog/FormSection.tsx`).
- [ ] **ConfirmDialog / useConfirm**: a destructive confirmation hook (`P/dialogs`). The kit has `FormDialog`
  only.
- [ ] **ColumnBrowser**: a three-column hierarchy drill-down (`A/categories-page/ColumnPanel/*`). `TreeEditor`
  exists, but not this layout.
- [ ] **Geo pickers**: a country (with flag), state and city Autocomplete over a lazy-loaded dataset (`utils/geo`).
- [ ] **Branded theme**: the shell builds its MUI theme from the org's public branding (colour theme, token
  overrides, font, mode) and applies the per-portal Chat and Apps flags.
- [ ] **Org formats in display**: `formatDate` and `formatDateTime` follow the org date and time format, the time
  zone and the time source (server-time offset).

### Engine (`engine/src`)
- [ ] **Extension MCP tools**: a hook on `Extension` (e.g. `fn mcp_tools()`) so extension-written modules (branding,
  settings, categories, promo cards, launch waitlist, badge awards) get typed read and write tools with
  `reason` and `_mcp_audit`. Today `mcp.rs` refuses those writes.
- [ ] **Scheduled jobs with run records**:
  - a per-org schedule (daily or weekly, time, weekday)
  - a claim-once lock across processes
  - catch-up after downtime
  - a run row (trigger, status, counts, per-item results)
  - "run now" with an in-flight guard
  - Today only portal-specific loops exist (`portals/marketing/server/src/jobs.rs`).
- [ ] **Batched outbound sends with per-recipient status**: emit a message request per recipient to
  Communications (email or WhatsApp) and write the status back from `communications.messages.updated`. Used by
  the launch broadcast, badge-award notices and deletion emails.
- [ ] **Upload policy enforcement**: `files.rs` reads the org's upload settings per surface (size, formats, image
  compression and quality and max dimension, video CRF and height, AI review) instead of the fixed 10 and 25 MB
  limits.
- [ ] **Public settings reads**: a convention or helper for unauthenticated GET routes that return only an org's
  public fields (branding, app settings with `server_time`, promo cards, pricing, launch status, portal features),
  with caching and rate limiting.
- [ ] **AI completion from an extension**: a typed way for a portal extension to run an AI-portal prompt (for
  zone fill, `generate.city_zones`) without coupling portals, e.g. a request/reply event or an engine client
  using the AI portal's prompt store.
- [ ] **Geocoding provider**: look up latitude and longitude from an address (Google Maps), via Integrations.
