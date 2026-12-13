# Marketing: Social Accounts and Social Calendar (Duncit parity checklist)

Scope: Duncit's `portals/marketing/src/pages/social-accounts-page` and `portals/marketing/src/pages/social-calendar-page`, plus the components, lib, config, `packages/*` code and server modules they use. Other page folders of the Marketing portal (campaigns, inbox/chats, approvals, activity, integrations settings, pod promos) are covered by other checklists and are only linked here.

Target stack: Rust (`portal-engine` extension in `portals/marketing/server`, Integrations for network calls), React 19 + MUI 9 web on `@dashapp/platform-ui`, MCP from the engine.

Path prefixes used in every line:

| Prefix | Path |
| --- | --- |
| `SAP/` | `duncit-all/portals/marketing/src/pages/social-accounts-page/` |
| `SCP/` | `duncit-all/portals/marketing/src/pages/social-calendar-page/` |
| `SRV/` | `duncit-all/server/src/modules/crm/marketing/social/` |
| `INTEL/` | `duncit-all/server/src/modules/crm/marketing/socialIntel/` |
| `MCPD/` | `duncit-all/server/src/microservices/mcp/` |
| `I18N/` | `duncit-all/packages/i18n/src/bundles/` (exact labels: `marketing.ts` keys `social`, `socialCalendar`, `planner`, `socialIntel`, `profileLinks`, `socialSettings`, `socialPicker`, `socialMentions`, `socialHashtags`, `socialTasks`, `socialGuard`, `socialWebhooks`, `autoReplies`; `marketing-planner.ts`; `marketing-post-insights.ts`; `marketing-social-guide.ts`) |
| `MKT/` | `dashapp.cloud/core/platform/portals/marketing/` |
| `INT/` | `dashapp.cloud/core/platform/portals/integrations/` |
| `ENG/`, `UI/` | `dashapp.cloud/core/platform/engine/src/`, `dashapp.cloud/core/platform/ui/src/` |

Size: social-accounts-page has 139 components (`.tsx`, not tests or `index.tsx`) and social-calendar-page has 9, so 148 in all. The folder is far over 40 components, so it is split into 18 feature groups below.

Duncit MCP naming: every GraphQL Query/Mutation field is a tool named `marketing_<snake_case(field)>` (`MCPD/catalog/naming.ts`). Hand-written tools add `marketing_get_social_post_media`, `marketing_get_social_posts_media_batch` and `marketing_get_social_video_frames` (`MCPD/tools/marketing/`). `socialPostsMedia` is on the denylist (`MCPD/catalog/denylist.ts`). These need an explicit confirmation (`MCPD/catalog/risk.ts`): `setSocialPublishingStopped`, `saveSocialPublishGuard`, `saveBrandSocialLinks`, `shareScheduledSocialPostNow`, `rescheduleSocialPosts`, `createSocialAutoReplyRule`, `updateSocialAutoReplyRule` and `registerSocialWebhook`. Field docs: `MCPD/catalog/docs/social-calendar.docs.ts`, `social-post-insights.docs.ts` and `social-profile-links.docs.ts`.

Duncit roles:
- `ROLES`/`PUBLISH_ROLES` = SUPER_ADMIN, CITY_ADMIN, MARKETING_MANAGER.
- `EDITOR_ROLES` = those three plus MARKETING_EDITOR (`SRV/social.publish.roles.ts`, `SRV/social.resolver.ts`).
- Rules, webhooks and social settings are SUPER_ADMIN or MARKETING_MANAGER only.
- dashapp maps these onto its own org roles: owner/admin = publisher/manager, member = editor.

What dashapp has today for this whole area:
- Modules in `MKT/portal.json`:
  - `channels`: name, type, network, handle, profileUrl, status connected|reconnect|error, followers, following, postsCount, tokenExpires, lastSynced, lastError, owner, monthlyBudget, active.
  - `posts`: title, a single `network`, a single `account` ref, text, one `mediaUrl`, link, campaign, status draft|pending-approval|scheduled|queued|published|failed, scheduledAt, publishedAt, postUrl, likes/comments/shares/views, labels, error.
  - `approvals`: writes extension.
  - `inbox`: comment|reply|dm, sentiment, severity, flagged, flagReason, status open|replied|done|spam.
  - `content`: editorial status idea…published.
- Custom pages in `MKT/web/src`:
  - `Calendar.tsx` is a month-only `MonthCalendar`, a "Posts this month" list, Send for approval and a Move dialog.
  - `Approvals.tsx`, `Inbox.tsx`, `Analytics.tsx`.
- Extension routes (`MKT/server/src/api_social.rs`):
  - `GET calendar`, `POST calendar/posts/:id/move`, `POST posts/:id/submit`;
  - `GET approvals/summary`, `POST approvals/:id/decide`;
  - `GET inbox/summary`, `POST inbox/:id/reply`, `POST notifications/check`.
- Jobs (`MKT/server/src/jobs.rs`) run every 5 minutes: `publish_due` (scheduled → queued) and `snapshot_followers` (copies `channels.followers`).
- Publishing goes through Integrations (`INT/server/src/dispatch.rs`, `adapters.rs::publish`): one media URL, one network per post. OAuth uses one connection per org app (`INT/server/src/oauth.rs`).
- MCP is the generic `list_records/get_record/create_record/update_record/delete_record/summary` only (`ENG/mcp.rs`).

---

## Group 1: accounts-connect (Accounts tab, connect flow, owners, setup guide)

Routes and sources:
- [ ] `/settings/social-accounts` (`SOCIAL_ACCOUNTS_PATH`, `duncit-all/portals/marketing/src/lib/routes.ts`) with the tab held in `?selectedtab=` (default `accounts`). `/social/accounts` and `/social-accounts` redirect there (`duncit-all/portals/marketing/src/App.tsx`). The nav entry is under SETTINGS › Social accounts (`duncit-all/portals/marketing/src/config/nav.ts`).
- [ ] Sources:
  - Page shell and shared helpers: `SAP/SocialAccountsPage.tsx`, `SAP/index.tsx`, `SAP/queries.ts`, `SAP/useSocialSetup.ts`, `SAP/useConnectResult.ts`, `SAP/PlatformIcon.tsx`, `SAP/SocialCells.tsx`, `SAP/AiPoints.tsx`, `SAP/copy.ts`.
  - Tab components: `SAP/accounts/*` (AccountHealth, AccountProfile, AccountRow, AccountsTab, ConnectButton, ConnectPicker, NothingFound, OwnerDialog, PlatformCard, useSocialAccountActions), `SAP/connect-picker-form/*`, `SAP/setup-guide/*` (GuideBody, SetupGuide, guide-copy, guide-prompt, setupGuide.queries).
  - Outside the page: `duncit-all/portals/marketing/src/pages/settings-page/WebhookUrlCard.tsx`.

Page shell (`SAP/SocialAccountsPage.tsx`):
- [ ] PageHeader "Social Accounts". Tabs synced to the URL, in this order: Accounts, Publish, Posts, Analytics, Monitoring, Mentions, Hashtags, Tasks, Guard, Intelligence, Ideas, Auto-replies, Webhooks, Profile links, Settings.
- [ ] Page-level `ConnectPicker`, `ComposerDialog` and `PostDetailDrawer` are mounted once, so every tab can open them.
- [ ] Picking an idea (Ideas tab) opens the composer with `{ text: ideaText(idea), idea_id }`.

Accounts screen (`SAP/accounts/AccountsTab.tsx`, `PlatformCard.tsx`):
- [ ] One `PlatformCard` per network in fixed order: Instagram, Facebook, Threads, YouTube, LinkedIn, X. 1 column, 2 on lg.
- [ ] `CONNECT_PROVIDERS` (`SAP/queries.ts`): an Instagram account can come via the INSTAGRAM or the FACEBOOK app, and a Facebook Page via FACEBOOK or INSTAGRAM. A card is "set up" when any of its providers has a configured app.
- [ ] Card body: title and "Adds: …" line.
  - With no app: warning "Not set up yet — add this network's app under Settings › Integrations" plus an Open Integrations link (`integrationsPath(category)` → `/settings/integrations?selectedtab=<category>`).
  - Otherwise the empty text "No account connected yet", or the account rows.
  - Then the "Connect" or "Connect another" button, and the `SetupGuide` at the foot.
- [ ] `ConnectButton`: with one app it connects straight away. With several it opens the menu "Connect via {name}", with a Default chip on the default app. It calls `socialConnectUrl(provider, return_to ACCOUNTS|CALENDAR, app_id, reconnect)` and sends the browser to the URL.

Account row (`SAP/accounts/AccountRow.tsx`, `AccountProfile.tsx`, `AccountHealth.tsx`):
- [ ] Shows:
  - avatar, name, status chip (CONNECTED success / EXPIRED warning / ERROR error);
  - `ExpiryChip`: warning at ≤ 7 days ("Token expires in N days"), error at ≤ 0 ("Token expired");
  - an "N comments to review" chip (`flagged_open`);
  - facts line: handle · Followers · Last synced (relative);
  - `AccountProfile`: following, media_count, bio (clamped) and website link;
  - "via {provider}" when connected through the other Meta app, the owner line (owner_name plus team count), and the app line ("App: {name}", or "app removed" when `app_id` is gone).
- [ ] `HealthLine`: "Checked {when}", plus `health_message` when `health_ok` is false.
- [ ] `MessagingLine`: `messaging_missing_permission`, `webhook_error` and `dm_error`, each with a Reconnect button when it blocks DMs.
- [ ] `last_error` is shown when the status is not CONNECTED.
- [ ] Row actions (`useSocialAccountActions.ts`):
  - Reconnect (EXPIRED), or "Sync now" (`syncSocialAccount`);
  - a "Reconnect in place" icon (Facebook/Instagram only; `reconnect=true`);
  - Set owner;
  - Open profile (new tab);
  - Disconnect.
- [ ] Disconnect confirm: "{name} stops syncing, and its posts, comments and history are removed from Duncit…" plus the reconnect hint. It is destructive and calls `disconnectSocialAccount`.

Owner dialog (`SAP/accounts/OwnerDialog.tsx`):
- [ ] Owner: a single autocomplete over portal users (`AUDIENCE_LIST_OWNERS`), nullable.
- [ ] Team: a multi autocomplete over the same users.
- [ ] Save calls `setSocialAccountOwner(id, owner_user_id, team_user_ids)`. The server refuses unknown ids.

Connect picker (`SAP/accounts/ConnectPicker.tsx`, `NothingFound.tsx`, `SAP/connect-picker-form/*`):
- [ ] Opens from `?pick=<pendingId>` on the return page.
- [ ] Loads `socialPendingConnection(id)` → `{provider, reconnect, pages_found, instagram_found, found, accounts[{key, platform, external_id, name, handle, avatar_url, connected}]}`.
- [ ] The form groups accounts by platform (avatar, name, handle).
  - New accounts start ticked.
  - Already-connected ones are ticked and disabled, with the note "Connected · will be refreshed" on a Reconnect.
  - Validation: at least one ticked. The submit reads "Connect N accounts".
- [ ] Submit calls `completeSocialConnection(id, account_keys)` → `{provider, count}`, then a success toast. An expired hold gives NOT_FOUND.
- [ ] `NothingFound` names Meta's three causes: no Page picked, no Instagram linked to the Page, or permissions declined. It uses `pages_found` and `instagram_found`.
- [ ] `useConnectResult`: toasts from `?connected&count&social_error`, then strips those params with history replace.

