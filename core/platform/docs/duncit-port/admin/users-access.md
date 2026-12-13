# Admin portal parity: users and access

Parity checklist for the dashapp **admin** portal, part **users-access**: everything Duncit's Admin console does for
people (users list, user details, users dashboard, real-time users, TV and share links), access (roles, super admins,
portal access requests, approvals), email validations, sign-in page appearance, and the console shell (navigation,
sign-in, profile, hub and overview dashboard).

- Duncit paths are relative to the Duncit repo root (`duncit-all/`). The repo is read-only: nothing there is changed,
  built or run. No Duncit Production MCP tool was called; MCP tool names below are read from
  `server/src/microservices/mcp/catalog/` (one tool per GraphQL field, named `<category>_<snake_case(field)>` by
  `catalog/naming.ts`; categories from `catalog/categories.ts`).
- dashapp paths are relative to `core/` of this repo.
- Status per group: **missing** (nothing in dashapp), **shallow** (a basic version exists, most depth missing),
  **equivalent** (same behaviour).
- Other admin parts own: branding, categories, locations, location subscriptions, membership, badges, partners,
  settings, upload settings, portal app settings, studio apps, something-for-you, contact submissions. They are not
  repeated here; where a page here reads them (badges tab, interests from categories) only the read is listed.

## Duncit-only parts dropped from this part

Kept generic; dropped and why:

- Pods, clubs, venues, hosts, club admins: overview dashboard tiles and donuts for pods/clubs/venues/hosts
  (`portals/admin/src/pages/DashboardPage.tsx`, `dashboard/*`), the host-categories editor in the roles dialog
  (`user-details-page/HostCategoriesSection.tsx`, `SET_HOST_CATEGORIES`, `USER_HOST_PROFILE`), VENUE account health
  (`myVenueHealth`, `venueHealth`), venue/host onboarding surveys (`UserSurveysSection.tsx`), host share / commission
  payout overrides (`user.edit-guard.ts` money fields), booking KPIs on the users dashboard (`booking_users`,
  `booking_conversion`; `new_user_activation` is kept with a configurable "key action" instead of a pod booking).
- Duncit coin and pet store: coin balance tile and coin ledger (`UserFinanceSection/coinColumns.tsx`), coins
  redeemed/earned payment columns, the pet owner field and `pet_owners` breakdown, Pod Shop orders tab
  (`UserShopOrders/*`).
- Duncit mobile app builds: studio app sign-in sliders (Venue, Host, Club Admin, Brand Studio, Gig Jobs) and the store
  downloads panel of the real-time board (App Store / Play Console figures). The generic platform split (android / ios
  / web) of registrations and active sessions is kept.
- Ecomm / warehouse approval types (`ECOMM_BRAND_CHANGE`, `ECOMM_PRODUCT_CHANGE`, `WAREHOUSE_APPROVAL`) and the
  partner-role grant emails / onboarding sync in `user.roles.ts`.
- Duncit role catalogue (`HOST`, `VENUE_OWNER`, `CLUB_ADMIN`, `REGIONAL_CLUB_ADMIN`, …) and Duncit-only consoles in
  `constants/portalAccess.ts` (venues, clubs, club-admins, hosts, pods, ecomm-portal, loyalty, gig-jobs, challenge,
  intel, simulator). dashapp maps roles to its own portal catalogue.
- First-time "Send Credentials to Admin" (`seedSuperAdmin`, captcha) on the sign-in page: dashapp bootstraps platform
  admins from `PORTAL_ALLOWED_EMAILS` and the super-admin's "Give admin access" with emailed temporary passwords.

---

## Group 1: shell-navigation — console shell, navigation, search, sign-in, profile

Routes: every route of `portals/admin/src/App.tsx` (shell part), `/login`, `/profile`, `*`.
Sources: `portals/admin/src/App.tsx`, `main.tsx`, `apollo.ts`, `theme.ts`, `config/app-config.ts`,
`config/url-configs.ts`, `components/AppShell.tsx`, `lib/session.ts`, `adminSession.ts`, `pages/LoginPage.tsx`,
`components/SendAdminCredentials.tsx`, `components/ResponsiveDialog.tsx`, `components/PhoneExtensionField.tsx`,
`components/DateField.tsx`, `components/DateTimeField.tsx`, `components/MediaPickerField.tsx`,
`components/BankAccountVerificationSection.tsx`, `forms/validation/bankAccount.ts`, `utils/countries.ts`,
`utils/geo.ts`, `constants/portalAccess.ts`; shared `packages/shell` (AppShell, PortalLoginPage, ProfilePage,
PageErrorBoundary, useTranslation, useFullscreen, useWakeLock), `packages/user-context`.
Size: 10 components in `components/` plus the shell package pieces.

### Routes and layout
- [ ] Route table (`portals/admin/src/App.tsx`): `/login` outside the shell; `/live/:token` outside sign-in (Group 10);
      `/tv/users` signed in but without chrome (Group 9); every other page inside `AppShell` and wrapped in its own
      `PageErrorBoundary` so one broken page never blanks the console.
- [ ] Redirects (`App.tsx`): `*` → `/hub`; `/email-validations` → `/email-validations/dashboard`; `/login-pages` →
      `/login-pages/duncit` (dashapp: first configurable app).
- [ ] Detail and sub-routes the console relies on: `/users/:user_id` (with `?tab=`), `/users/realtime`, `/tv/users`,
      `/live/:token`, `/email-validations/dashboard`, `/email-validations/logs`, `/login-pages/:app`
      (`App.tsx`). dashapp's router only knows `/o/:org/:section` (`platform/ui/src/PortalApp.tsx`).

### Access
- [ ] Required roles for the console: SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, SUPPORT_USER, FINANCE_USER, overridable
      by `VITE_REQUIRED_ROLES` (`config/app-config.ts`); `hasAppAccess` / `accessDeniedMessage` / `onDenied` signs
      the person out with the denial message (`lib/session.ts`, `components/AppShell.tsx`).
- [ ] Token and colour-mode keys per console (`admin_token`, `colorModeKey`) (`config/app-config.ts`).
- [ ] Place-scoped staff (City / Zonal admin) see only their city / zones on every users screen (server `readScope`
      in `server/src/modules/access/user/user.resolver.ts`). dashapp needs an equivalent "scope" on the member.

### Navigation (`config/app-config.ts`)
- [ ] Two-level navigation with group headings and nested items: Dashboard; User Management (Users Dashboard,
      Real-Time Dashboard, All Users, Roles); Partners; Studio apps; Membership (Plans, Subscribers); Catalog
      (Categories, Locations, Subscribe for location); Engagement (Badges, Something for you); Approvals; Portal
      Access; Email Validations (Dashboard, Logs); Upload Settings; Login Pages (one item per app); System (Branding,
      Settings, Portal App Setting). Items of this part: Users Dashboard, Real-Time Dashboard, All Users, Roles,
      Approvals, Portal Access, Email Validations › Dashboard / Logs, Login Pages.
- [ ] Global search box (`searchItems`) that finds pages by title and keywords, e.g. Users Dashboard: insights,
      analytics, last active, data issues, duplicate, missing email/phone; Real-Time: live, tv, active now,
      registrations, downloads, share link; Roles: rbac, permissions, access; Portal Access: portal, access, request,
      jump, console, grant, role; Email Validations dashboard/logs keywords (`config/app-config.ts`).
- [ ] Links to sibling consoles from config (`config/url-configs.ts`): member web URL (`mwebUrl`), Uploads console
      (`uploadsUrl`), Tech console (`techUrl`).

### Sign-in and profile
- [ ] Sign-in page (`pages/LoginPage.tsx` → `PortalLoginPage`): console login image, redirect to `/hub` after
      sign-in or to `?redirect=`, raw server error text shown, access check after sign-in. dashapp: sign-in is the
      super-admin SSO (`dashapp_sso`), so only the "deny with a message when the member cannot open admin" and the
      `?return=` redirect must match.
- [ ] Profile page `/profile` (`packages/shell` ProfilePage with `adminSession.ts`): `ADMIN_ME` fields and
      `UPDATE_ADMIN_PROFILE` (`updateMyProfile`), display name helper `getAdminDisplayName` used by the hub greeting.
      dashapp: profile lives in the super-admin (`portal/src/pages/Profile.tsx`); the portal user menu must link to it.
- [ ] Excluded: "Send Credentials to Admin" captcha helper (`components/SendAdminCredentials.tsx`, `seedSuperAdmin`).

### Shared console pieces used by this part
- [ ] `ResponsiveDialog` (`components/ResponsiveDialog.tsx`): Dialog on desktop, swipeable bottom sheet on mobile with
      a drag handle, title, close button and an actions footer (used by the approvals review dialog).
- [ ] `PhoneExtensionField` (`components/PhoneExtensionField.tsx` + `utils/countries.ts`): country dialling code
      select beside a number field (used by create user and profile contacts).
- [ ] `DateField` (`components/DateField.tsx`): date picker field (create user DOB, activity day delete).
- [ ] `MediaPickerField` (`components/MediaPickerField.tsx`): pick from the media library or upload, with folder,
      accept filter and preview (profile photo, login backdrops).
- [ ] Not used by any page (do not port unless another part needs them): `components/DateTimeField.tsx`;
      `components/BankAccountVerificationSection.tsx` with `forms/validation/bankAccount.ts` (payout method
      UPI / IMPS / NEFT, account holder, UPI id, account number, IFSC).

### Server, MCP
- [ ] Server: the console's session (`me`), role gate per console (`server/src/modules/portals/portalAccess.service.ts`
      `hasPortalAccess`, `PORTAL_GATE_EXEMPT_KEYS`).
- [ ] MCP: no tools for the shell itself; `authTypeDefs` is not exposed (`catalog/categories.ts`).

### dashapp today
- Shell: `platform/ui/src/shell/Shell.tsx` (header, one-level section list with group headings, drawer under 900px),
  `AppLauncher`, `OrgSwitcher`, `UserMenu`, `ThemeToggle`; sections come from `platform/portals/admin/portal.json`.
- Status: **shallow**. Gaps: no global page search with keywords; no nested navigation items; no detail / sub-routes
  (`/o/:org/:section/:id`, TV, public share route); no profile link; no per-section error boundary check; no place
  scope for members; no ResponsiveDialog, phone-with-code field or media-library picker in `@dashapp/platform-ui`.

---

## Group 2: hub-dashboard — landing hub and overview dashboard

Routes: `/hub`, `/dashboard`.
Sources: `portals/admin/src/pages/HubPage.tsx`, `pages/hub-page/TypingWelcome.tsx`, `components/ModuleIcon.tsx`,
`pages/DashboardPage.tsx`, `pages/dashboard/SummaryTiles.tsx`, `pages/dashboard/CountsBySuperCategoryGrid.tsx`,
`pages/dashboard/queries.ts`; `packages/dashboard` (DuncitDashboard), `packages/ui` (StatCard).
Server: `server/src/modules/platform/analytics/analytics.schema.ts` (`dashboardTotals`).
Size: 5 components.

### Hub (`HubPage.tsx`)
- [ ] Rearrangeable widget board `dashboardId="admin.hub"`: every module tile is a widget (default 3 per row, w 4,
      h 3, min 3×3); the layout each person saves is theirs (`packages/dashboard`).
- [ ] Typing greeting "Welcome <name>" (65 ms per character, caret, screen readers get the whole text once)
      (`hub-page/TypingWelcome.tsx`, name from `ADMIN_ME`).
- [ ] Subtitle "Pick a module to get started…".
- [ ] Module tiles: Dashboard → `/dashboard`, User Management → `/users`, Catalog → `/categories`, Engagement →
      `/badges`, System → `/branding`; each with accent colour, module icon (`components/ModuleIcon.tsx`), overline
      "Module", title, description, hover lift, whole tile clickable.

### Overview dashboard (`DashboardPage.tsx`)
- [ ] Rearrangeable board `dashboardId="admin.overview"`, title and subtitle, page-level filter in the header that
      drives every widget (Duncit: super category select).
- [ ] Summary tiles (`dashboard/SummaryTiles.tsx`, `queries.ts`): Users total → `/users`, Support tickets open
      (generic, kept); Pods, Clubs, Venues, Hosts (Duncit-only, dropped). Tile: label, value ("…" while loading),
      icon box with accent, link.
- [ ] Counts by top-level category widget (`dashboard/CountsBySuperCategoryGrid.tsx`): doughnut (68% cutout, themed
      tooltip, hidden from screen readers) plus one card per category with count; "Total N" in the widget header;
      empty text. Duncit feeds pods/clubs (dropped); keep only if dashapp has a generic "records by category" need.

### Server, MCP
- [ ] `dashboardTotals(super_category_slug)`: users_total, support_tickets_open, support_tickets_total (generic);
      pods/clubs/venues/hosts totals (dropped).
- [ ] MCP: `analytics_dashboard_totals`. dashapp: the engine `summary` tool covers KPI reads.

### dashapp today
- `platform/ui/src/sections/OverviewSection.tsx` with `kpis` and `widgets` of `portal.json`.
- Status: **shallow**. Gaps: no hub of module tiles with greeting; no rearrangeable / per-person saved layout; no
  page-level filter driving all widgets; KPI tiles do not link to their list.

---

## Group 3: users-list-create — All users list and create user

Route: `/users`.
Sources: `portals/admin/src/pages/UsersPage.tsx`, `pages/users-page/columns/columns.tsx`, `columns/cells.tsx`,
`columns/issues.tsx`, `columns/index.tsx`, `users-page/CreateUserDialog.tsx`, `users-page/create-user.form.ts`,
`users-page/create-user/create-user.form.ts`, `create-user/create-user.types.ts`, `users-page/helpers.tsx`,
`users-page/queries.ts`; `packages/table` (DuncitTable), `live-users/share/ShareLiveLinkButton.tsx`.
Server: `server/src/modules/access/user/user.schema.ts`, `user.resolver.ts`, `user.admin.ts`, `user.validator.ts`,
`user.data-issues.ts`, `user.activity.ts`, `user.roles.ts`, `user.constants.ts`, `user.edit-guard.ts`,
`server/src/modules/access/userAudit/*`.
Size: 7 components.