Setup guide (`SAP/setup-guide/*`, `I18N/marketing-social-guide.ts`):
- [ ] A "Setup guide" button at each card foot opens a DetailsDrawer: "{network} setup guide", subtitle and close.
- [ ] It loads `socialSetupGuide(provider)` lazily, only when opened, with Retry on error.
- [ ] Body:
  - "How to use" (Copy, Paste in Claude Cowork, Stay nearby);
  - "Before you start" (the network's need, being signed in, the 2FA code);
  - buttons: Copy prompt (clipboard, toast), Open console (`console_url`), Open Integrations;
  - a code block with the prompt.
- [ ] Prompt builder (`guide-prompt.ts`):
  - Facts: console, docs, the Integrations URL, the Social Accounts URL, callback URL, domain, permissions, the entry-form fields (required/secret), the webhook callback URL with objects/fields and the Webhooks tab URL, and the website/privacy/terms URLs.
  - Numbered steps per network (`GUIDE_STEPS`, `guide-copy.ts`; Meta, Threads, YouTube, LinkedIn and X each differ).
  - The rules list (`GUIDE_RULES`: sign-in stays with the person, no secrets pasted in chat, no resets, no money, leave others' apps alone, only our Pages, stop when stuck).

Server behaviour:
- [ ] `socialProviders` → per provider `{configured, category, apps[{id, name, is_default}]}`. Several apps per network are allowed (several Meta apps).
- [ ] OAuth (`SRV/social.oauth.ts`):
  - The `state` is signed and short-lived (10 min) and carries who started it, the provider and the return page.
  - X gets PKCE, with the verifier derived from the state nonce (not stored).
  - Callback: `GET /social/callback` (`SRV/social.router.ts`).
- [ ] Pending grant (`SRV/social.connect.pending.ts`):
  - Everything the grant found (Pages plus linked Instagram; channels/profiles for the others) is sealed and held for 30 minutes.
  - Only the person who started it may read or finish it.
  - Only ticked accounts are created. A connected account is refreshed only on a Reconnect.
- [ ] Tokens are sealed at rest with AES-256-GCM (`enc:v1:`) and are `select:false` (`SRV/social.tokens.ts`, `SRV/social.model.ts`). Disconnect asks the network to revoke the token (`SRV/providers/removals.ts`).
- [ ] SYNC job (`SRV/social.scheduler.ts`, `SRV/social.sync.ts`): ticks every 15 min. Each account is read at most every `sync_every_hours` (Settings, 1–24).
  - It renews a near-lapse token, then refreshes the profile, latest posts and comments on recent posts.
  - New comments go to the AI.
  - Failures land on the account row (`last_error`, `status`).
- [ ] HEALTH job, daily (`SRV/social.health.ts`):
  - A profile read per account; for Facebook Login tokens, `debug_token` too (revoked token, permissions, expiry).
  - It sets `health_ok`, `health_message` and `health_checked_at`, and flips a dead token to EXPIRED.
  - It emails the owner when the token expires within `expiry_alert_days`.
  - It renews Instagram and Threads tokens a week before they lapse.
- [ ] Permissions:
  - `socialAccounts`, `socialProviders` and `syncSocialAccount`: editors.
  - `socialConnectUrl`, `completeSocialConnection`, `socialPendingConnection`, `disconnectSocialAccount`, `setSocialAccountOwner`, `socialRedirectUri` and `socialSetupGuide`: managers.
- [ ] Notifications: token-expiry email to the owner, plus toasts on connect result.

MCP:
- [ ] Duncit: `marketing_social_providers`, `marketing_social_accounts`, `marketing_social_redirect_uri`, `marketing_social_setup_guide`, `marketing_social_connect_url`, `marketing_social_pending_connection`, `marketing_complete_social_connection`, `marketing_sync_social_account`, `marketing_disconnect_social_account`, `marketing_set_social_account_owner`.
- [ ] dashapp must expose:
  - `marketing_social_accounts` (list with health), `marketing_get_social_account`;
  - `marketing_sync_social_account`, `marketing_set_social_account_owner`, `marketing_disconnect_social_account` (confirm);
  - `marketing_social_connect_url`, `marketing_social_pending_connection`, `marketing_complete_social_connection`;
  - `marketing_social_setup_guide`.
  - Generic `channels` CRUD must not be allowed to fake a connected account: set the module to `writes: "extension"`.

dashapp today: status **shallow**.
- `channels` module (generic records, manual status/followers), and Integrations OAuth connections (`INT/server/src/oauth.rs`, one connection per app).
- Gaps:
  - Connect flow: no OAuth-to-account pick list (pending grant), no "connect via app" choice when an org has several apps, no Reconnect-in-place.
  - Sync and health: no profile/posts/comments sync job; no daily health check, debug_token or expiry email; no messaging-permission/webhook/DM error lines.
  - Account row: no owner/team (only `owner` email), no comments-to-review count.
  - Disconnect: no cascade that removes synced posts/comments with token revoke.
  - Tabbed page and guide: no tabbed Social Accounts page synced to the URL, no setup guide drawer or Claude Cowork prompt builder.

---

## Group 2: publish-calendar (calendar views, queue lists, planned post drawer, approval flow, calendar page)

Routes and sources:
- [ ] `/publish/calendar` (nav PUBLISHING › Calendar). `/social-calendar` redirects there. It is also the Publish tab of `/settings/social-accounts`.
- [ ] Sources:
  - Calendar page: `SCP/SocialCalendarPage.tsx`, `SCP/PlatformFilter.tsx`, `SCP/usePlatformParam.ts`, `SCP/ConnectAccountsDrawer.tsx`, `SCP/CalendarSettingsDrawer.tsx`.
  - Shared publish components: `SAP/publish/*` (CalendarAgenda, CalendarDayCell, CalendarHeader, CalendarItemButton, CalendarItemMenu, CalendarTable, CalendarView, ComposerDialog, PlannedPostDrawer, PostChips, PostMediaGallery, PostMediaStrip, PostTargets, PostTypeChip, PublishTab, PublishToolbar, QueueList, ScheduledPostActions, ScheduledPostCard, TargetNotes, calendar-grid, post-status, useFollowSending, usePublishActions, when-line).
  - Queries: `SAP/publish.queries.ts`.

Calendar page (`SCP/SocialCalendarPage.tsx`):
- [ ] Title "Social Calendar". Header buttons: "Calendar settings" (opens a drawer) and "Connect accounts" (opens a drawer).
- [ ] With no connected account: an info alert with a Connect action.
- [ ] `PlatformFilter` chips: All plus the 6 networks, held in `?platform=` (`usePlatformParam`, history replace). The platform is passed to every list, calendar, report and goal query.
- [ ] Renders `PublishTab platform`, ComposerDialog, PostDetailDrawer and ConnectPicker.
- [ ] `ConnectAccountsDrawer`: width 560, the AccountsTab in narrow mode, returnTo CALENDAR.
- [ ] `CalendarSettingsDrawer`: everyone may read; only `canPublish` may save. Saving refetches SocialCalendarSettings, SocialCalendar, SocialScheduledPosts, SocialQualityReport and SocialWeeklyGoals.

Publish toolbar and views (`PublishTab.tsx`, `PublishToolbar.tsx`):
- [ ] View toggle: Calendar | Queue | Awaiting approval | Drafts | Sent | Quality (Quality is group 5).
- [ ] Buttons: "Select posts" / "Stop selecting" (group 4) and "Create post" (group 3).
- [ ] `GoalProgress` chips above the calendar (group 4). The filter bar (group 4) applies to every view.

Calendar (`CalendarView.tsx`, `CalendarHeader.tsx`, `CalendarTable.tsx`, `CalendarDayCell.tsx`, `CalendarAgenda.tsx`, `calendar-grid.ts`):
- [ ] Unit toggle Month/Week/Day, with prev/next by unit and Today. The month name is the label.
- [ ] Weeks run Monday first, in the admin (org) time zone. Day keys are `yyyy-MM-dd`.
- [ ] Month view: whole weeks, with neighbouring-month days filling the first and last rows.
- [ ] Week view: the 7 days around the anchor, across a month end.
- [ ] Day view: an agenda list plus "Add a post on {day}".
- [ ] Below md: the agenda list instead of the grid.
- [ ] Laid out as a 7-column table, not an ARIA grid (the days hold buttons).
- [ ] Query `socialCalendar(from, to, platform)` over [first day, day after the last) → `SocialCalendarItem {id, kind PLANNED|PUBLISHED, at, status, text, media_url, media_count, permalink, platforms, account_names, engagement, labels, quality}`. Kind PUBLISHED covers synced posts made outside Duncit too.
- [ ] Day cell:
  - shows 3 entries, then "+N more" (expands);
  - a + button on today and future days creates a post at `suggestedTime` (an hour from now today, 10:00 on a later day);
  - it is a drop target for drag.
- [ ] Item button (`CalendarItemButton.tsx`):
  - Status stripe: DRAFT grey, PENDING_APPROVAL/SCHEDULED info, PUBLISHING/PARTIAL warning, PUBLISHED success, FAILED error.
  - Shows the time, network icons, a media-count icon, QualityChip and labels.
  - Draggable when movable; a checkbox in selection mode.
  - Tooltip "Waiting for a manager…" when PENDING_APPROVAL.
- [ ] Item menu (`CalendarItemMenu.tsx`):
  - Edit (planned, `canEdit`);
  - Duplicate (planned; copyOf, no date);
  - Reschedule (movable);
  - Move to drafts (waiting);
  - Labels (planned);
  - Quality (always);
  - Delete, or "Delete from the network" for a published item (manager);
  - no menu at all while PUBLISHING.
- [ ] State rules (`SAP/planner/planner.ts`):
  - `isPlanned` = kind PLANNED;
  - `isOut` = kind PUBLISHED, or status PUBLISHED/PARTIAL;
  - `isWaiting` = planned and SCHEDULED/PENDING_APPROVAL;
  - `isMovable` = waiting, or a planned DRAFT;
  - `isBusy` = PUBLISHING.

Queue / Approvals / Drafts / Sent lists (`QueueList.tsx`, `ScheduledPostCard.tsx`, `ScheduledPostActions.tsx`, `PostTargets.tsx`, `TargetNotes.tsx`, `when-line.ts`, `useFollowSending.ts`):
- [ ] `socialScheduledPosts(view QUEUE|APPROVALS|DRAFTS|SENT, platform)`.
- [ ] Empty texts: one per view; the Approvals view adds a body; a filtered list with no match says "No post matches these filters".
- [ ] Polls every 5 s while any post is PUBLISHING, and stops when none is (`useFollowSending`).
- [ ] Card shows:
  - a thumb (PostMediaStrip with an "N media" mark) and chips (PostChips);
  - the when-line ("Goes out {at}" / "Went out {at}" / "Not dated");
  - "Sent back: {review_note}" (drafts only);
  - the text clamped to 4 lines.
- [ ] `PostTargets` and `TargetNotes`:
  - one chip per target (account name plus network, colour by PENDING/PUBLISHED/FAILED), linking to the permalink;
  - "With @a, @b" for collaborators;
  - `TargetNotes` for failed (the error), retrying ("tries again at …") and first-comment failed.
- [ ] Card actions:
  - Open approvals (pending; link `/approvals`);
  - Edit (DRAFT/PENDING_APPROVAL/SCHEDULED);
  - Share now (SCHEDULED; publishers only);
  - Retry failed (FAILED/PARTIAL);
  - Duplicate, Reschedule, Quality;
  - Delete (not while PUBLISHING; a post already out goes through the bulk delete dialog).

Planned post drawer (`PlannedPostDrawer.tsx`, `PostChips.tsx`, `PostTypeChip.tsx`, `PostMediaGallery.tsx`):
- [ ] Opened from a calendar item or card (`usePostOpener`). A PUBLISHED-kind item opens PostDetailDrawer instead (group 7).
- [ ] Sections:
  - chips: status, media count, type Reel/Story, campaign link chip "Part of {name}" (`campaignPath`), quality, labels;
  - the actions row inline;
  - review note;
  - `PostMediaGallery` (every item in order);
  - text, per-network captions, first comment, targets.
- [ ] Once out: `PostInsights`, with `SyncedPost` under each network (group 7). Otherwise the info "Insights … once the post is out".

Approval flow (`SRV/social.publisher.ts`, `SRV/social.publish.service.ts`):
- [ ] A post with `needs_approval`, or written by a non-publisher (forced by `SRV/social.publish.resolver.ts`):
  - passes every rule and Guard check;
  - is parked as PENDING_APPROVAL under an approval run in the marketing run log (`approval_run_id`).
- [ ] The reviewer's decision:
  - Yes → SCHEDULED (sent within a minute, or at its time), with the publish run under the approval run.
  - No / changes asked → DRAFT with `review_note`.
- [ ] "Move to drafts" takes a waiting post back.

Server behaviour (publishing):
- [ ] Statuses: DRAFT → PENDING_APPROVAL → SCHEDULED → PUBLISHING → PUBLISHED | PARTIAL | FAILED. Target status: PENDING | PUBLISHED | FAILED.
- [ ] Composer modes: DRAFT (never checked), SCHEDULE (future time), NOW.
- [ ] PUBLISH job every minute (`SRV/social.scheduler.ts`):
  - `publishDue` sends due posts oldest first. Nothing is sent while the Guard stop is on.
  - `recoverStuckPosts` closes posts a restart left half-sent.
- [ ] Claiming: the SCHEDULED → PUBLISHING flip is one atomic update, so a post is never sent twice.
- [ ] Targets go out one by one. The end status comes from the targets.
- [ ] Every send is a run in the marketing run log, one step per network, and can be retried from Activity.
- [ ] Passing failures (rate limit, 5xx, timeout) retry after 5 and then 15 minutes, up to `MAX_ATTEMPTS=3`. A refusal fails at once.
- [ ] `shareScheduledSocialPostNow`: publishers only, refused while stopped.
- [ ] `retryScheduledSocialPost`: re-queues only the failed targets.
- [ ] `requeueFailed`, `publishNow` (`SRV/social.publisher.ts`).
- [ ] Before scheduling or sending now:
  - network rules (`SRV/social.rules.ts`);
  - a HEAD-only media check, which refuses 404/410 or the wrong kind (`SRV/social.media.check.ts`);
  - the IG collaborators check (`SRV/social.collaborators.ts`);
  - the Guard (group 12).
- [ ] Network adapters: `SRV/providers/{instagram,facebook,threads,linkedin,x,youtube}.publish.ts`, `SRV/social.publish.instagram.ts` (Reel waits up to 5 min, carousel, story, first comment, collaborators, cover, share to feed, audio name, trial reels), `SRV/providers/post.delete.ts`.
- [ ] Delete from network: `SRV/social.network.delete.ts` runs one step per network. Whatever a network refuses stays.
- [ ] Permissions: editors list, read and create. A non-publisher's post always needs approval; share-now is publishers only.

MCP:
- [ ] Duncit: `marketing_social_calendar`, `marketing_social_scheduled_posts`, `marketing_social_scheduled_post`, `marketing_create_scheduled_social_post`, `marketing_update_scheduled_social_post`, `marketing_delete_scheduled_social_post`, `marketing_share_scheduled_social_post_now` (confirm), `marketing_retry_scheduled_social_post`, `marketing_social_publish_check` (dry run), `marketing_decide_marketing_run` (approval decision, other checklist).
- [ ] dashapp must expose:
  - Reading: `marketing_social_calendar` (from, to, platform, tz), `marketing_list_social_posts` (view queue|approvals|drafts|sent, platform, filters), `marketing_get_social_post` (with targets).
  - Writing: `marketing_create_social_post` / `marketing_update_social_post` / `marketing_delete_social_post` (extension-checked, not generic writes).
  - Sending: `marketing_share_social_post_now` (confirm), `marketing_retry_social_post`, `marketing_check_social_post` (dry run of rules plus Guard).
  - `marketing_decide_approval`.

dashapp today: status **shallow**.
- `MKT/web/src/Calendar.tsx` is month only: posts, content, campaigns and notifications on a `MonthCalendar`, a list with Send for approval and Move (a time, or shift by days/hours/minutes).
- `api_social.rs` has calendar/move/submit/decide. `jobs.rs::publish_due` runs every 5 min (scheduled → queued). Integrations publishes and copies the result back by reaction.
- Gaps:
  - Post model: one post goes to ONE network/account, while Duncit posts carry `targets[]` across many accounts, with per-target status, permalink, error, first-comment error and retry. No PARTIAL or PUBLISHING status, and no atomic claim.
  - Calendar: no Week/Day views, no agenda on mobile, no "+N more", no per-day + with suggested time, no drag-and-drop, no stripe colours or quality/labels on items, no item menu.
  - Lists: no Queue/Approvals/Drafts/Sent views, no 5 s polling while sending, no per-target chips or notes.
  - Drawer and statuses: no planned post drawer (gallery, captions, first comment, insights), no "Sent back" review note on drafts.
  - Publishing: no retry with backoff (5/15 min, 3 attempts), no recovery of stuck posts, the publish tick is 5 min instead of 1, no HEAD media check before scheduling, no delete-from-network.
  - Approvals: no forced approval for non-publishers.
  - Calendar page: no calendar settings drawer, connect-accounts drawer or platform filter chips in the URL.

---

## Group 3: composer (create/edit post dialog and post form)

Routes and sources:
- [ ] Opened from Create post, calendar +, Edit, Duplicate, an idea (Ideas tab), campaigns (`reel_project_id`).
- [ ] Sources:
  - Dialog and form: `SAP/publish/ComposerDialog.tsx`, `SAP/social-post-form/*` (AccountPicker, ApprovalSwitch, ComposerQuality, ComposerTools, InstagramOptionsFields, PlatformChecks, PostContentFields, PostMediaField, PostOptionsFields, social-post.form, social-post.types, publish-rules, instagram-options, measureMedia).
  - Server rules: `SRV/social.rules.ts`, `SRV/social.publish.options.ts`, `SRV/social.collaborators.ts`.

Dialog (`ComposerDialog.tsx`):
- [ ] Title "Create post" / "Edit post". md width, fullScreen on xs.
- [ ] Request kinds:
  - `post` (edit an existing one);
  - `copyOf` (duplicate: everything but the date);
  - `text`, `media_url`, `scheduled_at`, `idea_id`, `reel_project_id` (prefills).
- [ ] Done toasts: "Draft saved", "Sending now", "Post scheduled"; "Sent for approval" when `needs_approval` and not a draft.
- [ ] Refetches the calendar, lists, quality report and goals.

Form fields (`social-post.types.tsx`, `blankSocialPostValues`):
- [ ] `account_ids`:
  - `AccountPicker` checkboxes, one per connected account (avatar, name, handle, network icon);
  - EXPIRED accounts are disabled with a hint;
  - required (≥1) unless DRAFT.
- [ ] `text`:
  - multiline, 5–14 rows;
  - needed if there is no media; length counted in code points per network.
- [ ] `PlatformChecks` chips under the text: per network "used/max" chars, the media count when a carousel, and the collaborator count. Each turns red when over (`platformProblems`).
- [ ] `media`:
  - `PostMediaField` → ordered `MediaListField` of URLs (upload into folder `/marketing/social`, or a library pick);
  - each item `{url, type IMAGE|VIDEO, width, height, duration_s}`, measured in the browser (`measureMedia.ts`);
  - reorder and remove.
- [ ] `post_type`:
  - select FEED | REEL | STORY; default FEED;
  - shown only when Instagram is picked; REEL = one video, STORY = one item.
- [ ] Per-network captions:
  - a switch "Write a different caption for each network", shown when more than one platform;
  - then one caption field per picked network (`captions[{platform, text}]`), each with its own limit.
- [ ] `first_comment`:
  - Instagram only and not STORY;
  - ≤ 2200 chars.
- [ ] `collaborators` (`CollaboratorsField`):
  - Instagram only;
  - ≤ 3; each a valid IG username (`@` and profile URLs stripped);
  - unique.
- [ ] Instagram options (`InstagramOptionsFields.tsx`, `instagram-options.ts`):
  - `alt_text`: when pictures; ≤ 1000.
  - Reel settings, for REEL:
    - cover picker (`cover_url`, image URL) or "cover moment" seconds (`thumb_offset_ms`, 0–900 s);
    - share to grid switch (`share_to_feed`, default true);
    - `audio_name` ≤ 100;
    - trial select off | MANUAL | SS_PERFORMANCE.
- [ ] `scheduled_at` (`DateTimeField` "When"): required for SCHEDULE; must be in the future, with 60 s grace.
- [ ] `needs_approval` (`ApprovalSwitch` "Needs approval"): forced on for non-publishers.
- [ ] `labels` (ChipsField over the settings labels, free entry): ≤ 10 per post, 40 chars each.
- [ ] `mode` DRAFT | SCHEDULE | NOW (default SCHEDULE), set by the button pressed.
- [ ] Clearing rule: when Instagram is not picked, `collaborators`, `first_comment` and `instagram{}` are cleared on submit.

Composer tools (`ComposerTools.tsx`, `ComposerQuality.tsx`):
- [ ] "Use the next free posting time": `socialNextFreeTimes(platforms, count 1)` fills `scheduled_at`. Info toast when there is none.
- [ ] Hashtag groups menu (from calendar settings): appends `#tag …` after a blank line.
- [ ] Labels ChipsField.
- [ ] "Check quality":
  - `checkSocialDraftQuality(input)`;
  - `QualityResult` inline, with "Use this text" replacing the text (group 5).

Buttons: Cancel, Save draft, then either "Publish now" / "Schedule", or with approval on "Send for approval, post at once" / "Send for approval".

Validation (`socialPostSchema`, `publish-rules.ts` = `SRV/social.rules.ts`):
- [ ] Text or media is required. Non-draft: ≥ 1 account; SCHEDULE needs a future time.
- [ ] `PUBLISH_RULES`:

  | Network | maxText | media types | required | maxMedia | carousel video | collaborators | post types | first comment |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | INSTAGRAM | 2200 | IMAGE, VIDEO | media | 10 | yes | 3 | FEED, REEL, STORY | yes |
  | FACEBOOK | 63206 | IMAGE, VIDEO | none | 10 | no | – | FEED | – |
  | THREADS | 500 | IMAGE, VIDEO | none | 20 | yes | – | FEED | – |
  | YOUTUBE | 5000 | VIDEO | media and text | 1 | – | – | FEED | – |
  | LINKEDIN | 3000 | IMAGE | text | 20 | – | – | FEED | – |
  | X | 280 | IMAGE | none | 4 | – | – | FEED | – |

- [ ] Shapes:
  - Instagram feed ratio 4:5 to 1.91:1 (±0.01);
  - IG reel video 3–900 s;
  - carousel video ≤ 60 s; story video ≤ 60 s;
  - Threads video ≤ 300 s;
  - a reel is exactly one video, a story exactly one item;
  - no first comment on a story.
- [ ] Labels ≤ 10 × 40; alt text ≤ 1000; audio ≤ 100; cover frame 0–900 s; collaborators ≤ 3, valid handles.

Server:
- [ ] `createScheduledSocialPost` / `updateScheduledSocialPost` with `SocialScheduledPostInput` {text, media, account_ids, mode, scheduled_at, idea_id, needs_approval, reel_project_id, collaborators, post_type, captions, first_comment, instagram, labels}.
  - The server's rules are final.
  - A draft is allowed to be wrong.
- [ ] Using an idea marks it USED.
- [ ] Quality auto-check runs in the background after save, when `quality_auto_check` is on (`SRV/social.quality.ts::autoCheckInBackground`).
- [ ] `socialPublishCheck(input, id)`: dry run of every rule and Guard limit.

MCP:
- [ ] Duncit: `marketing_create_scheduled_social_post`, `marketing_update_scheduled_social_post`, `marketing_social_publish_check`, `marketing_social_next_free_times`, `marketing_check_social_draft_quality`.
- [ ] dashapp must expose:
  - `marketing_create_social_post` / `marketing_update_social_post` (full input incl. targets, media list, captions, IG options, mode);
  - `marketing_check_social_post`, `marketing_social_next_free_times`, `marketing_check_social_draft_quality`;
  - `marketing_social_publish_rules` (the table, so an AI writes valid posts).

dashapp today: status **shallow**.
- The generic RecordDialog for `posts`: title, network (single), account ref, text, mediaUrl (one URL), link, campaign, status, scheduledAt, labels.
- Gaps:
  - Accounts and media: no multi-account picker, no ordered media list with upload/measure.
  - Network options: no per-network caption override, no post type, no IG options (alt text, reel cover/thumb offset, share to feed, audio, trial), no first comment, no collaborators.
  - Validation: no per-network rule table, no PlatformChecks chips, no shape checks (ratio, duration), no "draft is allowed to be wrong" split.
  - Tools: no next-free-time, no hashtag groups, no quality check, no approval switch with forced approval.
  - Submit: no mode buttons (draft / schedule / now) and none of their toasts.

---

## Group 4: planner-bulk (selection, bulk actions, filters, reschedule, labels, drag, goals)

Sources:
- [ ] Planner state and roles: `SAP/planner/planner.ts`, `SAP/planner/roles.ts`, `SAP/planner/usePlannerState.ts`, `SAP/planner/useSelection.ts`, `SAP/planner/useDropDay.ts`, `SAP/planner/usePostOpener.ts`.
- [ ] Shared UI: `SAP/planner/PlannerDialogs.tsx`, `SAP/planner/ChipsField.tsx`, `SAP/planner/GoalProgress.tsx`, `SAP/planner/labels.ts`, `SAP/planner/queries.ts`.
- [ ] Subfolders: `SAP/planner/bulk/*` (BulkBar, BulkDeleteDialog, PostProblems, useBulkChanges), `SAP/planner/filters/*` (PlannerFilterBar, filters, usePlannerFilters), `SAP/planner/labels-form/*`, `SAP/planner/reschedule-form/*`.
- [ ] Server: `SRV/social.calendar.bulk.ts`, `SRV/social.calendar.resolver.ts`, `SRV/social.calendar.times.ts`.

Selection and bulk bar:
- [ ] "Select posts" turns on selection mode: a checkbox on every calendar item and card. Selection holds up to `MAX_PICKED=100`.
- [ ] `BulkBar` (sticky) shows "N posts selected", plus:
  - "Select all shown" and Clear;
  - Check quality (group 5);
  - Reschedule (only if every picked post is movable);
  - Move to drafts (waiting);
  - Labels (planned);
  - Delete.
- [ ] Every bulk call returns `{done, failed, results[{kind, id, ok, message}]}`. `PostProblems` lists failures as "{text[0..60]}: {message}" in a dialog or alert. The toast counts done/failed.
- [ ] `BulkDeleteDialog`:
  - The checkbox "Also delete from the social networks" shows only to managers, and only when any picked post is out. Non-managers see an info "Only managers can delete from the networks".
  - A warning counts network-only (published kind) posts.
  - Delete is disabled when only network posts are chosen and the box is unticked.
  - It calls `deleteSocialCalendarPosts(posts[{kind,id}], from_networks)`.

Reschedule form (`reschedule-form/*`):
- [ ] `mode` TIME | SHIFT. Default: TIME for 1 post (prefilled with its time); SHIFT for several (+1 DAYS).
- [ ] TIME: a DateTime that must be in the future.
- [ ] SHIFT: `amount` is a whole number ≠ 0 within 1 year; `unit` is DAYS | HOURS | MINUTES.
- [ ] It sends `rescheduleSocialPosts(ids, scheduled_at | shift_minutes)`. Each post goes back through the Guard.

Labels form (`labels-form/*`):
- [ ] `add`: free chips, ≤ 10 × 40 chars.
- [ ] `remove`: a closed list built from the picked posts' labels.
- [ ] At least one of add/remove is required. Calls `labelSocialPosts(ids, add, remove)`; matching ignores capitals.

Move to drafts: `moveSocialPostsToDrafts(ids)` takes SCHEDULED/PENDING_APPROVAL back to DRAFT and closes the approval run.

Drag and drop (`useDropDay.ts`, `calendar-grid.ts::movedToDay`):
- [ ] Drop a movable post on today or a future day. It keeps its hour and minute and calls reschedule with `scheduled_at`. A past day refuses.

Filters (`filters/*`):
- [ ] `post_status`: one of the 7 statuses.
- [ ] `label`: from settings plus used labels.
- [ ] `quality`: UNCHECKED | LOW (< min) | GOOD | STALE.
- [ ] `q`: text search on the post text.
- [ ] All four are held in URL params and applied client-side to the calendar items and lists. There is a Clear filters button.

Weekly goals (`GoalProgress.tsx`):
- [ ] Chips "{network}: {published} of {goal} posted". Success when met, default otherwise. Tooltip "N more planned".
- [ ] Data: `socialWeeklyGoals` → `{platform, goal, published, planned}`.
  - `published` = synced posts this week (Mon–Mon, admin zone).
  - `planned` = waiting posts later this week.

Server behaviour:
- [ ] Bulk handles every post on its own; one failure never stops the others.
- [ ] Delete without `from_networks` removes from Duncit only. With it, a manager takes the post down on each network first; that cannot be undone.
- [ ] Rescheduling and labelling are refused for posts in the wrong state, with a message per post.
- [ ] Permissions: editors; `from_networks` is managers only.

MCP:
- [ ] Duncit: `marketing_delete_social_calendar_posts`, `marketing_reschedule_social_posts` (confirm), `marketing_move_social_posts_to_drafts`, `marketing_label_social_posts`, `marketing_social_weekly_goals`.
- [ ] dashapp must expose the same five as extension tools, with per-item results.

dashapp today: status **missing**.
- Only a single-post Move dialog (`Calendar.tsx`, `POST calendar/posts/:id/move`).
- Gaps:
  - Selection: no selection mode or bulk bar, no bulk delete (Duncit-only vs from networks), no bulk reschedule (time or shift) or bulk move to drafts.
  - Labels: no bulk labels add/remove.
  - Calendar interaction: no drag and drop, no URL-held filter bar (status/label/quality/search).
  - Results and goals: no per-item result reporting, no weekly goal chips.

---

## Group 5: post-quality (AI quality check, drawer, report)

Sources:
- [ ] Web: `SAP/planner/quality/*` (QualityChip, QualityDrawer, QualityReport, QualityResult, ReportBars, ReportPosts, ReportTiles, ScoreBar, report-period, useQualityChecks), `SAP/social-post-form/ComposerQuality.tsx`.
- [ ] Server: `SRV/social.quality.ts`, `SRV/social.quality.content.ts`, `SRV/social.quality.model.ts`, `SRV/social.quality.report.ts`.

Screens:
- [ ] `QualityChip` on items and cards: the score. Success if ≥ `quality_min_score`, warning otherwise, outlined when stale. The tooltip gives "Checked {when}".
- [ ] `QualityDrawer`:
  - `socialPostQuality(kind, id)`;
  - "Check" / "Check again" → `checkSocialPostsQuality([ref])`;
  - shows the `QualityResult`.
- [ ] `QualityResult`:
  - overall ScoreBar (0–100) and summary;
  - per parameter: name, score /10 bar, reason, "What to change" (fix);
  - "Suggested text" with "Use this text", which opens the composer with the improved text for a planned post.
- [ ] `useQualityChecks` (bulk "Check quality"):
  - batches of 5;
  - asks to confirm at ≥ 11 posts ("Every post is one AI call");
  - a LinearProgress with "x of y", then the results.
- [ ] Quality view (`QualityReport.tsx`):
  - Period toggle: BOTH (±30 days around today), LAST (past 30), NEXT (next 30). Respects the platform filter.
  - Tiles: Average quality; Posts checked "x of y"; Below {min}; Changed since the check (stale).
  - Bars:
    - "By quality parameter": average per parameter, weakest first (ReportBars);
    - "By network": average per network.
  - Lists:
    - "Improve these first": lowest scores, opening the drawer;
    - "Best posts".
  - The "Check N posts" button checks every unchecked or stale post in range (`to_check`).
  - Empty state: "No post in this period has been checked yet".

Server behaviour:
- [ ] The AI scores each parameter 0–10 (clamped). Overall = round(avg/10 × 100). Parameters the AI did not name are dropped. If none are scored: error `AI_UNREADABLE`.
- [ ] Text or media is required; images are sent to the model (`qualityImages`). The prompt comes from the AI library: `social.post_quality` and `social.post_quality.user`, task `marketing.social_post_quality`.
- [ ] Stored per `{kind, post_id}` with `judged_hash` (content plus parameters). A changed post or changed parameters make it `stale`.
- [ ] At most `MAX_CHECKS=10` per call. Each post answers on its own (`QualityCheckResult` with message).
- [ ] `checkSocialDraftQuality` stores nothing.
- [ ] Auto-check runs after save when `quality_auto_check` is on (background).
- [ ] The report is computed from stored checks only, with no AI call (`SRV/social.quality.report.ts`).
- [ ] Permissions: editors.

MCP:
- [ ] Duncit: `marketing_social_post_quality`, `marketing_check_social_posts_quality`, `marketing_check_social_draft_quality`, `marketing_social_quality_report`.
- [ ] dashapp must expose the same four.

dashapp today: status **missing**.
- Gaps: no AI quality scoring, no stored checks with a staleness hash, no quality chip/drawer/report, no bulk check with confirmation and progress, and no AI call helper in the engine.

---

## Group 6: calendar-settings (quality parameters, posting times, labels, hashtag groups, weekly goals)

Sources:
- [ ] Web: `SCP/CalendarSettingsDrawer.tsx`, `SCP/calendar-settings-form/*` (calendar-settings.form, calendar-settings.sections (Labels, Hashtags, Goals), QualitySection, TimesSection, calendar-settings.types), `SAP/planner/useCalendarSettings.ts`.
- [ ] Server: `SRV/social.calendar.settings.ts`, `SRV/social.calendar.times.ts`.

Form (one document per org; read-only info alert for non-publishers):
- [ ] Quality section:
  - `quality_parameters`: an editable list of texts.
    - Each row is a text field "Parameter N" (≤ 160 chars) with remove.
    - "Add a parameter" field with Add; "Already there" error on a duplicate (capitals ignored).
    - Suggestion chips come from `quality_parameter_library` (16 ready-made sentences), shown until used.
    - Limits: max 20, at least 1 non-blank ("keepOne").
  - `quality_min_score`: number 0–100, default 70 ("scoreRange").
  - `quality_auto_check`: switch, default off.
- [ ] Posting times section (`TimesSection.tsx`): `posting_times[]`, ≤ 70 rows.
  - Each row:
    - weekday select (Monday=1 … Sunday=7);
    - time (TimePicker, HH:mm, required "timeNeeded");
    - network select ("Every network" or one network);
    - remove.
  - "Add time" appends `{weekday 1, time '', platform ''}`.
  - "Add my best times": `socialSuggestedTimes` → appends the times not already there. Toast "N added" or "No best times yet".
- [ ] Labels section: `labels` ChipsField, ≤ 30 × 40 chars. Defaults: Event, Community story, Tips, Promotion, Behind the scenes, Festival.
- [ ] Hashtag groups section: `hashtag_groups[]`, ≤ 20.
  - `name`: required, ≤ 60, unique ignoring case ("nameTaken").
  - `hashtags`: ChipsField with `#` and spaces stripped, 1–30 per group, each ≤ 60.
  - Add group / remove. Empty text "No hashtag groups yet".
- [ ] Weekly goals section: one number field per network, "Posts a week on {network}". Empty = no goal, else 1–100 ("goalRange").
- [ ] Save (disabled until dirty). Publishers only. A list given replaces the whole list.

Server behaviour:
- [ ] Defaults:
  - the first 8 library parameters;
  - min 70, auto-check off;
  - the 6 default labels;
  - no groups, times or goals.
- [ ] Limits: `CALENDAR_LIMITS` (parameters 20 × 160, labels 30 × 40, labelsPerPost 10, groups 20 × 60 name, 30 hashtags × 60, times 70, goal 100). Texts are unique ignoring case.
- [ ] `nextFreeTimes(platforms, count)`:
  - posting slots over the next 60 days in the admin zone;
  - minus minutes already taken by SCHEDULED or PENDING_APPROVAL posts on those networks;
  - count between 1 and 20.
- [ ] `suggestedTimes(platform)`:
  - synced posts of the last 90 days, grouped by ISO weekday plus hour (admin zone);
  - only groups with ≥ 2 posts and engagement > 0;
  - average engagement, sorted descending, top 7: `{weekday, time "HH:00", average_engagement, posts}`.
- [ ] `weeklyGoals`: this week (Monday 00:00 admin zone to next Monday): published synced posts per network vs goal, plus planned waiting posts.
- [ ] Save is publishers only, with a change log.

MCP:
- [ ] Duncit: `marketing_social_calendar_settings`, `marketing_save_social_calendar_settings`, `marketing_social_suggested_times`, `marketing_social_next_free_times`, `marketing_social_weekly_goals`.
- [ ] dashapp must expose the same five. Save takes a partial input and replaces each given list.

dashapp today: status **missing**.
- Gaps:
  - Settings data: no calendar settings document, no posting-time slots or next-free-time, no best-times suggestion from engagement.
  - Content helpers: no hashtag groups, no org label list for posts (`labels` is a free tags field only), no quality parameters or min score.
  - Goals and UI: no weekly goals, no settings drawer on the calendar.

---

## Group 7: posts-insights (Posts table, post details drawer, AI post analysis, per-network insights)

Sources:
- [ ] Web: `SAP/posts/*` (PostAiAnalysis, PostComments, PostDetailDrawer, PostDetailSections, PostMetrics, PostsTab, PostsTable, postColumns), `SAP/post-insights/*` (NetworkInsightsCard, PostInsights, SyncedPost, queries, tiles, usePostInsights).
- [ ] Server: `SRV/social.postInsights.ts`, `SRV/social.postInsights.resolver.ts`, `SRV/social.postInsights.schema.ts`, `SRV/social.insights.ts`, `SRV/social.postViews.ts`, `SRV/social.postMedia.ts`, `SRV/providers/meta.media.ts`, and `server/src/modules/crm/marketing/campaigns/social/insights/*` (the shared `SocialCampaignFigure` code).

Posts table (`PostsTable.tsx`, `postColumns.tsx`):
- [ ] Server-paged DuncitTable via `socialPostsTable(query: TableQueryInput)`: page, page size, sort, filters, search.
  - Default sort `published_at desc`. Search placeholder "Search post text".
  - Saved table settings by `tableId`.
- [ ] Columns:
  - Post: thumb plus 2-line text;
  - Account (enum filter);
  - Network (enum filter);
  - Published (date filter);
  - Likes, Comments, Shares, Views, Engagement (numbers);
  - Engagement rate (%);
  - AI score;
  - Actions: open on network.
- [ ] Row click opens PostDetailDrawer. The empty state comes when no synced posts exist.

Post details drawer (`PostDetailDrawer.tsx`, `PostDetailSections.tsx`), width 600:
- [ ] Data: `socialPost(id)`.
- [ ] Header: account · network, date, open link and close.
- [ ] Body: image (or gallery), text, `PostInsights` (kind PUBLISHED), then the three sections below.
- [ ] `PostMetrics`:
  - tiles for likes, comments, shares, views and engagement rate, each vs the account's average (± %);
  - a vertical bar chart "This post vs account average" for likes/comments/shares.
- [ ] `PostAiAnalysis`:
  - button Analyse / Analyse again → `analyzeSocialPost(id)`, stored on the post;
  - score /100 bar with the note "50 is the account's average post";
  - summary, What worked, What to improve, Try next.
- [ ] `PostComments`: sentiment counts (positive/neutral/negative) and recent comments, each with author, text, verdict chip and sentiment chip.

Per-network insights (`post-insights/*`, `I18N/marketing-post-insights.ts`):
- [ ] `socialPostInsights(kind, id, refresh)` gives one card per network.
- [ ] Each card:
  - account and synced post id;
  - `deleted_at` note ("Deleted on the network");
  - `read_at` ("Read {when}");
  - `read_error` (stale note: "Shown as last read: {reason}");
  - engagement rate.
- [ ] Figures: VIEWS, REACH, ENGAGEMENT, LIKES, COMMENTS, SHARES, SAVES, LINK_CLICKS, POST_CLICKS, PROFILE_VISITS, FOLLOWS, VIDEO_VIEWS, WATCH_TIME_S, AVG_WATCH_S. A figure missing for a network gets a gap note.
- [ ] Refresh button: disabled for 1 minute after the last read (cool-down).
- [ ] `SyncedPost` under each network: the synced post's thumb, text and permalink.

Server behaviour:
- [ ] The network is asked when someone looks, unless asked recently. Each read is kept as that day's snapshot, the same snapshots a campaign keeps. What cannot be read now is shown as last read, with the reason.
- [ ] `analyzeSocialPost`: facts are computed (the post vs the account average) and handed to the AI as lines; the AI explains and never counts. The answer is stored on the post.
- [ ] Views backfill job (`SRV/social.postViews.ts`) runs from the sync loop.
- [ ] Media for MCP: `marketing_get_social_post_media` etc. read fresh CDN links from Meta.
- [ ] Permissions: editors.

MCP:
- [ ] Duncit:
  - `marketing_social_posts_table`, `marketing_social_post`, `marketing_analyze_social_post`, `marketing_social_post_insights`;
  - hand-written `marketing_get_social_post_media`, `marketing_get_social_posts_media_batch` (≤ 20 posts, `max_images` default 10), `marketing_get_social_video_frames` (1–10 stills, `media_index`, `include_thumbnail`).
- [ ] dashapp must expose:
  - `marketing_list_synced_posts` (paged, filters, sort), `marketing_get_synced_post`;
  - `marketing_analyze_social_post`, `marketing_social_post_insights` (refresh);
  - `marketing_get_social_post_media` (returns images as MCP image content), `marketing_get_social_video_frames`.

dashapp today: status **shallow**.
- The `posts` module holds likes/comments/shares/views for posts dashapp itself published. `Analytics.tsx` has a "Top posts" table.
- Gaps:
  - Synced posts: no module for posts read back from the networks (including posts made outside dashapp), no server-paged posts table with account/network/date filters and engagement rate.
  - Details: no details drawer, no metrics vs account average chart, no AI analysis stored on the post, no comments section in the post drawer.
  - Insights: no per-network insights with daily snapshots, refresh cool-down and stale/deleted notes.
  - MCP: no tools that return the post images or video frames.

---

## Group 8: social-analytics (Analytics tab)

Sources:
- [ ] Web: `SAP/analytics/*` (AiInsightsCard, AnalyticsCharts, AnalyticsFilters, AnalyticsTab, BarBreakdownChart, LineTrendChart, SocialKpis, TimingCharts, chart-setup, ranked).
- [ ] Server: `SRV/social.analytics.ts`, `SRV/social.breakdowns.ts`, `SRV/social.insights.ts`.

Filters:
- [ ] Accounts multi-select (all when empty) and period toggle 7 | 30 | 90 days. Calls `socialAnalytics(input{account_ids, days})`.

KPIs (`SocialKpis.tsx`), 6 tiles:
- [ ] Followers: the sum over the selected accounts now, with the change over the period.
- [ ] Posts: published in the period.
- [ ] Engagement: likes + comments + shares.
- [ ] Engagement rate: the average per post of engagement ÷ the account's followers, in %.
- [ ] Views: "—" when `views_counted = 0`.
- [ ] Flagged comments: AI-flagged comments in the period.

Charts:
- [ ] Line "Engagement over time": likes, comments and shares per day (admin zone), by the day the post went out.
- [ ] Line "Follower growth": daily follower snapshots per account.
- [ ] Bar "By account": engagement per account.
- [ ] Bar "Comment sentiment": positive/neutral/negative counts.
- [ ] Bar "By network": horizontal (BarBreakdownChart).
- [ ] Bar "Top posts": ranked by engagement (`ranked.ts`).
- [ ] Columns "Best weekday" (Monday first) and "Best hour" (0–23): average engagement per post (`TimingCharts.tsx`, `social.breakdowns.ts`).

AI insights card (`AiInsightsCard.tsx`):
- [ ] The button runs `socialInsights(input)`. It is a mutation and not stored, because every call is a paid AI call.
- [ ] Output: summary, what works, what to avoid, best times, do next. Facts are computed server-side; the model only explains.

Permissions: editors.

MCP:
- [ ] Duncit: `marketing_social_analytics`, `marketing_social_insights`.
- [ ] dashapp must expose `marketing_social_analytics` (account_ids, days) and `marketing_social_insights`.

dashapp today: status **shallow**.
- `MKT/web/src/Analytics.tsx` plus `MKT/server/src/analytics.rs` and `api_insights.rs`: a social section with an accounts table, best hour/day stats, top posts and follower snapshots (`jobs.rs::snapshot_followers` from `channels.followers`).
- Gaps:
  - Data: follower counts are not read from the networks.
  - Filters and KPIs: no account multi-select with a 7/30/90 toggle on a social-only view, no 6-KPI row with Flagged comments and the "—" rule for Views.
  - Charts: no likes/comments/shares-per-day multi-series line, no comment sentiment bar, no by-network horizontal bars, no weekday and hour column charts.
  - AI: no AI insights card (summary / works / avoid / best times / do next).

---

## Group 9: comments-monitoring (Monitoring tab)

Sources:
- [ ] Web: `SAP/monitoring/*` (CommentCells, MonitoringTab, commentColumns).
- [ ] Server: `SRV/social.ai.ts`, `SRV/social.resolver.ts` (`socialCommentsTable`, `analyzeSocialComments`, `reviewSocialComment`), `SRV/social.comment.*` (settings/automation belong to the Inbox checklist).

Screen:
- [ ] View toggle:
  - "Needs attention (N)": `ai_status=FLAGGED` and `review_status=OPEN`;
  - "All comments".
- [ ] Server-paged table `socialCommentsTable(query)` with search, sort and filters. Columns:
  - Comment, with "On post: {post text start}";
  - Author;
  - AI verdict (enum filter: PENDING/CLEAN/FLAGGED);
  - Severity (enum);
  - Why: category chips ABUSE, HATE, THREAT, SEXUAL, SPAM, SCAM, PERSONAL_INFO, MISINFORMATION, COMPLAINT, plus the reason;
  - Sentiment;
  - Account, Network, Published;
  - Review (Open/Reviewed);
  - Actions: Mark reviewed / Reopen, Open comment (permalink).
- [ ] Toolbar "Analyse pending" → `analyzeSocialComments` → toast `{analyzed, flagged, error}`.
- [ ] Empty states: one per view ("Nothing needs attention").

Server behaviour:
- [ ] The AI reads every new comment in batches, each with the start of its post.
  - It gives sentiment, verdict, severity, categories and reason. The prompt comes from the AI library.
  - A comment stays PENDING until a verdict comes back, so an outage never marks comments clean.
- [ ] It runs after sync and webhook ingest, and on demand.
- [ ] `reviewSocialComment(id, OPEN|REVIEWED)` records who and when.
- [ ] The account row's "N comments to review" chip counts flagged and open comments (`flagged_open`).
- [ ] Permissions: editors.

MCP:
- [ ] Duncit: `marketing_social_comments_table`, `marketing_analyze_social_comments`, `marketing_review_social_comment`.
- [ ] dashapp must expose `marketing_list_social_comments` (needs_attention flag, filters), `marketing_analyze_social_comments`, `marketing_review_social_comment`.

dashapp today: status **shallow**.
- The `inbox` module (sentiment, severity, flagged, flagReason, status open|replied|done|spam) and `Inbox.tsx` with reply.
- Gaps:
  - AI analysis: no AI verdict pipeline (PENDING until judged), no category list with chips, no "Analyse pending" batch.
  - Review: no reviewed/open state separate from reply status, no "Needs attention" count view.
  - Data and links: comments are not synced from the networks, no link to the post's text and comment permalink.

---

## Group 10: mentions-hashtags (Mentions tab, Hashtags tab)

Sources:
- [ ] Web: `SAP/mentions/*` (MentionsTab, mentionColumns, mentions.queries), `SAP/hashtags/*` (HashtagsTab, hashtagColumns, hashtags.queries), `SAP/hashtag-search-form/*`.
- [ ] Server: `SRV/social.mentions.ts`, `SRV/social.mention.model.ts`, `SRV/social.hashtags.ts`, `SRV/social.hashtag.model.ts`, `SRV/providers/instagram.mentions.ts`, `SRV/providers/instagram.hashtags.ts`.

Mentions screen:
- [ ] A dismissible PageIntro, an account select (Instagram accounts) and a Refresh button.
- [ ] Data: `socialMentions(account_id, limit 200)`. Filtered and searched client-side in DuncitTable.
- [ ] Columns:
  - When;
  - Our account;
  - Who (@user);
  - Where ("In their post" / "In a comment");
  - What they wrote, or "Could not be read: {reason}";
  - Open on Instagram.
- [ ] Empty state "No one has mentioned this account yet".

Hashtags screen:
- [ ] Search form (`hashtag-search-form`):
  - `hashtag`: required; letters, numbers and `_`; not only numbers; ≤ 100 chars; a leading `#` is stripped.
  - `edge`: TOP | RECENT (default TOP).
  - `account_id`: "auto" (any IG account with room) or one IG account connected via Facebook.
- [ ] Result header: hashtag, account used, "used_this_week of weekly_limit (30 per 7 days)".
- [ ] Columns:
  - Posted;
  - Type (IMAGE/VIDEO/CAROUSEL);
  - Caption;
  - Likes and Comments ("Hidden" when null);
  - Open (permalink).
- [ ] Errors: limit reached, no eligible account.

Server behaviour:
- [ ] Mentions are stored when the webhook names them, then read back. A failed read keeps the ids plus the reason. One row per mention (idempotent).
- [ ] Hashtag search uses Business Discovery through a Facebook-connected IG account.
  - Meta allows 30 distinct hashtags per account per 7 days. `first_at` starts the window; a repeat inside it costs nothing.
  - A search past the limit is refused before Meta is asked. The hashtag id is cached.
- [ ] Permissions: editors.

MCP:
- [ ] Duncit: `marketing_social_mentions`, `marketing_social_hashtag_search`.
- [ ] dashapp must expose `marketing_social_mentions` and `marketing_social_hashtag_search`.

dashapp today: status **missing**.
- Gaps: no mentions ingest (webhook) or table, no hashtag search with the per-account weekly quota, and no Instagram Graph reads beyond publish in `INT/server/src/adapters.rs`.

---

## Group 11: manual-tasks (Tasks tab: Instagram Highlights work done by hand)

Sources:
- [ ] Web: `SAP/manual-tasks/*` (ManualTaskDetails, ManualTaskDialog, ManualTasksTab, manualTaskColumns, manualTasks.queries), `SAP/manual-task-form/*`, `SAP/manual-task-close-form/*`.
- [ ] Server: `SRV/social.manualTasks.ts`, `SRV/social.manualTask.model.ts`, `SRV/social.manualTask.resolver.ts`.

Screen:
- [ ] Server-paged `socialManualTasksTable(query)`, with a "New task" button. Columns:
  - Task: action · highlight, with instructions as the second line;
  - Account;
  - Status chip: OPEN warning, DONE success, SKIPPED default;
  - Written by;
  - Written (date).
- [ ] Row click opens `ManualTaskDialog`.
  - Details: account, action, highlight, link, steps, "written by · when", "closed by · when", note.
  - Then the close form, or Reopen when closed.
  - Delete for managers.

New task form (`manual-task-form`):
- [ ] `account_id`: IG account, required, default the first IG account.
- [ ] `action`: ADD_TO_HIGHLIGHT | CREATE_HIGHLIGHT | CHANGE_HIGHLIGHT_COVER | OTHER.
- [ ] `highlight`: required for the three highlight actions, ≤ 50.
- [ ] `permalink`: optional, must be `https://…instagram.com/…`, ≤ 500.
- [ ] `instructions`: required for OTHER, ≤ 1000.

Close form (`manual-task-close-form`):
- [ ] `note`: ≤ 500.
- [ ] Buttons Skip (SKIPPED) and Mark done (DONE). Reopen sets OPEN.
- [ ] Calls `setSocialManualTaskStatus(id, status, note)`.

Server: every bound is checked again on the server. The closer and the time are recorded. Delete is managers only; create and close are editors.

MCP:
- [ ] Duncit: `marketing_social_manual_tasks_table`, `marketing_create_social_manual_task`, `marketing_set_social_manual_task_status`, `marketing_delete_social_manual_task`.
- [ ] dashapp must expose list/get/create/set_status/delete for `social-tasks`.

dashapp today: status **missing**.
- The marketing `tasks` module (todo|email|whatsapp|dm) is a different, contact-sequence task list.
- Gaps: no Instagram manual task entity (account, action enum, highlight, permalink, instructions), no close-with-note flow, no done/skipped/reopen states.

---

## Group 12: publish-guard (Guard tab: emergency stop and limits)

Sources:
- [ ] Web: `SAP/publish-guard/*` (PublishGuardTab, publishGuard.queries), `SAP/publish-guard-form/*`, `SAP/publish-guard-stop-form/*`.
- [ ] Server: `SRV/social.publishGuard.ts`, `SRV/social.publishGuard.model.ts`, `SRV/social.publishGuard.resolver.ts`, `SRV/social.publishGuard.text.ts`.

Screen:
- [ ] Status card:
  - "Publishing is on", or "Publishing is stopped: {reason} — by {name}, {when}";
  - button "Stop publishing" / "Start publishing" (managers).
- [ ] Stop form: `reason` is required, ≤ 300. The confirm dialog says:
  - nothing is sent;
  - due posts wait;
  - "post now", "share now" and retry are refused.
- [ ] Start confirm: due posts go out, oldest first.
- [ ] Limits form (managers edit, others read):
  - `daily_limit`: 1–50, default 25, per account in any 24 h;
  - `min_interval_minutes`: 0–1440, default 0;
  - `duplicate_window_days`: 0–90, default 14 (0 turns the duplicate checks off);
  - `caption_similarity`: 50–100 %, default 90;
  - "Last changed by {name}, {when}".
- [ ] Intro text: the Guard applies to every post source (composer, campaigns, promotions, agents, MCP, calendar move).

Server behaviour:
- [ ] `guardProblems(post, siblings)` is asked by every path that schedules or sends; drafts are never asked. Each problem is a whole sentence naming the account and the time (UTC).
- [ ] Checks:
  - posts per account in 24 h;
  - minimum gap;
  - the same media, and captions with similarity ≥ the threshold, within ±window days, compared only within the same post type;
  - planned and synced neighbours both count (≤ 1000 each).
- [ ] Stop sets `stopped`, `stop_reason`, `stopped_by` and `stopped_at`. The publisher skips while stopped.
- [ ] Permissions: read for editors; save and stop for managers. Both are high-risk in MCP.

(Duncit-only, dropped: `podProblem`, which refuses a post promoting a pod that is not live or starts before the post.)

MCP:
- [ ] Duncit: `marketing_social_publish_guard`, `marketing_save_social_publish_guard` (confirm), `marketing_set_social_publishing_stopped` (confirm).
- [ ] dashapp must expose all three, with confirmation on save and stop.

dashapp today: status **missing**.
- Gaps: no emergency stop, no per-account daily cap, minimum interval, or duplicate media/caption check, and no single guard function shared by composer, jobs, MCP and campaigns.

---

## Group 13: profile-intelligence (Intelligence tab: public Instagram profile lookup)

Sources:
- [ ] Web: `SAP/intelligence/*` (FindingsList, HealthPanel, IntelSettingsSection, IntelligenceTab, PostsAnalysis, ProfileSummary, intelligence.queries), `SAP/social-intel-lookup-form/*`, `SAP/social-intel-settings-form/*`.
- [ ] Server: `INTEL/*` (analysis, content, engagement, errors, fetch, health, model, resolver, schema, service, settings, types).

Lookup form:
- [ ] `username`: a handle or profile link, required, a valid IG handle after stripping.
- [ ] `city` and `area`: ≤ 80 each, optional.
- [ ] `refresh`: switch to skip the cache.

Result:
- [ ] Status OK | NOT_READABLE | UNAVAILABLE; "from cache", "stale" and "read via {account}" notes; diagnostics with `trace_id` when it fails.
- [ ] Profile summary: name, bio, followers, follows, media count, website, picture.
- [ ] Engagement:
  - average and median likes and comments, and the engagement rate;
  - posts in the last 30 and 90 days, posts per week;
  - posting consistency;
  - anomalies (rate above `anomaly_rate_pct`).
- [ ] Findings list: by signal, with status FOUND/REVIEW/NOT_FOUND and source URLs.
- [ ] Posts analysis: paged 10; filter ALL/…; per post its role, cues and city match.

Health panel (`marketingSocialIntelHealth(days 7)`):
- [ ] Accounts missing permissions, and the accounts that read profiles.
- [ ] Requests, success %, cache hits, budget used per hour.
- [ ] Errors by code; circuit-breaker pause.
- [ ] A "Test Business Discovery" button.

Settings (managers):
- [ ] `media_sample`: 5–100.
- [ ] `cache_hours`: 1–168.
- [ ] `hourly_request_budget`: 10–2000.
- [ ] `anomaly_rate_pct`: 1–100.
- [ ] Comma lists: each ≤ 100 items of 2–60 chars.

Generic port, dropped parts:
- [ ] Keep: profile lookup, engagement, health, cache/budget/breaker settings, and keyword-driven signals generalised as "brand keywords".
- [ ] Drop:
  - the event/host signals (OWN_EVENTS, EVENT_PROMOTIONS, TICKETED_EVENTS, BOOKING_LINK, LOCAL_HASHTAGS, and the event filters/roles ORGANIZER/CO_HOST/SPONSORED/PROMOTION);
  - `booking_domains`, `event_terms` and `evidence_valid_days` (Duncit host/venue CRM lead evidence).
- [ ] Replace with generic signals: PROFILE, CITY, COLLABORATIONS, ENGAGEMENT, POSTING, PUBLIC_CONTACT, and KEYWORDS from an org list.

Server behaviour: Business Discovery is read through a connected IG account. Results are cached for `cache_hours`. An hourly budget and a circuit breaker apply. Errors are mapped to codes.

MCP:
- [ ] Duncit: `marketing_marketing_social_profile_intelligence` (also exposed as `get_social_profile_intelligence`), `marketing_marketing_social_intel_health`, `marketing_marketing_social_intel_settings`, `marketing_save_marketing_social_intel_settings`.
- [ ] dashapp must expose `marketing_social_profile_lookup`, `marketing_social_intel_health`, `marketing_social_intel_settings` and `marketing_save_social_intel_settings`.

dashapp today: status **missing**.
- Gaps: no Business Discovery lookup, profile cache, engagement statistics, findings, health or budget panel, or intel settings.

---

## Group 14: ideas (Ideas tab: AI post ideas board)

Sources:
- [ ] Web: `SAP/ideas/*` (IdeaCard, IdeasTab, idea-text), `SAP/idea-generate-form/*`.
- [ ] Server: `SRV/social.ideas.ts`.

Screen:
- [ ] Section card "Generate ideas" with the form:
  - `brief`: multiline, ≤ 500, optional.
  - `platforms`: checkboxes for the networks; empty means the networks with accounts.
  - `count`: select 3 | 5 | 10, default 5.
  - Button "Generate ideas" → `generateSocialIdeas(input)`, then the toast "N ideas ready" and the filter switches to NEW.
- [ ] Filter toggle: New | Used | Dismissed | All (default New). Data: `socialIdeas(status)`.
- [ ] A grid of `IdeaCard`s, 2 columns on lg. Each card:
  - title, status chip (NEW info, USED success, DISMISSED default);
  - caption (pre-line);
  - hashtags as `#tag` in primary colour;
  - network icons and a format chip (TEXT/IMAGE/VIDEO);
  - the "why" caption.
  - Actions:
    - "Use idea" → composer with caption + blank line + hashtags, and `idea_id`;
    - Dismiss / Restore;
    - Delete (confirm).
- [ ] Empty state: "No ideas here yet". Loading and error alerts.

Server behaviour:
- [ ] Each generation shows the model the best recent posts, so ideas lean toward what the audience answers to.
- [ ] Stored fields: `{title, caption, hashtags, platforms, format, why, brief, status, created_at}`.
- [ ] A post saved with `idea_id` marks the idea USED.
- [ ] Permissions: editors.

MCP:
- [ ] Duncit: `marketing_social_ideas`, `marketing_generate_social_ideas`, `marketing_set_social_idea_status`, `marketing_delete_social_idea`.
- [ ] dashapp must expose all four, plus `marketing_get_social_idea`.

dashapp today: status **missing**.
- The `content` module has an editorial status "idea", but no AI generation.
- Gaps: no AI idea generation from top posts, no idea board with statuses NEW/USED/DISMISSED, no "use in composer" link that marks USED.

---

## Group 15: auto-replies (Auto-replies tab: rules)

Sources:
- [ ] Web: `SAP/auto-replies/*` (AutoRepliesTab, AutoReplyRuleDialog, autoReply.queries, autoReplyColumns), `SAP/auto-reply-rule-form/*`.
- [ ] Server: `SRV/social.autoReply.ts`, `SRV/social.autoReply.rules.ts`, `SRV/social.autoReply.match.ts`, `SRV/social.autoReply.model.ts`, `SRV/social.autoReply.resolver.ts`.

Screen:
- [ ] A dismissible PageIntro.
- [ ] Alerts:
  - warning "Auto-replies are switched off in Settings" when `auto_reply_enabled` is false;
  - info "Every reply waits in Approvals" when `auto_reply_requires_approval` is true.
- [ ] Server-paged `socialAutoReplyRulesTable(query)` with search. Columns:
  - Name, with the reply text as the second line;
  - Kind chip;
  - Keywords (comma list);
  - Accounts ("All accounts" or "N accounts");
  - Trusted (yes/no);
  - Enabled chip;
  - Sent in 7 days;
  - Updated.
- [ ] "New rule" (managers). Row click opens the dialog: edit for managers, read-only with a warning for others.

Rule form:
- [ ] `name`: required, ≤ 80.
- [ ] `kind`: KEYWORD | FAQ | WELCOME | COMMENT_TO_DM, default KEYWORD. The hint changes with the kind.
- [ ] `keywords`:
  - hidden for WELCOME;
  - otherwise a required comma-separated line, upper-cased, de-duplicated;
  - 1–20 words, each ≤ 40.
- [ ] `reply_text`: required, multiline, ≤ 1000.
- [ ] `account_ids`: multi-select of Facebook/Instagram accounts only; empty = all.
- [ ] `trusted`: switch; skips Approvals.
- [ ] `enabled`: switch, default on.
- [ ] Buttons: Delete (managers, confirm), Cancel, Save (disabled until dirty). The server's refusal text is shown as is.

Server behaviour:
- [ ] It runs only for an inbound event (a new DM or comment), never on its own.
- [ ] Gates:
  - the master switch is on;
  - the person has not opted out (opt-out keywords);
  - Meta's 24 h window is open;
  - the account is under its daily cap (`auto_reply_daily_cap`).
- [ ] The reply waits in Approvals unless Settings sends at once or the rule is trusted. It goes through the same send path as a person's reply, which checks everything again.
- [ ] `sent_7d` is counted per rule.
- [ ] Permissions: read for inbox users; write for SUPER_ADMIN and MARKETING_MANAGER.

MCP:
- [ ] Duncit: `marketing_social_auto_reply_rules_table`, `marketing_create_social_auto_reply_rule` (confirm), `marketing_update_social_auto_reply_rule` (confirm), `marketing_delete_social_auto_reply_rule`.
- [ ] dashapp must expose list/get/create/update/delete for `auto-reply-rules`, with confirmation on create/update.

dashapp today: status **missing**.
- Gaps: no rule entity, no keyword/FAQ/welcome/comment-to-DM matcher, no daily cap, opt-out or 24 h window gate, and no approval queue for automatic replies (`api_social.rs` has only a manual `inbox/:id/reply`).

---

## Group 16: webhooks (Webhooks tab: Meta registration and deliveries)

Sources:
- [ ] Web: `SAP/webhooks/*` (DeliveryBodyDialog, WebhookAppCard, WebhooksTab, deliveryColumns, webhooks.queries).
- [ ] Server: `SRV/social.webhook.router.ts`, `SRV/social.webhook.queue.ts`, `SRV/social.webhook.process.ts`, `SRV/social.webhook.parse.ts`, `SRV/social.webhook.setup.ts`, `SRV/social.webhook.delivery.model.ts`, `SRV/social.webhook.resolver.ts`, `SRV/providers/meta.webhooks.ts`.

Screen (managers only; others see the info "managers only"):
- [ ] A dismissible PageIntro.
- [ ] `socialWebhookSetup`: one card per Meta app (grouped by App ID).
  - Title is the name or app id; subtitle "App ID {id}".
  - Warning "Add the app secret and verify token first" unless `secret_set` and `verify_token_set`.
  - Error "Could not read: {error}".
  - Per object (instagram, page):
    - state chip, worst first: Not registered (error), Other URL (warning), Paused (warning), Registered (success);
    - "Meta calls {callback_url}";
    - "Missing fields: …".
  - Button "Register webhook" (confirm with the URL) → `registerSocialWebhook(entry_id)`.
- [ ] Deliveries: header with Refresh. Client-side DuncitTable over `socialWebhookDeliveries(limit 50)`, default sort received desc, search.
  - Columns:
    - Received;
    - Object;
    - Accounts (entry ids);
    - Fields;
    - Status chip RECEIVED/PROCESSING/PROCESSED/FAILED;
    - Outcome "events · stored · duplicates · echoes · unknown account · failed";
    - Attempts;
    - Error.
  - Row click opens `DeliveryBodyDialog`: the outcome, the error, and the raw body pretty-printed (wrapped, monospace).
- [ ] The Settings tab also shows `WebhookUrlCard` (`socialWebhookUrl`, copy URL).

Server behaviour:
- [ ] `GET /social/webhook` (and the legacy `/social/webhooks/meta`) echoes `hub.challenge` only for a verify token we issued.
- [ ] `POST`:
  - The `X-Hub-Signature-256` HMAC over the raw body with any active app secret is checked; unsigned or wrong-key requests are refused before parsing.
  - The delivery is stored and answered 200 at once.
  - It is processed on the `social-webhook` queue, or in the background when the queue is down.
- [ ] Processing: each DM/comment/mention is stored once by network id. It fetches new people's names and pictures, links leads, and asks the AI to read.
- [ ] Each delivery is claimed before it runs. A retry sweep runs every minute, up to MAX_ATTEMPTS. Deliveries are deleted after RETENTION_DAYS.
- [ ] Registration compares the app's subscriptions with our URL and fields, and subscribes when asked.

MCP:
- [ ] Duncit: `marketing_social_webhook_setup`, `marketing_register_social_webhook` (confirm), `marketing_social_webhook_deliveries`, `marketing_social_webhook_url`.
- [ ] dashapp must expose `marketing_social_webhook_setup`, `marketing_register_social_webhook` (confirm), `marketing_list_webhook_deliveries` and `marketing_get_webhook_delivery`.

dashapp today: status **missing**.
- Gaps: no public signed webhook ingest route for Meta, no delivery store or queue with retry sweep, no registration check or register button, and no deliveries table with a raw body viewer.

---

## Group 17: profile-links (Profile links tab: the brand's own social links)

Sources:
- [ ] Web: `SAP/profile-links/*` (ProfileLinksTab, profileLinks.queries), `SAP/profile-links-form/*` (ProfileLinkRow, profile-links.form, profile-links.types).
- [ ] Shared code: `duncit-all/packages/utils/src/brand-social-links.ts` (platform list, hosts, limits, URL rules, `visibleBrandSocialLinks`, the public query fetcher), the `BrandSocialLinks` UI component, and `BRAND_SOCIAL_ICONS`.
- [ ] Server: `SRV/social.profileLinks.ts`, `SRV/social.profileLinks.rules.ts`, `SRV/social.profileLinks.schema.ts`, `SRV/social.profileLinks.resolver.ts`.

Screen:
- [ ] An info intro; a read-only warning when `can_edit` is false (the server decides).
- [ ] Live preview card: the icons as visitors will see them, with hover tooltips. Empty note "Nothing to show yet".
- [ ] One card per network, in display order: FACEBOOK, INSTAGRAM, YOUTUBE, THREADS, X, SNAPCHAT, LINKEDIN, WHATSAPP, TELEGRAM, PINTEREST. Each card has:
  - `enabled`: switch "Show {name}";
  - `url`: url type; hint lists the allowed sites;
  - `tooltip`: ≤ 80, placeholder "Follow {brand} on {name}".
- [ ] Save (disabled until dirty). "Last saved {when}".

Validation (`brandSocialUrlIssue`):
- [ ] An enabled row needs a URL (URL_REQUIRED).
- [ ] The URL must be ≤ 300 chars (URL_TOO_LONG) and `https:` (NOT_HTTPS).
- [ ] The host must be one of the network's sites or a subdomain (WRONG_SITE). Sites:
  - facebook.com / fb.com / fb.me;
  - instagram.com;
  - youtube.com / youtu.be;
  - threads.net / threads.com;
  - x.com / twitter.com;
  - snapchat.com;
  - linkedin.com;
  - whatsapp.com / wa.me;
  - t.me / telegram.me;
  - pinterest.com / pin.it.
- [ ] A disabled row may be blank, but a URL it keeps must still be valid.

Server behaviour:
- [ ] One document per org.
- [ ] The public query `brandSocialLinks` returns only valid enabled links, each platform once, in order. It is read by websites, apps, onboarding pages and the portal chrome (dashapp: the website portal and shell footer).
- [ ] Save is high-risk because it changes every surface at once. Editors are SUPER_ADMIN and MARKETING_MANAGER.

MCP:
- [ ] Duncit: `marketing_brand_social_links` (public), `marketing_brand_social_link_settings`, `marketing_save_brand_social_links` (confirm).
- [ ] dashapp must expose `marketing_brand_social_links`, `marketing_brand_social_link_settings` and `marketing_save_brand_social_links` (confirm), plus a public unauthenticated read route for the website portal.

dashapp today: status **missing**.
- Gaps: no brand profile-links settings, no per-network host validation, no preview, and no public endpoint consumed by the website portal and shell footer.

---

## Group 18: social-settings (Settings tab: the social module's knobs)

Sources:
- [ ] Web: `SAP/settings/*` (SocialSettingsTab, settings.queries), `SAP/social-settings-form/*` (social-settings.form, social-settings.sections, social-settings.types), `duncit-all/portals/marketing/src/pages/settings-page/WebhookUrlCard.tsx`, and LeadOwnerDialog (the assignee picker).
- [ ] Server: `SRV/social.settings.ts`, `SRV/social.window.ts`.

Form (one document; read-only for non-managers):
- [ ] Sync section:
  - `sync_every_hours`: 1–24, whole number;
  - `backfill_days`: 0–90 (how far back DMs go on connect);
  - `expiry_alert_days`: 1–30.
- [ ] AI section:
  - `auto_triage`: switch;
  - `ai_reply_guidelines`: multiline, ≤ 2000 (the team voice for AI drafts).
- [ ] Leads section:
  - `link_dms_to_leads`: switch;
  - `default_assignee_user_id`: a user picker (Change / Clear), showing the saved name. Only roles allowed to list users may pick.
- [ ] Opt-out section: `opt_out_keywords` and `opt_in_keywords`.
  - Comma lines, upper-cased, de-duplicated; each ≤ 20 words of ≤ 30 chars.
  - A word may not be in both lists ("keywordBothLists").
- [ ] Messaging window section:
  - `human_agent_replies`: switch (7-day human agent tag; the app must be approved);
  - `x_direct_messages`: switch (Connect asks X for DM permissions).
- [ ] Auto-reply section:
  - `auto_reply_enabled`: switch;
  - `auto_reply_daily_cap`: 0–500;
  - `auto_reply_requires_approval`: switch.
- [ ] Save, then refetch. Below the form, `WebhookUrlCard` shows the copyable webhook URL with a note.

Server behaviour:
- [ ] One document; every save goes to the change log.
- [ ] Meta's own rules (24 h window, no cold DMs) are not settings and cannot be loosened (`SRV/social.window.ts`).
- [ ] Permissions: read for inbox users; save for SUPER_ADMIN and MARKETING_MANAGER.

MCP:
- [ ] Duncit: `marketing_social_settings`, `marketing_update_social_settings`, `marketing_social_webhook_url`.
- [ ] dashapp must expose `marketing_social_settings` and `marketing_update_social_settings`.

dashapp today: status **missing**.
- Gaps: no per-org social settings document (sync cadence, backfill, expiry alert, auto-triage, AI reply voice, DM-to-lead link, default assignee, opt-out/opt-in keywords, human agent tag, X DMs, auto-reply switch, cap and approval).

(Duncit-only parts kept generic: "link DMs to leads" maps to dashapp CRM contacts and leads, not Duncit host/venue lead types.)

---

## Excluded routes

| Route | Reason |
| --- | --- |
| `/publish/pod-promos` (PodPromosPage, nav PUBLISHING › Pod promos) | Duncit pods domain (promotion posts for pods); out of scope by rule. |
| `/social/accounts`, `/social-accounts` | Legacy redirects to `/settings/social-accounts`; port as client redirects only, no screen. |
| `/social-calendar` | Legacy redirect to `/publish/calendar`; redirect only. |
| `/settings/integrations?selectedtab=…` (linked from cards and the setup guide) | Belongs to the Integrations settings page checklist (dashapp Integrations portal); only linked here. |
| `/approvals` (linked from pending posts) | Approvals page, other checklist; only the post-approval transitions are listed here. |
| Guard `podProblem` check and pod-promotion source | Duncit pods; dropped from the Guard. |
| Intelligence event/host signals, `booking_domains`, `event_terms`, `evidence_valid_days` | Duncit host/venue lead evidence; generic profile lookup is kept. |

---

## Shared building blocks the deep port needs (missing in dashapp `engine/src` and `ui/src`)

Engine (`ENG/`):
- [ ] Extension MCP tools hook. `Extension` has no way to register its own MCP tools, and every action above (calendar, bulk, quality, guard, connect, ideas, webhooks) needs one. Needed: typed args, a risk/confirm flag, and image content results.
- [ ] Extension scheduled jobs hook. Marketing spawns its own loop in `main.rs`/`jobs.rs`, but this work needs:
  - 1-minute publish and retry ticks, 15-minute sync, a daily health check and a webhook retry sweep;
  - each run on one leader, logged as a run.
- [ ] Per-org singleton settings store: calendar settings, publish guard, social settings, intel settings and profile links, each with defaults, bounds, a change log and partial updates that replace lists.
- [ ] AI call helper. This is a JSON-mode completion that:
  - takes a prompt from the AI portal library, with images;
  - passes the AI portal limit check;
  - logs the call;
  - is used by quality, ideas, post analysis, period insights, comment triage and auto-reply drafts.
- [ ] Public signed webhook ingest. A `public_routes` helper that:
  - keeps the raw body;
  - checks an HMAC signature against any of several secrets, and answers the GET challenge;
  - stores the delivery, answers 200, and processes it on a queue (RabbitMQ) with a claimed retry sweep.
- [ ] Bulk action result helper: per-item `{kind, id, ok, message}` over ≤ 100 ids, where one failure never stops the rest.
- [ ] Atomic claim and attempt backoff helper for records (the status flip with a guard filter; retry at 5 and then 15 minutes; max attempts).
- [ ] Day-key and admin time-zone helpers beyond `ENG/calendar.rs`: ISO weekday, week-of (Monday start) in the org zone, and "next N slot instants".
- [ ] Server-paged table query contract shared by extensions (`TableQueryInput`: page, size, sort, filters, search), the same as `RecordTable` uses for modules.
- [ ] OAuth pending-grant store in Integrations: a sealed hold of discovered accounts for 30 minutes, only for the starter, plus multi-app per provider and Reconnect.

UI (`UI/`):
- [ ] Calendar:
  - `CalendarPlanner` with Month/Week/Day views (Monday first, org time zone);
  - agenda below md;
  - "+N more", per-day add, drag-and-drop with drop targets;
  - selection checkboxes and status stripes.
  - (`MonthCalendar` is month-only.)
- [ ] Tables and bulk:
  - `BulkActionBar`: a sticky "N selected" bar with actions and a problems list;
  - server-paged `DataTable` for extension endpoints: column filters (enum/date/number), search, sort, saved table settings, a row-click details drawer.
- [ ] Drawers and dialogs:
  - `DetailsDrawer`: a right drawer with title, subtitle, sections and an actions row (used for post details, the planned post, quality, the setup guide);
  - `ConfirmDialog` with destructive styling and custom labels;
  - a raw JSON viewer dialog.
- [ ] Form fields:
  - `ChipsField`: free-entry tags with a `clean` function, max count and length;
  - `MediaListField`: an ordered list of uploaded or library media, with reorder and browser measurement of width, height and duration;
  - `DateTimeField` with a future-only rule and `TimePicker` rows;
  - repeating-row editors (`useFieldArray`) for lists of texts, times and groups.
- [ ] Charts:
  - `BarBreakdown` (horizontal);
  - multi-series line trend and grouped column charts on `SpecChart`;
  - `ScoreBar` (0–100 and 0–10).
- [ ] Page layout:
  - `PageIntro`: a dismissible intro remembered per user;
  - `UrlTabs`: tabs synced to `?selectedtab=`, with lazy panels;
  - `CopyUrlCard` and a code block with Copy.
- [ ] Domain bits: `PlatformIcon`/`PlatformChips` (network icons and filter chips), `StatusChip` colour maps per status, and a `QualityChip`.