### List screen (`UsersPage.tsx`, `columns/*`)
- [ ] Header "Users" with the Share live link icon button (opens the share dialog of Group 10 with "all members,
      today").
- [ ] Server-paged table `usersTable(query: TableQueryInput)` with search, sort, filters, page size, column chooser
      (hide / show), saved table state per table id.
- [ ] Columns: User (avatar with initials, full name, email with Validate email button, Google account email under
      it); Data issues (enum MISSING_NAME, MISSING_EMAIL, MISSING_PHONE, DUPLICATE_EMAIL, DUPLICATE_PHONE,
      CONTACT_MISMATCH; red chips; filterable, not sortable); Contact (phone with code, city · zone); Roles (enum
      chips, filterable); Role (hidden, single role filter); Login method (GOOGLE / EMAIL / OTP chip + last login
      date); Status (ACTIVE "Active", INACTIVE "Inactive", SUSPENDED "Blocked"); Google account (hidden); City
      (hidden); Zone (hidden); Last login (hidden); Platforms used (enum ANDROID / IOS / WEB icons, filterable, not
      sortable); Last activity (date, admin time zone aware); Created (date).
- [ ] Default sort `created_at desc`; search over first name, last name, email, phone (`USER_TABLE_CONFIG` in
      `user.admin.ts`); sorts and filters allowlisted there (status, roles, city, zone, platforms_used,
      last_activity_at, created_at, data_issues…).
- [ ] Row tint: rows with any data issue get a red background (alpha 0.14) (`UsersPage.tsx` `getRowStyle`).
- [ ] Row click opens `/users/:user_id`.
- [ ] Toolbar action "Create user".
- [ ] Empty state text.

### Create user dialog (`CreateUserDialog.tsx`, `create-user/create-user.form.ts`, `helpers.tsx`)
- [ ] First name (required, person-name pattern), last name (required, person-name pattern).
- [ ] Email (optional, email format; hint: a welcome email is sent).
- [ ] Phone: dialling code (default +91) + number (required, digits 6–15).
- [ ] Date of birth (required, a past date).
- [ ] Password (required, 8–128; "Generate" makes a 12-character password from the browser CSPRNG; show / hide).
- [ ] Roles (multi-select, at least one, default USER).
- [ ] City, Zone (optional, ≤80).
- [ ] Submit disabled while invalid; server errors shown in the dialog; list refetches after create.

### Server behaviour
- [ ] Read roles: SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN, SUPPORT_USER; create / update: SUPER, CITY, ZONAL; role
      changes only SUPER_ADMIN (`assertMayAssignRoles`, `ROLE_ASSIGNERS`) (`user.resolver.ts`, `user.constants.ts`).
- [ ] Place scope: City / Zonal admins list and open only their own city / zones (`readScope`).
- [ ] Staff-only fields: `data_issues`, `last_activity_at`, `platforms_used` (`user.resolver.ts`).
- [ ] Create: email unique ("Email already in use"), phone unique ("This phone number is already registered to
      another account"), all-zero placeholder phone refused, password hashed, username generated, roles written in one
      transaction (`replaceUserRoles`; ZONAL_ADMIN gets one scope row per zone, CITY_ADMIN a city scope), welcome
      email + WhatsApp `USER_WELCOME` (`welcomeNewAccount`), audit "create" row (`user.admin.ts`, `user.roles.ts`).
- [ ] Data issues computed on live accounts only; numbers compared on the number alone; placeholder zeros count as
      empty (`user.data-issues.ts`).
- [ ] Platforms used and last activity captured from request headers (surface / platform / user agent), written at
      most once per 5 minutes per account and platform (`user.activity.ts`).
- [ ] Validation limits (`user.validator.ts`): phone `^\d{6,15}$`, extension `^\+?\d{1,5}$`, person-name pattern.

### MCP
- Duncit: `users_users`, `users_users_table`, `users_create_user`.
- dashapp must expose: list / get / create users with the same filters (status, role, data issue, platform, city,
  date ranges), plus `users.data_issues` read.

### dashapp today
- No users module. `platform/ui/src/sections/MembersSection.tsx` lists organization members read-only (email, role,
  portals) via `GET /api/o/:org/members`; members are invited in the super-admin
  (`portal/src/components/platform/MembersCard.tsx`).
- Status: **missing**. Gaps: a `users` module (extension-written) for the organization's people with profile,
  status, roles, data issues, platforms, last activity; server-paged table with column chooser, enum / date filters,
  row tint, saved state; create dialog with password generator; welcome message through Communications events;
  uniqueness rules; place scope.

---

## Group 4: user-details-profile-roles — user details: header, summary, profile, roles, interests, badges

Route: `/users/:user_id` tabs `profile` (default), `interests`, `access`, `badges` (`?tab=` in the URL).
Sources: `portals/admin/src/pages/UserDetailsPage.tsx`, `user-details-page/UserDetailsPage.tsx`,
`UserDetailsTabs.tsx`, `UserHeader.tsx`, `UserSummaryCard.tsx`, `ProfileForm.tsx`, `AddressFields.tsx`,
`ContactFields.tsx`, `ProfileDemographicsReadout.tsx`, `RolesDialog.tsx`, `RolesSection.tsx`, `DeleteUserDialog.tsx`,
`DraggableDialogPaper.tsx`, `UserInterestsSection.tsx`, `UserBadgesSection.tsx`, `useUserDetailsState.ts`,
`queries.ts`, `user-profile.form.ts`, `user-profile/user-profile.form.ts`, `user-profile/user-profile.types.ts`;
dropped `HostCategoriesSection.tsx`. Shared: `packages/tabs` (useTabParam), `packages/ui` (BackHeader,
PlatformIcons), `packages/location`, `packages/category`, `constants/portalAccess.ts`.
Server: `user.admin.ts`, `user.edit-guard.ts`, `user.roles.ts`, `user.validator.ts`,
`server/src/modules/access/role/role.schema.ts`, `server/src/modules/engagement/badge/badge.schema.ts`.
Size: 15 components (of the 48 in `user-details-page`).

### Page shell
- [ ] Loading spinner, error alert, "user not found" alert (`UserDetailsPage.tsx`).
- [ ] Tabs in this order, scrollable, synced to `?tab=`, each tab mounted only when shown: profile, interests,
      access, badges, verification, surveys, health, activity, contact-logs, campaigns, whatsapp,
      payment-refund-logs, change-logs, admin-change-logs, chats (`UserDetailsTabs.tsx`); shop-orders dropped.
- [ ] Toast after each action (3 s Snackbar).

### Header (`UserHeader.tsx`)
- [ ] Back to `/users`; breadcrumb "Users / Details"; title = full name, else email, else id; platform icons.
- [ ] Buttons: Call (opens contact dialog, CALL), Email (EMAIL), Activate (when not ACTIVE), Deactivate (when not
      INACTIVE), Block / Unblock (Unblock when SUSPENDED), Delete.
- [ ] Status change toast "Status set to X" (`useUserDetailsState.ts`).

### Summary card (`UserSummaryCard.tsx`)
- [ ] Avatar 96 px with initial; "Update photo" through the media picker (folder `/users`), saved at once.
- [ ] Name, status chip, "Verified" chip when the email is verified.
- [ ] Rows: Email (+ Validate email button), Phone, WhatsApp, City, Zone, Assigned city, Assigned zones, Created,
      Updated, Last activity (admin time zone, "No activity"), Platforms (all platform icons, used ones dark).

### Profile form (`ProfileForm.tsx`, `user-profile/user-profile.form.ts`, `ContactFields.tsx`, `AddressFields.tsx`)
- [ ] First name (required, person-name pattern); last name (optional, pattern; blank is not sent).
- [ ] Email (optional, email; hint: contact address, no OTP sent).
- [ ] Phone code + number pair; WhatsApp code + number pair (optional, digits, max 15); a pair is set or cleared
      together.
- [ ] Address: State (autocomplete of Indian states) → City (free-solo autocomplete loaded per state, disabled until
      a state is picked; changing state clears city) → Pincode `^[0-9A-Za-z -]{3,12}$`. dashapp: country-aware
      cascade (country → state → city) from the Locations module.
- [ ] Zone (≤80), Assigned city (≤80), Assigned zones (comma list ≤500, saved as a list).
- [ ] Profile photo URL (media picker, ≤1000); Bio (multiline ≤500).
- [ ] Read-only demographics: gender (kept), pet owner (dropped) (`ProfileDemographicsReadout.tsx`).
- [ ] Status select ACTIVE / INACTIVE / SUSPENDED ("Blocked").
- [ ] Validation on change; Save enabled only when dirty and valid; contacts always sent (blank clears)
      (`toUpdateUserInput`).

### Roles (`RolesSection.tsx`, `RolesDialog.tsx`, `DraggableDialogPaper.tsx`)
- [ ] Access tab: role chips, "Manage roles" button, warning when the user has no role.
- [ ] "Portal access" dialog (draggable by its title): one card per portal with its link (opens in a new tab) and a
      switch per role of that portal; required roles locked with a "Default" chip; USER always kept and cannot be
      removed; Save writes the full set (`useUserDetailsState.ts` `toggleRole`, `saveRoles`).
- [ ] Dropped: host categories editor shown when HOST is on.

### Delete (`DeleteUserDialog.tsx`)
- [ ] Confirm "permanently removes the account. It cannot be undone."; after delete go to `/users`.

### Interests and badges
- [ ] Interests tab: chips of the person's interest categories with level label (Super / Category / Subcategory);
      empty "No survey interests saved yet." (`UserInterestsSection.tsx`).
- [ ] Badges tab: "Badges (n)" grid of badge image, title, description, awarded at (`UserBadgesSection.tsx`,
      `userBadges(user_id)`). In dashapp the badges module is another admin part; this is a read of awards by person.

### Server behaviour
- [ ] Update: blank contact = unset; phone verified flag reset only when the number changes; WhatsApp verified time
      reset only when its number changes; uniqueness errors as on create; audit diff per tracked field; session of
      the person refreshed (`publishSession`) (`user.admin.ts`).
- [ ] Status notifications only when crossing ACTIVE: `USER_ACCOUNT_REACTIVATED` / `USER_ACCOUNT_SUSPENDED` (email +
      WhatsApp) (`user.admin.ts`).
- [ ] Delete: soft delete (`deleted_at` + INACTIVE) with related rows removed in one transaction; SUPER / CITY only;
      nobody deletes themselves (`user.admin.ts`, `user.resolver.ts`).
- [ ] Edit guard: admin rank SUPER 3 / CITY 2 / ZONAL 1, an admin only manages people below their own rank; assigned
      city / zones rules (`user.edit-guard.ts`).
- [ ] Role changes: SUPER_ADMIN only; adding or removing SUPER_ADMIN sends access granted / revoked email; privileged
      roles need a verified phone and 2FA (`user.roles.ts`, `PRIVILEGED_ROLE_KEYS`).

### MCP
- Duncit: `users_user`, `users_update_user`, `users_delete_user`, `users_assign_user_roles`, `users_add_user_role`,
  `users_remove_user_role`, `engagement_user_badges`.
- dashapp must expose: get / update / delete user, set status (domain action with notification), assign / remove
  roles, read interests and badges of a user.

### dashapp today
- Nothing: no user record page, no record detail route, no tabs.
- Status: **missing**. Gaps: detail route with URL tabs; header actions; summary card; profile form with address
  cascade and code + number pairs; status transitions with notifications; soft delete; role assignment from admin
  roles to people (dashapp roles are a permission matrix with no assignment); rank-based edit guard.

---

## Group 5: user-details-trust — verification, account health, change logs

Route: `/users/:user_id?tab=verification|health|change-logs|admin-change-logs`.
Sources: `user-details-page/UserVerificationTab.tsx`, `UserVerificationsSection.tsx`, `VerificationCells.tsx`,
`VerificationKycDetail.tsx`, `verificationQueries.ts`, `UserHealthSection/UserHealthSection.tsx`,
`UserHealthSection/HealthScoreCard.tsx`, `UserHealthSection/AdjustHealthDialog.tsx`,
`UserHealthSection/AdjustmentRow.tsx`, `UserHealthSection/queries.ts`, `UserChangeLogsSection/index.tsx`,
`UserChangeLogsSection/columns.ts`, `UserChangeLogsSection/cells.tsx`, `UserChangeLogsSection/options.ts`;
`packages/verification/src/logs-mui/logColumns.tsx` (VerificationLogsTable).
Server: `server/src/modules/access/verification/*`, `server/src/modules/access/accountHealth/*`,
`server/src/modules/access/userAudit/*`.
Size: 10 components.

### Verification tab
- [ ] One row per type: IDENTITY, ADDRESS, EMAIL, PHONE, WHATSAPP, AADHAAR, PAN, BANK_ACCOUNT
      (`UserVerificationsSection.tsx`, `userVerificationsTable`). Columns: Type (enum), Status (NOT_SUBMITTED "Not
      verified", PENDING "Under review", APPROVED, REJECTED, VERIFIED_BY_APP), Details, Review.
- [ ] Details cell (`VerificationKycDetail.tsx`): masked number with reveal, document link, registered name, check
      state chips IN_PROGRESS / MATCHED / MISMATCH / FAILED, vendor INVALID / ERROR states.
- [ ] Review cell (`VerificationCells.tsx`): reject reason box + Approve / Reject only when PENDING and reviewable
      (IDENTITY, ADDRESS, AADHAAR, PAN; BANK_ACCOUNT only when the bank check is MISMATCH); EMAIL / PHONE / WHATSAPP
      show "No review needed".
- [ ] Verification log of the person (`UserVerificationTab.tsx` → VerificationLogsTable, `logColumns.tsx`): When,
      Check (action), Document (type), Vendor, Outcome chip, Mode (test / live), Message (+ last 4), By; the Person
      column is dropped on a single person.
- [ ] Server rules (`verification/*`): review only APPROVED / REJECTED, no upsert, reviewable types only, bank only
      when PENDING + MISMATCH; every review logged (action REVIEW, vendor MANUAL); read roles ADMIN_ROLES; vendors
      are providers (SANDBOX, CASHFREE, SUREPASS, RAZORPAY, MSG91, AISENSY, MANUAL). India KYC types (AADHAAR, PAN)
      are provider-backed options in dashapp, not hard-coded.

### Account health tab
- [ ] Score card (`HealthScoreCard.tsx`): circular score coloured by band (RED < 40, YELLOW < 70, GREEN), "Base ·
      Admin adjustment · Final / 100", Adjust button.
- [ ] Adjustment history (`AdjustmentRow.tsx`): ± chip, remark, by, when, appeal status chip, waived ones struck
      through, edit and delete with confirm.
- [ ] Adjust dialog (`AdjustHealthDialog.tsx`): Decrease / Increase toggle, amount 1–100 (default 5), remark ≤500
      ("the user sees this"), projected score clamped 0–100; edit projects from the baseline without this adjustment.
- [ ] Server (`accountHealth/*`): base 100; delta a non-zero integer −100..100; waived adjustments excluded; roles
      SUPER / CITY; system penalties (`applySystemPenalty`); appeals decided by Legal with in-app + email notice
      (appeal flow belongs to Legal; admin shows its status).

### Change logs tabs
- [ ] Two scopes, two tables with their own table ids: USER (changes by anyone) and ADMIN (changes by staff)
      (`UserChangeLogsSection/*`, `userChangeLogsTable(user_id, scope, query)`).
- [ ] Columns: Field / data name (label + path), Old data, New data, Action (CREATE / UPDATE / DELETE chips),
      Created date, Last updated date, Updated by (USER / ADMIN / SYSTEM; hidden in ADMIN scope), Updated by name /
      id, Source (NATIVE, MWEB, ADMIN_PORTAL, PORTAL, SERVER "System").
- [ ] Server (`userAudit/*`): diff per tracked field (identity, contact, location, address, preferences, status,
      roles, zones, city, deleted_at; pet profile and payout overrides dropped), actor type, actor name, source.

### MCP
- Duncit: `users_user_verifications`, `users_user_verifications_table`, `users_verification_logs_table`,
  `users_review_verification`, `users_user_account_health`, `users_adjust_health`, `users_edit_adjustment`,
  `users_delete_adjustment`, `users_user_change_logs_table`.
- dashapp must expose: list verifications of a user, review (approve / reject with reason), verification log, health
  read / adjust / edit / delete adjustment, change log by user and scope.

### dashapp today
- None. Engine events carry `changed` keys but not old / new values (`platform/engine/src/records.rs`).
- Status: **missing**. Gaps: verification records and review; KYC provider adapters (Integrations); health score with
  adjustments; field-level audit with old / new values, actor type and source.

---

## Group 6: user-details-activity — last activity, app time, activity heatmap, journey

Route: `/users/:user_id?tab=activity`.
Sources: `user-details-page/UserLastActivityCard.tsx`, `UserAppTimeSection/UserAppTimeSection.tsx`,
`UserAppTimeSection/AppTimeTiles.tsx`, `UserAppTimeSection/AppTimeChart.tsx`, `UserAppTimeSection/queries.ts`,
`UserActivitySection.tsx`, `ActivityJourneyDialog.tsx`, `ActivityJourneyChart/ActivityJourneyChart.tsx`,
`ActivityJourneyChart/JourneySteps.tsx`, `ActivityJourneyChart/helpers.ts`, `queries.ts`
(`USER_ACTIVITY_YEAR`, `DELETE_USER_ACTIVITY_DAY`, `DELETE_USER_ACTIVITY_YEAR`, `USER_CLICKSTREAM`).
Server: `server/src/modules/platform/analytics/analytics.schema.ts`, `server/src/modules/platform/analytics/product/product.schema.ts`
(`userAppTime`).
Size: 9 components.

- [ ] Last activity card: last activity time (admin time zone, "No activity") and platforms
      (`UserLastActivityCard.tsx`).
- [ ] App time tiles (`AppTimeTiles.tsx`): today, last 7 days, last 30 days, this month, average per active day
      (with active days of 30), average per session, average per active month (12 months), lifetime (since first
      day); lifetime facts: sessions, days, average.
- [ ] Platform shares ios / android / web / mweb.
- [ ] App time chart (`AppTimeChart.tsx`): bars daily (30) / monthly (12) toggle; tooltip time + sessions; empty when
      lifetime sessions is 0.
- [ ] Yearly activity heatmap (`UserActivitySection.tsx`): levels 0, 1–2, 3–5, 6–10, >10 visits; year select from
      available years; "N visits recorded in YEAR"; click a day to open its journey.
- [ ] Delete a day (date picker) and delete a year, each with confirm (`deleteUserActivityDay`,
      `deleteUserActivityYear`).
- [ ] Journey dialog (`ActivityJourneyDialog.tsx`, `userClickstream(user_id, date, limit 500)`): filters by page and
      action; hourly line chart; top 5 pages bars; journey steps strip (max 12); event list with type chip, platform,
      time, category slug, title, path, link, metadata summary (source · pointer · viewport).

### MCP
- Duncit: `analytics_user_activity_year`, `analytics_user_clickstream`, `analytics_delete_user_activity_day`,
  `analytics_delete_user_activity_year`, `analytics_user_app_time`.
- dashapp must expose: activity year, day journey, app time, delete day / year (with a reason).

### dashapp today
- The analytics portal records product events, but admin has no per-person view and no subject index of events.
- Status: **missing**. Gaps: per-user activity projection (from analytics events), heatmap calendar, journey dialog,
  app-time computation, deletion of a person's activity.

---

## Group 7: user-details-communications-money — contact logs, campaigns, WhatsApp, payments, surveys, chats

Route: `/users/:user_id?tab=contact-logs|campaigns|whatsapp|payment-refund-logs|surveys|chats`.
Sources: `user-details-page/ContactActionsSection.tsx`, `ContactActionDialog/index.tsx`,
`ContactActionDialog/ContactActionFormContent.tsx`, `ContactActionDialog/contactActionDialogHelpers.ts`,
`contact-action.form.ts`, `contact-action/contact-action.form.ts`, `contact-action/contact-action.types.ts`,
`contactActionValidation.ts`, `UserCampaignsSection/index.tsx`, `UserCampaignsSection/queries.ts`,
`UserWhatsappSection/index.tsx`, `UserWhatsappSection/queries.ts`, `UserFinanceSection/index.tsx`,
`UserFinanceSection/FinanceSummary.tsx`, `UserFinanceSection/UserLog.tsx`, `UserFinanceSection/paymentColumns.tsx`,
`UserFinanceSection/queries.ts`, `UserExternalSurveysSection.tsx`; dropped `UserSurveysSection.tsx`,
`UserShopOrders/*`, `UserFinanceSection/coinColumns.tsx`. Shared: `packages/campaign-history`,
`portals/crm/src/components/social-chats/SocialChatsSection.tsx` (+ ChatListItem, ChatThread, ChatBubble,
ChatAttachment).
Server: `server/src/modules/access/user/user.contact.ts`, `user.validator.ts`,
`server/src/modules/crm/marketing/campaigns/campaign.schema.ts`, `server/src/modules/platform/whatsapp/whatsapp.schema.ts`,
`server/src/modules/finance/payment/payment.schema.ts`, `server/src/modules/survey/external/externalSurvey.schema.ts`.
Size: 13 components here + 6 shared chat components.

### Contact logs (calls and emails)
- [ ] Table (`ContactActionsSection.tsx`, `userContactActionsTable`): Type (CALL / EMAIL chip, enum filter), Target,
      Status, Notes (subject + notes + recording link), When (+ duration), Duration (hidden), Actions (delete with
      confirm); default sort created_at desc; search target / subject / notes; refresh after a save.
- [ ] Dialog "Call user" / "Email user", draggable (`ContactActionDialog/*`, `contact-action.form.ts`): target
      (read-only: code + phone, or email); subject (EMAIL only, ≤160); status required (CALL: LOGGED, CONNECTED,
      MISSED, VOICEMAIL; EMAIL: LOGGED, SENT, BOUNCED, REPLIED; default LOGGED); CALL: duration seconds 0–86400,
      recording URL http(s); notes ≤2000.
- [ ] Buttons: Start recorded call (CALL), Open dialer (`tel:`) / Open email (`mailto:?subject=`), Cancel, Save log.
- [ ] Server (`user.contact.ts`, `user.validator.ts`): target 3–254, status ≤40 default LOGGED, duration integer ≥0,
      recording URL ≤2048; recorded call bridge: the agent's phone rings first, the call is announced as recorded,
      both sides recorded from answer, recording callback sets status RECORDED with recording URL and duration;
      statuses INITIATING → INITIATED or FAILED. dashapp: calls through the Integrations portal's telephony provider.
- [ ] Note: `USER_SUPPORT_TICKETS` (contact submissions by email) is defined in `queries.ts` but not used by any tab.

### Campaigns tab (`UserCampaignsSection/*`, `packages/campaign-history`)
- [ ] Summary tiles: campaigns, opened, clicked, unsubscribed, conversions, revenue, last campaign.
- [ ] Channel filter chips with counts.
- [ ] One accordion per campaign: title, row line, outcome chip, recipient status chip; details: recipient facts,
      event timeline, clicked links, about the campaign, skipped notice (`userCampaigns`, `userCampaignSummary`,
      `userCampaignEvents(recipient_id)`).

### WhatsApp tab (`UserWhatsappSection/*`)
- [ ] Table `userWhatsappMessageLogs`: When, Message (event key), Campaign, Number, Status (SENDING, SENT, SKIPPED,
      FAILED), Reason; sort created_at desc.

### Payments and refunds tab (`UserFinanceSection/*`)
- [ ] Summary tiles: Net business (+ last paid), Paid total (+ count, failed count), Refunded total (+ count); coin
      balance dropped.
- [ ] Payments table (`paymentsTable` filtered by user): Created, IDs (gateway payment / order / refund, reference,
      invoice), Description, Total, Status (SUCCESS, PENDING, FAILED, REFUNDED), Gateway (hidden), Paid at; coin
      columns dropped.
- [ ] Refunds table (`userRefundsTable`): Refunded at, IDs, Description, Refund amount, Total, Partial, Status,
      Reason.

### Surveys tab
- [ ] External survey answers matched by the account email (`UserExternalSurveysSection.tsx`,
      `userExternalSurveyResponses`, CRM ExternalSurveysView). Venue / host onboarding surveys dropped.

### Chats tab
- [ ] The person's social direct messages, read-only: matched chats on the left, the picked thread on the right,
      empty and error states (`SocialChatsSection subject="USER"`, `socialChatHistory`).

### MCP
- Duncit: `users_user_contact_actions`, `users_user_contact_actions_table`, `users_record_user_contact_action`,
  `users_start_recorded_user_call`, `users_delete_user_contact_action`, `marketing_user_campaigns`,
  `marketing_user_campaign_summary`, `marketing_user_campaign_events`, `communications_user_whatsapp_message_logs`,
  `finance_user_finance_summary`, `finance_payments_table`, `finance_user_refunds_table`,
  `onboarding_user_external_survey_responses`.
- dashapp must expose: contact log list / record / delete, start recorded call, and per-person reads of campaigns,
  messages, payments / refunds, surveys and chats (each from the owning portal's projection).

### dashapp today
- Communications, Marketing, Finance, CRM portals exist separately; admin has no per-person view of them.
- Status: **missing**. Gaps: contact-action module and dialog; recorded call through Integrations; per-person
  projections fed by events from Marketing, Communications, Finance, CRM (no direct cross-portal reads, per the
  micro-frontend rule); campaign history timeline component.

---

## Group 8: users-dashboard — Users analytics dashboard

Route: `/users-dashboard`.
Sources: `portals/admin/src/pages/users-dashboard/UsersDashboardPage.tsx` (mounts the Analytics console page);
`portals/analytics/src/pages/entity-analytics/EntityAnalyticsPage.tsx` and `pages.ts` (`USERS_PAGE`, 16 components
in that folder: KPI tiles, trend charts, breakdowns, leaderboard, period / compare controls, target dialog);
`packages/dashboard` (DuncitDashboard).
Server: `server/src/modules/platform/analytics/entity/users.analytics.ts`, `users.breakdowns.ts`, `users.data.ts`,
`users.health.ts`, `entityAnalytics.schema.ts`, `entityAnalytics.service.ts`.
Size: 1 component here + 16 shared.

- [ ] Period select 7 / 30 / 90 / 365 days (default 30), custom from / to, compare with the previous period (or last
      year), filters city / platform / site; layout `analytics.users` rearrangeable and saved per person.
- [ ] KPI tiles with previous value, change, "higher is better" colouring, link, and editable target (TargetDialog):
      users_total, new_signups, active_users, active_devices, avg_daily_active (decimal), stickiness (% = average daily
      active / active), retention_rate (% of people active in the period before who came back), new_user_activation
      (% of new sign-ups who did the key action; Duncit: booked), phone_verified_share (%), inactive_accounts (lower
      is better), users_with_issues (lower is better, links to the list).
- [ ] Trends: user_activity (active users, active devices per day), signups, accounts_total (cumulative).
- [ ] Breakdowns: activity_frequency (1, 2–3, 4–7, 8–14, 15+ active days), top_screens, users_by_city, user_age
      (under 18, 18–24, 25–34, 35–44, 45–54, 55+), user_gender, user_language, sign_in_method, user_platforms,
      user_data_issues, last_seen (today, 1–7, 8–30, 31–90 days).
- [ ] Leaderboard most_active_members (active days, days since seen).
- [ ] Place scope: City / Zonal admins see only their members (`users.analytics.ts`).
- [ ] Dropped: booking_users, booking_conversion, pet_owners.

### MCP
- Duncit: `analytics_entity_analytics` (entity USERS).
- dashapp must expose: users analytics read (KPIs with previous, trends, breakdowns, leaderboard) for a period.

### dashapp today
- `platform/portals/admin/web/src/UsersDashboard.tsx`: members count, owners, admins, members with no portal, access
  per portal, searchable members list.
- Status: **shallow**. Gaps: every KPI above with previous-period compare and targets; trends; breakdowns; leaderboard;
  period / compare controls; saved layout; place scope.

---

## Group 9: live-users-board — Real-time users board and TV mode

Routes: `/users/realtime`, `/tv/users`.
Sources: `portals/admin/src/pages/live-users/LiveUsersPage.tsx`, `LiveUsersTvPage.tsx`, `LiveBoard.tsx`,
`LiveFilters.tsx`, `LiveStatusBar.tsx`, `KpiTiles.tsx`, `GrowthChart.tsx`, `PlatformDonut.tsx`, `LocationMap.tsx`,
`LocationTable.tsx`, `DownloadsPanel.tsx` (dropped), `Panel.tsx`, `ScreenActions.tsx`, `cityCircles.ts`,
`documents.ts`, `format.ts`, `labels.ts`, `liveFilter.ts`, `useLiveDashboard.ts`, `useLiveSignal.ts`,
`useMapsApi.ts`, `useCopyLink.tsx`, `index.tsx`.
Server: `server/src/modules/platform/analytics/liveUsers/liveUsers.schema.ts`, `liveUsers.resolver.ts`,
`liveUsers.dashboard.ts`, `liveUsers.registrations.ts`, `liveUsers.active.ts`, `liveUsers.place.ts`,
`liveUsers.window.ts`, `liveUsers.socket.ts`, `liveUsers.downloads.ts` (dropped).
Size: 19 components.

### Screens
- [ ] Page (`LiveUsersPage.tsx`): header, screen actions (copy link, open in new tab, fullscreen), Share link, TV.
- [ ] TV page (`LiveUsersTvPage.tsx`): no console chrome, full viewport height, screen kept awake (wake lock), back.
- [ ] Filters (`LiveFilters.tsx`, `liveFilter.ts`), kept in URL params: Country → State → City cascade from the
      options the server sends (city = location id), Platform ANDROID / IOS / MWEB (web), Range TODAY,
      LAST_24_HOURS, LAST_7_DAYS, LAST_30_DAYS, ALL_TIME (default TODAY).
- [ ] Status bar (`LiveStatusBar.tsx`): LIVE / RECONNECTING / POLLING / OFFLINE chip, synced at, refresh; note about
      accounts with an unknown platform.
- [ ] KPI tiles (`KpiTiles.tsx`): total registered, in range, today, active now (window minutes; "visitors
      included" hint), growth % against the previous period, registrations per platform (total, in range, active).
- [ ] Growth chart (`GrowthChart.tsx`): new users per bucket and cumulative on two axes; hour buckets for today /
      24 h, day for 7 / 30 days, month for all time.
- [ ] Platform donut with legend and percentages (`PlatformDonut.tsx`, `labels.ts` platform colours: three series,
      OTHER grey, UNKNOWN divider).
- [ ] Location map (`LocationMap.tsx`, `cityCircles.ts`, `useMapsApi.ts`): one circle per city, area by members, fit
      to bounds (Google Maps; dashapp: Integrations maps key).
- [ ] Cities table (`LocationTable.tsx`, client-side): city, state, country, total, android, ios, web, in range,
      growth %, active now; default sort total desc; 10 rows per page.
- [ ] Dropped: store downloads panel (`DownloadsPanel.tsx`).
- [ ] Live updates (`useLiveDashboard.ts`, `useLiveSignal.ts`): socket `live_users:watch` / `unwatch`, on
      `live_users:changed` re-read; poll every 60 s while live, 30 s otherwise.

### Server
- [ ] `liveUsersDashboard(filter)` (`liveUsers.schema.ts`): generated_at, zone, range, granularity, scoped,
      window_from; registrations {total, in_range, today, previous, growth_pct, unknown_platform}; platforms
      [{platform, total, in_range, today, active_now}]; active_now {people, devices, window_minutes,
      visitors_included}; growth [{at, new_users, cumulative}]; locations (≤200, largest first) [{location_id, city,
      state, country, country_code, lat, lng, total, android, ios, mweb, other, unknown, in_range, previous,
      growth_pct, active_now}]; options [{location_id, country, state, city}].
- [ ] Rules: each account counted once by sign-up platform (OTHER = made by staff or a tool, UNKNOWN = not
      recorded); TODAY compared with yesterday up to the same time, in the admin's time zone; active now = sessions
      active in the window (consenting clients only, so a floor); signed-out visitors counted by device and left out
      when narrowed to a place (`liveUsers.registrations.ts`, `liveUsers.active.ts`, `liveUsers.window.ts`).
- [ ] Roles: read SUPER_ADMIN, ANALYTICS_MANAGER, CITY_ADMIN, ZONAL_ADMIN (place only) (`LIVE_READ_ROLES`).
- [ ] Live signal (`liveUsers.socket.ts`): only sockets with a dashboard role join the room; while anyone watches, a
      cheap fingerprint (live accounts, newest sign-up, active sessions) is read on a timer; when it changes the
      cache is dropped and `live_users:changed` is sent; the socket carries a signal, never figures; the ticker stops
      when nobody watches.

### MCP
- Duncit: `analytics_live_users_dashboard`.
- dashapp must expose: live users reading with the same filter.

### dashapp today
- Nothing.
- Status: **missing**. Gaps: registration / session counting by platform and place; live push channel; TV route with
  wake lock and fullscreen; map component; dual-axis growth chart; URL-kept filters.

---

## Group 10: live-users-share-links — share links, password unlock, public board

Routes: `/live/:token` (outside sign-in); share dialog from `/users` and `/users/realtime`.
Sources: `live-users/share/ShareLiveLinkButton.tsx`, `share/ShareLinkDialog.tsx`, `share/ShareLinksList.tsx`,
`share/LinkResult.tsx`, `share/live-link/live-link.form.tsx`, `share/live-link/live-link.types.tsx`,
`share/live-link/index.tsx`, `shared/SharedLivePage.tsx`, `shared/SharedBoard.tsx`, `shared/SharedNotice.tsx`,
`shared/UnlockPanel.tsx`, `shared/linkPass.ts`, `shared/live-unlock/live-unlock.form.tsx`,
`shared/live-unlock/live-unlock.types.tsx`, `shared/live-unlock/index.tsx`.
Server: `server/src/modules/platform/analytics/liveUsers/liveLink.model.ts`, `liveLink.service.ts`,
`liveLink.input.ts`, `liveLink.access.ts`.
Size: 10 components.

### Make and manage links
- [ ] Share dialog (`ShareLinkDialog.tsx`, full screen on phones): intro; form, or the result once made; divider;
      list of links.
- [ ] Form (`live-link.form.tsx`): Label (required, 1–80, hint); Who can open: SIGNED_IN (staff with a dashboard
      role), PASSWORD, PUBLIC (only offered to SUPER_ADMIN), each with a hint; Password + Confirm (PASSWORD only, 8–100,
      show / hide, confirm must match); Expiry select 1 / 7 / 30 / 90 days (default 30; server accepts 1–90); default
      access SIGNED_IN; Cancel / Create; error alert above the fields. The link opens with the filters on screen
      (`packages/forms/src/schemas/live-dashboard-link.ts`).
- [ ] Result (`LinkResult.tsx`): success alert; short link + Copy short (or "no short link" info); full link + Copy
      full.
- [ ] Links list (`ShareLinksList.tsx`, newest first, ≤100): label, access · views · expires; state chip ACTIVE /
      EXPIRED / REVOKED; copy and revoke (only when ACTIVE); revoke confirm (destructive, busy); error on revoke
      failure; empty text; skeleton while loading.
- [ ] Copy feedback toast (`useCopyLink.tsx`).

### Open a link (`SharedLivePage.tsx`)
- [ ] Info first (`liveDashboardLinkInfo(token)`: access, label, filter, state, expires_at; no figures).
- [ ] Ended notices: LINK_EXPIRED, LINK_REVOKED, FORBIDDEN; not found notice (`SharedNotice.tsx` centred card).
- [ ] SIGNED_IN link without a session: "Sign in" notice with `/login?redirect=/live/<token>`.
- [ ] PASSWORD link without a pass: unlock panel (`UnlockPanel.tsx`, `live-unlock.form.tsx`; large text for TV
      remotes, show / hide); wrong password and "too many attempts" messages.
- [ ] Pass kept per link in the browser until it expires (≤ a week, never past the link); dropped and asked again on
      PASSWORD_REQUIRED (`linkPass.ts`).
- [ ] Shared board (`SharedBoard.tsx`): starts from the link's filters (viewer may change them), re-reads every 30 s,
      TV layout on large screens, wake lock; codes that end the board vs network blips that only show Offline.

### Server
- [ ] Input (`liveLink.input.ts`): label 1–80, password 8–100 only for PASSWORD, expires_in_days 1–90 integer,
      filter (range, country ≤80, state ≤80, location id, platform), strict; all problems returned field by field.
- [ ] Create (`liveLink.service.ts`): PUBLIC only SUPER_ADMIN; random 24-byte token; password hashed; expiry =
      now + days; short link made through the short-link service (failure logged, long link still works).
- [ ] List / revoke: SUPER_ADMIN, ANALYTICS_MANAGER (`LIVE_SHARE_ROLES`); revoke is idempotent, records who and when.
- [ ] State: REVOKED if revoked, EXPIRED when past expiry, else ACTIVE.
- [ ] Unlock: 10 wrong tries per 15 minutes per address; right password returns a pass (signed with a purpose-only
      key, bound to the link and its password version) with its expiry (`liveLink.access.ts`).
- [ ] Open: checks state, pass for PASSWORD, session + share role for SIGNED_IN; view counted at most once a minute
      per link (view_count, last_viewed_at); every reading re-checks the link.

### MCP
- Duncit: `analytics_live_dashboard_links`, `analytics_create_live_dashboard_link`,
  `analytics_revoke_live_dashboard_link`; denylisted on purpose: `liveDashboardLinkInfo`, `unlockLiveDashboard`,
  `sharedLiveUsersDashboard` (`catalog/denylist.ts`).
- dashapp must expose: list / create / revoke share links (create PUBLIC needs the top role).

### dashapp today
- Nothing. Extensions can add `public_routes` (`platform/engine/src/extension.rs`) but there is no share-link piece.
- Status: **missing**. Gaps: share-link model, password pass, rate-limited unlock, public route outside SSO, view
  counting, short links (Marketing), shared board page.

---

## Group 11: roles-super-admins — Roles and super admins

Route: `/rbac/roles`.
Sources: `portals/admin/src/pages/RolesPage.tsx`, `pages/roles-page/RolesTable.tsx`, `roles-page/RoleEditDialog.tsx`,
`roles-page/SuperAdminsManager.tsx`, `roles-page/queries.ts`, `roles-page/types.ts`, `roles-page/role/role.form.ts`,
`roles-page/role/role.types.ts`, `constants/portalAccess.ts` (`PORTAL_ACCESS`, `portalForRole`).
Server: `server/src/modules/access/role/rbac.schema.ts`, `rbac.*`, `role.schema.ts`, `user.roles.ts`,
`user.constants.ts`.
Size: 4 components.

- [ ] Page: Super admins card, roles table, role edit dialog; delete confirm "Delete role KEY?" (`RolesPage.tsx`).
- [ ] Roles table (`RolesTable.tsx`, `rolesTable`): Key, Name, Portal (link to the console the role opens, from
      `portalForRole`; not sortable / filterable), Description, Type (System / Custom), Created; actions edit and
      delete (delete disabled for system roles: "System (locked)"); default sort key asc; search key / name /
      description.
- [ ] Role dialog (`RoleEditDialog.tsx`, `role/role.form.ts`): Key (slug pattern, ≤60, disabled when editing, hint),
      Name (required 2–120), Description (multiline ≤500), permissions list.
- [ ] Super admins (`SuperAdminsManager.tsx`): search people (≥2 characters, existing admins left out) → grant
      (toast "welcome email was sent"); chips of current super admins with remove → confirm → revoke; the root admin
      cannot be removed; warning "Never share your admin account".
- [ ] Server: create / update / delete SUPER_ADMIN only; key upper-cased; "Role key exists" conflict; system roles
      cannot be deleted; defaults seeded from the role catalogue (`rbac.*`); grant / revoke admin access with access
      granted / revoked emails; root admin cannot be revoked (`user.roles.ts`).

### MCP
- Duncit: `users_roles`, `users_roles_table`, `users_role`, `users_public_roles`, `users_create_role`,
  `users_update_role`, `users_delete_role`, `users_grant_admin_access`, `users_revoke_admin_access`.
- dashapp must expose: roles CRUD plus permission matrix set, grant / revoke organization admin.

### dashapp today
- `platform/portals/admin/web/src/Roles.tsx` (role list, permission matrix none / view / edit / manage per portal,
  role dialog: name, key, description, status; system roles locked), `server/src/rbac.rs`, `routes.rs`
  (`POST roles`, `PUT roles/{id}`, `PUT roles/{id}/permissions`, `DELETE roles/{id}`, `GET access?keys=`);
  organization owners / admins are set in the super-admin (`portal/src/components/platform/MembersCard.tsx`).
- Status: **shallow**. Gaps: roles table with search / sort / created / type columns and portal link; role assignment
  to people (no link from members or users to admin roles); permission levels are not enforced by the other portals;
  super-admins card in the admin portal (grant / revoke with email, root locked); MCP domain tools (roles are
  extension-written, so generic MCP writes refuse them).

---

## Group 12: portal-access-requests — Portal access requests

Route: `/portal-access`.
Sources: `portals/admin/src/pages/portal-access-page/PortalAccessPage.tsx`, `PortalAccessTable.tsx`, `columns.tsx`,
`helpers.ts`, `queries.ts`, `index.tsx`.
Server: `server/src/modules/portals/portalAccess.service.ts`, `portalAccess.schema.ts`,
`server/src/modules/approval/*` (type PORTAL_ACCESS).
Size: 4 components.

- [ ] Inbox of approval requests pinned to type PORTAL_ACCESS (`approvalRequestsTable`); status toggle Pending
      (default) / Approved / Denied / All.
- [ ] Columns: Requester (name + email), Portal (name of the target portal), Requested at, Reviewed at (hidden),
      Status (enum), Actions (Approve / Deny with confirm dialogs; decided rows show the reviewer's name); search;
      toasts.
- [ ] Requester side (`portalAccess.service.ts`): `myPortalAccess` lists every console with key, name, URL,
      has_access, can_request, required roles, latest request status; `requestPortalAccess` refuses unknown portals,
      portals that cannot be requested (admin and gate-exempt), when access is already held, or a request is already
      pending; creates the request "Portal access — NAME" with summary and details Portal / Portal URL / Grants role.
- [ ] Decision: approving needs a role assigner (SUPER_ADMIN); approve adds the first required role of the portal and
      sends the "access approved" email; deny sends the "access declined" email (`modules/approval`).

### MCP
- Duncit: `users_my_portal_access`, `users_request_portal_access`, `users_approval_requests_table`,
  `users_approve_request`, `users_deny_request`.
- dashapp must expose: my portal access, request access, list requests, approve / deny.

### dashapp today
- None: portal access is set by owners / admins in the super-admin; members cannot ask for a portal.
- Status: **missing**. Gaps: "request access" from the app launcher for a portal the member cannot open; request
  type `access` in admin approvals with the grant applied on approve (super-admin member portals updated through an
  event); approve / deny emails through Communications.

---

## Group 13: approvals-inbox — Approvals

Route: `/approvals`.
Sources: `portals/admin/src/pages/approvals-page/ApprovalsPage.tsx`, `ApprovalsTable.tsx`, `ApprovalsToolbar.tsx`,
`ReviewDialog.tsx`, `ReviewDetails.tsx`, `columns.tsx`, `helpers.ts`, `queries.ts`, `index.tsx`,
`components/ResponsiveDialog.tsx`.
Server: `server/src/modules/approval/approval.schema.ts`, approval model / service / resolver.
Size: 7 components.

- [ ] Status toggle Pending (default) / Approved / Denied / All (`ApprovalsToolbar.tsx`).
- [ ] Server-paged table (`ApprovalsTable.tsx`, `columns.tsx`): Subject (name + email), Kind (chip), Type (hidden,
      humanised), Source portal, Requested by, Requested at, Reviewed at (hidden), Status, Action "Review"; row click
      opens the review; search over title, summary, subject name / email, requester name; sort and filter on type,
      status, kind, source portal, subject name, requester name, portal (target), reviewed at, created at.
- [ ] Review dialog (`ReviewDialog.tsx`, `ReviewDetails.tsx`, ResponsiveDialog): status chip, kind and source portal
      chips, summary, details as label / value list; when decided, an alert "STATUS by reviewer · time" + notes;
      Close; Deny in two steps (first shows a required reason box, then "Confirm deny" enabled once a reason is
      typed); Approve (disabled while denying); error alert; success toast.
- [ ] Server: statuses PENDING / APPROVED / DENIED; fields source_portal, title, summary, details [{label, value}],
      target_id, payload JSON, kind, subject user id / name / email / phone, meeting_id, requested_by (+ name),
      reviewed_by, reviewed_at, review_notes; review roles SUPER_ADMIN, CITY_ADMIN, ZONAL_ADMIN; decided once
      (atomic update on PENDING, "already reviewed"); nobody approves their own (raised by them or about them);
      denying one's own is allowed; refused attempts are logged; per-type side effects on approve / deny.
- [ ] Dropped types: ECOMM_BRAND_CHANGE, ECOMM_PRODUCT_CHANGE, WAREHOUSE_APPROVAL (and their mutations
      `submitEcommChangeRequest`, `approveWarehouseRequest`, `denyWarehouseRequest`, `myEcommChangeRequests`,
      `warehouseApprovalRequests`).

### MCP
- Duncit: `users_approval_requests`, `users_approval_requests_table`, `users_approve_request`, `users_deny_request`.
- dashapp must expose: list (with status / type / source filters), get, raise, approve, deny (with notes).

### dashapp today
- `platform/portals/admin/web/src/Approvals.tsx` (status toggle, table of title / source portal, type, from, asked,
  due, status; first 100 rows; review dialog; denial needs a reason), `server/src/approvals.rs` (decided once, not
  your own, notes ≤2000), `routes.rs` (`POST approvals`, `POST approvals/{id}/decide`), `portal.json` module
  `approvals` (types access / purchase / expense / change / document / other; attachment; due date).
- Status: **shallow**. Gaps: paging past 100, search, sort, column filters, hidden columns; subject column (name +
  email), kind chip, requested-by name, reviewed-at; details as label / value list and payload; two-step deny UX;
  responsive bottom-sheet dialog; per-type side effects on approve (e.g. access grant) and decision emails through
  Communications; MCP approve / deny tools (module is extension-written).

---

## Group 14: email-validations — Email validation logs and dashboard

Routes: `/email-validations/dashboard`, `/email-validations/logs`.
Sources: `portals/admin/src/pages/email-validations/EmailValidationLogsPage.tsx`, `columns.tsx`,
`ValidationResultDialog.tsx`, `queries.ts`, `EmailValidationsDashboardPage.tsx` (mounts
`portals/analytics/src/pages/entity-analytics/EntityAnalyticsPage.tsx` with `EMAIL_VALIDATIONS_PAGE`), `index.ts`;
`packages/shell` (EmailValidateButton, EmailVerdictChip, EmailCheckList, EmailValidationResult,
EmailValidationProvider).
Server: `server/src/modules/platform/emailValidation/emailValidation.schema.ts`, `emailValidation.service.ts`,
`emailValidation.filters.ts`, `emailValidation.checks.ts`, `emailValidation.resolver.ts`,
`server/src/modules/platform/analytics/entity/emailValidations.analytics.ts`, `emailValidations.data.ts`.
Size: 4 components here + the shell email-validation pieces + the shared analytics page.

### Logs
- [ ] Server-paged table `emailValidationsTable` (`EmailValidationLogsPage.tsx`, `columns.tsx`): Email; Verdict
      (VALID / RISKY / INVALID chip, enum filter); Checks ("7 of 9" passed of those that ran; not sortable); Portal
      (enum of every staff console); Source (Single / Bulk / Re-validation); Suggestion (hidden); Checked by;
      Checked at (date); row menu View / Re-validate. Default sort created_at desc; search email, checker email,
      portal; empty text.
- [ ] Result dialog (`ValidationResultDialog.tsx`): email, per-test result list (or the running check list),
      error alert; Re-validate (adds a new row pointing back at the one shown, then shows the new result and refreshes
      the table); Close.
- [ ] Validate button and verdict chip on every email shown in any console (`EmailValidateButton`, user list and
      user summary card).

### Dashboard (`emailValidations.analytics.ts`)
- [ ] KPIs with previous period: ev_validations, ev_unique_emails, ev_valid_rate (%), ev_valid, ev_risky (lower is
      better), ev_invalid (lower is better), ev_revalidations, ev_typos (lower is better); each links to the logs.
- [ ] Trends: ev_verdicts (valid / risky / invalid per day), ev_activity (validations and re-validations per day).
- [ ] Breakdowns: ev_by_verdict, ev_by_portal, ev_failed_checks (per test), ev_by_source.
- [ ] Leaderboard ev_top_portals: validations, valid, risky, invalid, valid rate.
- [ ] Period 7 / 30 / 90 / 365, compare, targets, saved layout (shared analytics page).

### Server
- [ ] Tests in order: SYNTAX, MAIL_SERVER, SMTP_CONNECTION, MAILBOX_EXISTS, MAILBOX_ENABLED, INBOX_HAS_SPACE,
      NOT_CATCH_ALL, NOT_DISPOSABLE, NOT_ROLE_ACCOUNT; passed null when an earlier test failed; UNKNOWN status reads
      RISKY; typo suggestion.
- [ ] `validateEmail(email, portal)`: anyone who can open the named console (portal gate), member / partner apps
      refused; empty email refused; logged with portal, source SINGLE, checker.
- [ ] `revalidateEmail(id)`: SUPER_ADMIN; earlier row kept; new row `revalidated_from`, portal admin.
- [ ] Table: SUPER_ADMIN only; verdict filter mapped to the statuses it covers; portal filter matches legacy rows
      without a portal as CRM (`emailValidation.filters.ts`).

### MCP
- Duncit: `platform_email_validations_table`, `platform_validate_email`, `platform_revalidate_email`,
  `analytics_entity_analytics` (entity EMAIL_VALIDATIONS).
- dashapp must expose: validate, re-validate, list checks, stats.

### dashapp today
- `platform/portals/admin/web/src/EmailValidations.tsx` (check dialog; dashboard with period 7 / 30 / 90, totals by
  verdict with %, checks per day bars, by portal table; log with search, verdict filter, paging; result dialog with
  re-check), `server/src/email.rs` (same nine tests, statuses, suggestion, SMTP with timeout), `routes.rs`
  (`POST email-validations`, `POST email-validations/{id}/revalidate`, `GET email-validations/stats?days=`).
- Status: **shallow** (closest of this part). Gaps: "7 of 9" checks column, source column (single / bulk /
  re-validation), hidden suggestion column, portal / source / date filters and sort; separate Dashboard and Logs
  routes; KPIs unique emails, valid rate, re-validations, typos with previous-period compare; re-validation trend;
  by-source breakdown; top-portals leaderboard; 365-day period; validate button available in every other portal
  (calling admin's API); bulk source.

---

## Group 15: login-pages — Sign-in page appearance per app

Routes: `/login-pages/:app` (`duncit` kept as "member app"; `venue`, `host`, `club`, `brand`, `gig` dropped).
Sources: `portals/admin/src/pages/login-pages/index.tsx`, `apps.ts`, `duncit/index.tsx`,
`duncit/duncit-login.form.tsx`, `duncit/duncit-login.schema.ts`, `duncit/duncit-login.types.tsx`,
`duncit/queries.ts`, `studio/index.tsx`, `studio/studio-login.form.tsx`, `studio/studio-login.types.tsx`,
`studio/queries.ts`; `packages/forms/src/schemas/studio-login-slides.ts`; `components/MediaPickerField.tsx`.
Server: `branding` / `updateBranding` (login fields), `studioLoginSlides` / `updateStudioLoginSlides`
(`server/src/modules/platform/settings/studioLoginSlides.ts`).
Size: 7 components.

- [ ] One page per app (sidebar lists them); unknown app redirects to the first; title "Login pages · NAME" and intro
      (`login-pages/index.tsx`, `apps.ts`).
- [ ] Member app backdrop (`duncit/*`): two switches, each with its asset: background image (image picker) and
      background video (video picker); an asset survives its switch being turned off; nothing required (both off =
      built-in gradient); saves only these four fields; toast "Saved"; load error alert; skeleton.
- [ ] App slider (`studio/*`, `studio-login-slides.ts`): ordered list of up to 8 https image URLs picked from the media
      library; move up / move down / remove per slide; add (disabled when full); Save only when dirty; empty list =
      the app's own pictures. In dashapp this applies to dashapp-built apps' sign-in screens (generic), not Duncit's
      studios.

### MCP
- Duncit: `platform_branding`, `platform_update_branding` (login fields), `platform_studio_login_slides`,
  `platform_update_studio_login_slides`.
- dashapp must expose: get / set sign-in appearance per app.

### dashapp today
- None (sign-in is the super-admin SSO page; Branding in admin is another part).
- Status: **missing**. Gaps: per-app sign-in backdrop (image / video with switches) and slider; reading it from the
  super-admin sign-in page and from generated apps.

---

## Excluded routes

| Route | Reason |
| --- | --- |
| `/login-pages/venue` | Venue Studio is a Duncit mobile app build (venues). |
| `/login-pages/host` | Host Studio is a Duncit mobile app build (hosts). |
| `/login-pages/club` | Club Admin Studio is a Duncit mobile app build (club admins). |
| `/login-pages/brand` | Brand Studio is a Duncit mobile app build (ecomm brands). |
| `/login-pages/gig` | Gig Jobs is a Duncit mobile app build. |
| `/users/:user_id?tab=shop-orders` | Pod Shop orders (pet store / pods commerce). |
| `/login` (Send Credentials to Admin) | `seedSuperAdmin` first-time helper; dashapp bootstraps admins via `PORTAL_ALLOWED_EMAILS` and the super-admin. |
| `/dashboard` (pods / clubs / venues / hosts widgets only) | Duncit domain counts; the page itself is kept (Group 2). |
| `/users/realtime` (store downloads panel only) | App Store / Play Console figures of Duncit mobile builds; the board is kept (Group 9). |

## Shared building blocks missing in dashapp

Checked against `platform/ui/src` (records, sections, kit, charts, shell) and `platform/engine/src` (http, records,
aggregate, mcp, extension, events). Only what is missing:

### ui
- **Record details page**: route `/o/:org/:section/:id` with header (back, breadcrumb, title, action buttons), summary
  card and URL-synced tabs (`?tab=`) that mount on demand. Needed by user details (Groups 4–7).
- **Data table parity with DuncitTable**: server paging plus column chooser / hidden columns, per-column enum
  multi-select and date-range filters, saved state per table id, row click, row tint rule, row menu column, toolbar
  actions, refetch handle, client-side mode. `RecordTable` / `ModuleToolbar` only do search, select / boolean filters,
  sort and paging.
- **Rearrangeable dashboard grid** with per-person saved layout, bare widgets and fit-content heights (hub, overview,
  users and email dashboards).
- **Entity analytics page**: period 7 / 30 / 90 / 365 and custom, compare with previous / last year, KPI tiles with
  previous, change, higher-is-better and target dialog, trends, breakdowns, leaderboard.
- **Charts**: dual-axis line (growth + cumulative), doughnut with legend percentages, yearly activity heatmap
  calendar, hourly line + top-N bars for journeys. `SpecChart` / `TrendChart` cover simple bar / line / doughnut only.
- **Map** with sized circles per place and fit-to-bounds (maps key from Integrations).
- **ResponsiveDialog** (bottom sheet on phones), **draggable dialog paper**, **confirm dialog** (destructive, busy).
- **Form fields**: phone with dialling code, country → state → city cascade, password with generator and show / hide,
  media-library picker (image / video, folder), ordered image list (move up / down / remove, max N).
- **Global page search** in the shell with keyword index, nested navigation items, profile link.
- **TV / screen helpers**: fullscreen, wake lock, copy link with toast, open in new tab, live status chip.
- **Email validate button and verdict chip** usable from any portal (calls the admin API through the platform
  client), plus the per-test result list.
- **Campaign history timeline** (summary tiles, channel chips, per-campaign accordion with event timeline).
- **Chat thread viewer** (list of conversations + message bubbles with attachments, read-only).

### engine
- **Field-level audit**: old / new value per changed field, actor type (user / admin / system), actor name and source,
  queryable per record and scope. Events carry only `changed` keys today.
- **Extension MCP tools**: let a portal extension register domain tools (approve / deny, assign roles, set status,
  revalidate, create share link). Generic MCP write tools refuse extension-written modules (`engine/src/mcp.rs`).
- **List query operators**: `in` / `ne` / date `between` / multi-value enum filters and sort on any allowlisted field
  in `GET /m/:module` (today `f.<field>` equality).
- **Analytics with compare**: KPI previous-period values, targets, leaderboards and arbitrary breakdown buckets in
  `aggregate.rs` (today count / sum / ratio KPIs and group / trend widgets).
- **Live push channel** (SSE or WebSocket) with a change-signal ticker that only runs while someone watches.
- **Share links**: token, access (signed-in / password / public), hashed password, purpose-bound pass, rate-limited
  unlock, expiry, revoke, view counting, public route outside SSO.
- **Custom role enforcement across portals**: admin roles' per-portal levels (view / edit / manage) applied by every
  portal's access check, and role assignment to members carried in the `superadmin.member.upserted` payload.
- **Member scope**: a place (city / zones) on a member that portals apply to lists and analytics.
- **Subject index of events**: read all events about one person (email) across portals for per-person tabs, fed by
  the event bus rather than cross-portal calls.
- **Interval jobs in extensions** (timers for tickers, expiry sweeps).
