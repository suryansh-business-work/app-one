# Marketing: comments inbox, direct messages, followers and Reel Studio (Duncit parity checklist)

This checklist covers part of the Duncit Marketing console that the dashapp `marketing` portal has to match:

- **Comments inbox**: Duncit `/dms/comments` and `/social/inbox`.
- **Direct messages**: `/dms`, `/dms/:network`, `/dms/automation` and `/dms/followers`.
- **Reel Studio**: `/studio/reels` and `/studio/reels/:projectId`.

It walks every source file in `pages/inbox-page`, `pages/direct-messages` and `pages/reels`. It also covers the forms they use (`forms/reel-*`), the server modules behind them and the MCP tools Duncit exposes for them.

Path prefixes used below (all read-only, nothing in Duncit was changed or run):

- `M:` = `duncit-all/portals/marketing/src/`
- `S:` = `duncit-all/server/src/`
- `D:` = `dashapp.cloud/core/platform/` (dashapp)

Duncit MCP tool names are derived one per GraphQL field as `marketing_<snake_case field>` (`S:microservices/mcp/catalog/naming.ts` `toolNameFor`, `categories.ts` files `socialInboxTypeDefs`, `socialChatTypeDefs`, `socialFollowerTypeDefs` and `reelTypeDefs` under `marketing`). Tool docs live in `S:microservices/mcp/catalog/docs/social-comments.docs.ts`, `social-chats.docs.ts` and `social-followers.docs.ts`. Hand-written tools are in `S:microservices/mcp/tools/marketing/`.

Duncit roles map to dashapp roles as follows. `SUPER_ADMIN` and `MARKETING_MANAGER` become portal **managers** (`canManage`). `MARKETING_EDITOR` becomes a portal **member**. `CITY_ADMIN` is Duncit geography and is dropped: dashapp has organizations, not cities.

## Status at a glance

| Group | Duncit route(s) | Duncit files | dashapp today | Status |
|---|---|---|---|---|
| comments-inbox | `/dms/comments`, `/social/inbox` | 31 | `inbox` module + `Inbox.tsx` cards + `POST inbox/:id/reply` (record only) | shallow |
| comment-automation | `/dms/comments` (Settings dialog) | 6 | nothing | missing |
| social-ingest | (server only) | 0 UI, ~25 server files | nothing (Integrations only publishes posts) | missing |
| dm-overview | `/dms` | 9 | nothing | missing |
| dm-chat-thread | `/dms/:network` | 31 | nothing (the `inbox` module has a `dm` kind but no thread) | missing |
| dm-composer-ai | `/dms/:network` (composer) | 29 | nothing | missing |
| dm-details-leads | `/dms/:network` (details pane) | 15 | nothing | missing |
| dm-reviews-export-links | `/dms`, `/dms/:network` | 15 | nothing | missing |
| dm-automation | `/dms/automation` | 8 | nothing | missing |
| dm-followers | `/dms/followers` | 35 | `channels.followers` number + daily snapshot only | missing |
| reels-projects | `/studio/reels` | 9 | nothing (`content.format = reel` is a label only) | missing |
| reels-studio-sources | `/studio/reels/:projectId` (shell, layout, sources, preview) | 33 | nothing (`media` module, `Banners.tsx`) | missing |
| reels-timeline | `/studio/reels/:projectId` (timeline) | 14 | nothing | missing |
| reels-inspector | `/studio/reels/:projectId` (Edit tab) | 28 | nothing | missing |
| reels-ai-create | `/studio/reels/:projectId` (Chat and Create tabs) | 36 | nothing | missing |
| reels-render-export | `/studio/reels/:projectId` (Export) | 28 | nothing | missing |
| reels-tools | `/studio/reels/:projectId` (Validate, Variants, History, Analytics, Exports) | 21 | nothing | missing |

The dashapp files checked were:

- `D:portals/marketing/portal.json`
- `D:portals/marketing/web/src/Inbox.tsx`
- `D:portals/marketing/server/src/api_social.rs`, `analytics.rs`, `api_insights.rs`, `jobs.rs` and `common.rs`
- `D:portals/integrations/server/src/adapters.rs`
- `D:portals/ai/portal.json`
- `D:engine/src/{extension,mcp,files}.rs`
- `D:ui/src/{index.ts,PortalApp.tsx,api.ts}`

---

## 1. comments-inbox: the comments queue (Duncit "Comments")

**Duncit routes**
- `/dms/comments` → `InboxPage` (`M:App.tsx`).
- `/social/inbox` → `InboxRedirect`: `?channel=dms` goes to `/dms`, anything else goes to `/dms/comments`.

**Sources**
- `M:pages/inbox-page/` root: `InboxPage.tsx`, `index.tsx`, `InboxChannelPanel.tsx`, `InboxSummaryCards.tsx`, `InboxTable.tsx`, `InboxQueueTable.tsx`, `inboxColumns.tsx`, `inboxColumnKit.tsx`, `commentActions.tsx`, `CommentOutcome.tsx`, `useDeleteComment.ts`, `copy.ts`, `comment-copy.ts`, `roles.ts`, `queries.ts`, `comments.queries.ts`, `dm.queries.ts`.
- `M:pages/inbox-page/all/InboxAllTable.tsx`.
- `M:pages/inbox-page/drawer/` (9 files).
- `M:pages/inbox-page/reply-form/` (3 files).

**Size:** 31 components and hooks.

### Screens: page shell
- [ ] Header "Comments" with an automation chip (On/Off from `socialCommentSettings.enabled`) and a **Settings** button that opens the comment-automation dialog (group 2). Source: `InboxPage.tsx`.
- [ ] Guided tour and summary banner (RunsGuide) with anchors on the cards and the table. Source: `InboxPage.tsx`.
- [ ] Channel tabs in the URL, `?channel=all|comments|threads`. `comments` maps to `COMMENTS` and `threads` maps to `THREADS_REPLIES`. Sources: `copy.ts` `COMMENT_CHANNEL`, `InboxChannelPanel.tsx`.
- [ ] View filter in the URL, `?view=OPEN|FLAGGED|UNASSIGNED|MINE|ALL`, default `ALL`. A toggle switches between "Show everything" and "Show open". Source: `InboxPage.tsx`.
- [ ] Four summary cards: Open, Flagged, Unassigned, Mine. They read `socialInboxSummary`; on the All tab they also add `socialDmSummary`. Each card links to `?channel=&view=`. Source: `InboxSummaryCards.tsx`.

### Screens: comments table (server-paged)
- [ ] Server paging, search, sort and column enum filters. The default sort is `published_at desc`. Table ids are `marketing-inbox` and `marketing-inbox-threads`, used to keep column state per table. Sources: `InboxTable.tsx`, `InboxQueueTable.tsx`.
- [ ] Columns (`inboxColumns.tsx`, `inboxColumnKit.tsx`):
  - Comment: the text, with the post text under it.
  - Sentiment: enum filter POSITIVE/NEUTRAL/NEGATIVE, with the AI reason as a tooltip.
  - Automation: state enum filter SCHEDULED/AWAITING_APPROVAL/RUNNING/DONE/FAILED/REJECTED/SKIPPED, with the reason (`CommentOutcome.tsx`).
  - Network: enum.
  - Account: enum.
  - Author.
  - Severity: enum HIGH/MEDIUM/LOW.
  - Status: enum OPEN/REPLIED/DONE/SPAM, or a "removed (deleted/hidden/rejected)" label.
  - Assignee.
  - Time (`published_at`).
  - Actions.
- [ ] Row actions (`commentActions.tsx`):
  - **Reply** icon, hidden when the comment was removed.
  - **Delete** (manager roles). It is disabled with a reason when the comment is already removed or the account lacks the `comment_removal` permission. The wording follows the network: Delete, Hide (Facebook, X) or Reject (YouTube).
- [ ] Delete flow (`useDeleteComment.ts`): a destructive confirm, then `deleteSocialComment`, then a toast and a refetch.
- [ ] Empty states per view and channel, and a row click opens the drawer.

### Screens: "All" queue (comments + Threads replies + DMs together)
- [ ] `InboxAllTable.tsx`:
  - Columns: Kind chip (COMMENT, THREADS_REPLY, DM); message and author; sentiment; automation; network; account; status; assignee; last activity.
  - Search only. The row id is `kind-id`.
- [ ] Row navigation: a DM row goes to `dmPath(platform, id)` (`M:lib/routes.ts`, `/dms/<network>?chat=<id>`). A comment row fetches `SocialInboxComment(id)` and then opens the drawer.

### Screens: comment drawer (right, 600px)
- [ ] `drawer/InboxDrawerShell.tsx`: a right drawer with a close button and a sticky header.
- [ ] `drawer/InboxCommentDetails.tsx` shows:
  - "platform · account", status chip, sentiment chip, severity chip.
  - The comment text, with "Open on network" (`permalink`).
  - The AI reason and AI categories.
  - "On post": the post text, with "Open post" (`post_permalink`).
- [ ] `drawer/CommentAutomation.tsx` shows:
  - The automation state chip and why (reason).
  - "Scheduled for" (`due_at`).
  - The drafted reply text while the state is not DONE.
  - A link to Approvals when there is a `run_id`.
- [ ] Removed note: removed how, by whom and when. Sources: `drawer/InboxCommentDetails.tsx`, `copy`.
- [ ] Work bar (`drawer/InboxWorkBar.tsx`):
  - The assignee, **Assign to me**, and **Change** (an owner picker dialog, only when the person may pick owners).
  - **Mark done** and **Spam** while the status is OPEN, otherwise **Reopen**.
  - A **Delete** button (`drawer/DeleteCommentButton.tsx`).
- [ ] Replies history (`drawer/InboxReplies.tsx`): every reply with time, by_name, text, network id and ok/failed. A failed reply shows its error.
- [ ] Actions (`drawer/useInboxActions.ts`, `drawer/inboxActions.ts`): assign, set status, reply, suggest and delete, each with toasts and a refetch of the table and summary.

### Forms: reply (`reply-form/inbox-reply.types.tsx`, `inbox-reply.form.tsx`)
- [ ] `text`: string, trimmed, minimum 1, maximum taken from `socialReplyCapabilities.max_length` for the network. The fallback is 280 (`copy.ts` `FALLBACK_REPLY_MAX`).
- [ ] **AI Suggest** button: calls `suggestSocialReply(id)`, which returns `{text, run_id}`, and puts the result in the box without sending.
- [ ] Blocked state: when the account cannot reply, show the reason and the missing permission in a HelpTip (`reply_capabilities.missing_permission`).
- [ ] Placeholder guard: a `BlanksDialog` before sending (see group 6). It is passed as `allow_placeholders` to `replyToSocialComment(id, text, allow_placeholders)`.

### Server behaviour
- [ ] **Permissions:**
  - Reading and working the inbox (assign, status, reply, suggest): `INBOX_ROLES` (`S:modules/crm/marketing/social/social.inbox.resolver.ts`).
  - Delete on the network: `COMMENT_DELETE_ROLES`.
  - Settings: `SETTINGS_MANAGE_ROLES`.
  - The UI mirror is `M:pages/inbox-page/roles.ts`.
- [ ] **Views** (`social.inbox.ts` `viewFilter`):
  - OPEN means `status=OPEN`.
  - FLAGGED means `ai_status=FLAGGED` and open.
  - UNASSIGNED means no assignee and open.
  - MINE means assigned to the caller.
  - ALL means everything.
  - `channelFilter` splits COMMENTS from THREADS_REPLIES.
- [ ] **Summary:** counts of open, flagged, unassigned and mine (`socialInboxSummary`). The DM half is `socialDmSummary` (`social.conversations.ts`).
- [ ] **All queue:** a single aggregation that unions comments with conversations, so paging and totals come from the database (`social.inbox.items.ts` `inboxItemsTable`).
- [ ] **Statuses:** OPEN, REPLIED, DONE, SPAM. `review_status` is kept in step for the Monitoring tab. A reply sets REPLIED. Reopen sets OPEN.
- [ ] **Reply** (`social.replies.ts` `sendCommentReply`):
  - Refused with `NOT_CONFIGURED` when the account token lacks the network's permission (`social.comment.access.ts` `REPLY_PERMISSION`): Instagram `instagram_business_manage_comments`, Facebook `pages_manage_engagement`, Threads `threads_manage_replies`, YouTube `youtube.force-ssl`, LinkedIn `w_organization_social`, X `tweet.write`.
  - Length is capped per network (`REPLY_LIMIT`): Instagram 2200, Facebook 8000, Threads 500, YouTube 10000, LinkedIn 1250, X 280.
  - The comment is locked while sending (`lockComment`).
  - The reply is posted **on the network** (`providers/replies.ts`) and appended to `replies[]` with `ok`/`error`.
  - Every send is a MarketingRun of workflow `INBOX_REPLY`, visible in Activity.
- [ ] **Delete, hide or reject on the network** (`social.comment.remove.ts`, `providers/removals.ts`):
  - Instagram: DELETE. Facebook: DELETE (Graph). Threads: HIDE. YouTube: REJECT (`setModerationStatus=rejected`). LinkedIn: DELETE. X: HIDE.
  - Removal permission is the reply permission, except X `tweet.moderate.write`.
  - Nothing is marked removed until the network accepts. Our copy is kept with `removed_at`, `removed_how` and `removed_by_name`.
  - It is a MarketingRun.
- [ ] **AI suggest** (`social.inbox.ai.ts` `suggestReply`):
  - The prompts come from the AI Library, with Social Settings `ai_reply_guidelines` appended.
  - The model is the one the library pins, else Claude when a key is set, else the OpenAI default.
  - Result `{reply}` is checked with `parseDraft(limit)`. It is a MarketingRun `INBOX_REPLY` with tokens and cost.
- [ ] **AI triage of every new comment** (`social.ai.ts`):
  - Comments are sent in batches with the start of their post. The model returns `ai_status` CLEAN/FLAGGED, `ai_sentiment`, `ai_categories` (ABUSE, HATE, THREAT, SEXUAL, SPAM, SCAM, PERSONAL_INFO, MISINFORMATION, COMPLAINT), `ai_severity` LOW/MEDIUM/HIGH and `ai_reason`.
  - A comment stays PENDING until a verdict returns; it is never marked clean on an outage.
- [ ] **Migration and backfill:** `migrateSocialInbox` (`social.inbox.ts`) is not needed in dashapp. Start clean.

### MCP
- [ ] **Duncit tools:**
  - Comment queue: `marketing_social_inbox_table`, `marketing_social_inbox_items_table`, `marketing_social_inbox_summary`, `marketing_social_inbox_comment`, `marketing_social_reply_capabilities`.
  - Comment actions: `marketing_assign_social_comment`, `marketing_set_social_comment_status`, `marketing_suggest_social_reply`, `marketing_reply_to_social_comment`, `marketing_delete_social_comment`.
  - Post media for context (hand-written): `marketing_get_social_post_media`, `marketing_get_social_posts_media_batch`, `marketing_get_social_video_frames`.
- [ ] **dashapp must expose:**
  - Reads: `marketing_comments_list` (view, channel, filters, paging), `marketing_comments_get`, `marketing_inbox_summary`, `marketing_inbox_queue` (the All union), `marketing_reply_capabilities`.
  - Writes: `marketing_comment_assign`, `marketing_comment_set_status`, `marketing_comment_suggest_reply`, `marketing_comment_reply` (posts to the network), `marketing_comment_remove` (manager only, needs `mcp_confirm`).
  - Post media for context: `marketing_post_media`.
  - Generic `list_records`/`get_record` on `comments` are not enough, because the replies and removal go through the network.

### dashapp today
- **Paths:**
  - `D:portals/marketing/portal.json`: module `inbox`, fields message, kind comment/reply/dm, network, account, author, authorHandle, postText, postUrl, sentiment, severity, flagged, flagReason, status open/replied/done/spam, assignee, reply, repliedBy, repliedAt, receivedAt, lastActivity. Section `inbox`. KPI `inbox-open`.
  - `D:portals/marketing/web/src/Inbox.tsx`.
  - `D:portals/marketing/server/src/api_social.rs` (`inbox_counts`, `inbox_summary`, `reply_limit`, `check_reply`, `reply`).
  - `D:portals/marketing/server/src/api_insights.rs` (inbox insights).
- **Status:** shallow.
- **Gaps:**
  - There is no server-paged table with column enum filters or a URL-driven channel or view. Today it is client-side tabs over the first 100 records, shown as cards.
  - There are no AI fields: no `ai_status` PENDING/CLEAN/FLAGGED, categories list or AI reason, and no triage job.
  - The reply is stored only and never posted to the network. There is no per-network permission check, no `replies[]` history with ok/error, and no run in Activity.
  - There is no delete, hide or reject on the network, with no removed_how/by/at.
  - There is no AI Suggest.
  - There is no drawer: no post context, open-on-network links, owner picker, Reopen or automation block.
  - There is no All queue that unions DMs; DMs are not separate conversations.
  - There is no Threads-replies channel split.
  - There is no Assign-to-anyone picker (only "Assign to me").
  - There are no MCP tools beyond generic CRUD, and generic update lets anyone overwrite `reply` without sending it.

---

## 2. comment-automation: Comments › Settings and the automation runner

**Duncit routes:** `/dms/comments` → Settings button → `CommentSettingsDialog`.

**Sources:**
- `M:pages/inbox-page/CommentSettingsDialog.tsx` and `M:pages/inbox-page/comment-settings-form/` (4 files).
- `M:pages/inbox-page/comment-copy.ts`.
- `M:pages/inbox-page/comments.queries.ts`.
- The automation column and drawer block are in group 1.

**Size:** 6.

### Screens and forms
- [ ] The dialog header shows last-week stat chips: replied, deleted, waiting, left, failed (`commentAutomationStats`).
- [ ] Read-only alert for non-managers. Save is disabled unless the form is dirty. Sources: `CommentSettingsDialog.tsx`, `comment-settings.form.tsx`.
- [ ] Section **Switch** (`comment-settings.sections.tsx`):
  - `enabled` (switch, default false).
  - A warning listing the chosen accounts that lack the reply or remove permission.
  - `account_ids` (multi-select of connected accounts; empty means all; at most 50).
  - `max_age_hours` (integer 1–168, default 24).
- [ ] Section **Rules:**
  - `positive_action` NONE|REPLY (default REPLY).
  - `neutral_action` NONE|REPLY (default NONE).
  - `negative_action` NONE|REPLY|DELETE (default NONE).
  - `flagged_action` NONE|DELETE (default DELETE).
- [ ] Section **Reply:**
  - `reply_source` AI|TEMPLATE (default AI).
  - When TEMPLATE, `positive_templates`, `neutral_templates` and `negative_templates` are shown, but only for sentiments whose action is REPLY. They are typed one per line, at most 10 lines of 250 characters each, and `{name}` is filled with the commenter.
  - `reply_requires_approval` (default true).
  - `reply_delay_minutes` (0–240, default 2).
  - `reply_daily_cap` (0–500, default 50).
  - `reply_person_gap_hours` (0–168, default 24).
- [ ] Section **Delete:**
  - `delete_categories` (multi from the 9 categories; default ABUSE, HATE, THREAT, SEXUAL, SPAM, SCAM).
  - `delete_min_severity` LOW|MEDIUM|HIGH (default MEDIUM).
  - `delete_requires_approval` (default true).
  - A warning when enabled, approval is off, and the flagged or negative action is DELETE.
  - `delete_daily_cap` (0–200, default 25).
- [ ] Section **Hold:** `hold_words` (a comma list, at most 40 words of 40 characters each, uppercased and de-duplicated; default REFUND, PAYMENT, POLICE, LEGAL, ACCIDENT, INJURY).
- [ ] Cross-field validation, which the server repeats (`S:…/social.comment.settings.ts` `commentSettingsInput.superRefine`):
  - flagged DELETE requires at least one category.
  - TEMPLATE plus REPLY on a sentiment requires at least one template for it.
  - Unknown or disconnected accounts are refused.

### Server behaviour
- [ ] A singleton settings document with defaults merged over saved values (`loadCommentSettings`).
  - Every save is change-logged.
  - `enabled_at` is set when the automation is switched on, and kept while it stays on.
- [ ] **Decision rules** (`social.comment.decide.ts` `plannedAction`, which is pure):
  - Empty text gives `NO_TEXT`.
  - A hold-word match gives `HOLD_WORDS` (left for a person).
  - FLAGGED is only ever DELETE or left: it needs a category in `delete_categories` and severity at or above the minimum, otherwise `NO_RULE`.
  - Otherwise the sentiment's action applies, with NONE giving `NO_RULE`.
- [ ] **Decide pass** (`social.comment.automation.ts` `decideComments`, every minute from `social.scheduler.ts`). It considers only comments that are:
  - published after the automation was switched on and within `max_age_hours`;
  - triaged and not PENDING;
  - OPEN, with no assignee, and not removed;
  - on the chosen accounts.

  Per comment, it skips with a reason when:
  - the account is missing (`NOT_ALLOWED`);
  - the comment is the account's own (`OWN_COMMENT`, using `isOwnComment`, which covers the LinkedIn org URN and the YouTube channel-URL tail);
  - the account lacks the permission (`NOT_ALLOWED`);
  - the daily cap per account and action is reached (`DAILY_CAP`);
  - the person was answered within `reply_person_gap_hours` (`PERSON_LIMIT`).

  Otherwise the state is `SCHEDULED` with `due_at = now + reply_delay_minutes`. The delay applies only when no approval is needed.
- [ ] **Run pass** (`runDueComments`):
  - Replies are drafted by AI (`draftAutoReply`, a system turn that answers nothing when a person should, giving `NEEDS_PERSON`) or taken from a template (`templateReply`, a deterministic pick seeded by the comment, `{name}` filled).
  - The draft must pass `isSendable`: no `[`, `{`, `www.`, URLs, emails or phones.
  - It is sent through the same reply and remove paths as a person.
  - If approval is required, the state becomes `AWAITING_APPROVAL` and an Approvals item is created; `onCommentDecision` continues on approve or reject (REJECTED).
  - A reply cut short by a crash is never re-sent (FAILED).
  - States: SCHEDULED, AWAITING_APPROVAL, RUNNING, DONE, FAILED, REJECTED, SKIPPED. Reasons: POSITIVE, NEUTRAL, NEGATIVE, FLAGGED, NO_RULE, OWN_COMMENT, NO_TEXT, HOLD_WORDS, DAILY_CAP, PERSON_LIMIT, NOT_ALLOWED, HANDLED, NEEDS_PERSON, SWITCHED_OFF.
- [ ] **Private reply (comment to DM)** (`social.privateReply.ts`):
  - One DM through the comment, once per comment, within 7 days.
  - Automation is held to 24 hours and never to people who opted out.
  - It is a MarketingRun.
  - The rule-driven comment-to-DM belongs to the Auto-reply rules (settings part, see excluded).
- [ ] **Stats:** `commentAutomationStats` counts last 7 days' replied, deleted, waiting, left and failed.

### MCP
- [ ] **Duncit:** `marketing_social_comment_settings`, `marketing_update_social_comment_settings`. The automation outcome is read through `marketing_social_inbox_table` and `marketing_social_inbox_comment`.
- [ ] **dashapp must expose:**
  - `marketing_comment_settings_get`.
  - `marketing_comment_settings_update`: manager only, replaces the whole document, needs `mcp_confirm` because it changes outbound behaviour.
  - `marketing_comment_automation_stats`.
  - `marketing_comment_automation_approve` / `_reject`, or reuse the approvals tool.

### dashapp today
- **Paths:** none.
- **Status:** missing.
- **Gaps:** everything:
  - the settings singleton;
  - the decide and run passes on a scheduler;
  - the template engine;
  - the hold-word matcher;
  - the AI draft with a needs-person path;
  - the sendable check;
  - the approvals hand-off (marketing `approvals` exists for posts only);
  - per-account daily caps and the per-person gap;
  - automation state and reason fields on comments.

---

## 3. social-ingest: comments and DMs arriving (server only)

**Duncit routes:** none in this part. The UI for webhook setup and deliveries is Social Accounts › Webhooks, which is out of scope (see excluded).

**Sources:**
- `S:modules/crm/marketing/social/`:
  - Webhooks: `social.webhook.router.ts`, `social.webhook.parse.ts`, `social.webhook.process.ts`, `social.webhook.queue.ts`, `social.webhook.delivery.model.ts`, `social.webhook.setup.ts`.
  - Sync and DM storage: `social.sync.ts`, `social.dm.ingest.ts`, `social.dm.sync.ts`, `social.conversation.model.ts`.
  - Profiles, contacts and opt-outs: `social.chat.profile.ts`, `social.chat.contacts.ts`, `social.settings.ts`.
  - Window and scheduler: `social.window.ts`, `social.scheduler.ts`.
- `S:modules/crm/marketing/social/providers/`: `meta.webhooks.ts`, `meta.messaging.ts`, `x.messaging.ts`, `messaging.ts`, `replies.ts`, `removals.ts`.

**Size:** 0 UI.

### Server behaviour
- [ ] **Webhook endpoint** `/social/webhook` (also `/social/webhooks/meta`):
  - GET verifies `hub.verify_token` and echoes `hub.challenge`.
  - POST checks the `X-Hub-Signature-256` HMAC over the raw body with any active app secret, stores the delivery, answers 200 at once, then processes it on a queue.
- [ ] **Delivery log** with retention. A retry sweep runs every minute for deliveries never run, failed or abandoned, up to MAX_ATTEMPTS. A delivery is claimed before it runs (`social.webhook.queue.ts`).
- [ ] **Parse** (`social.webhook.parse.ts`, pure):
  - `object: instagram`: `messaging[]` are DMs (`is_echo` marks our own); `changes[field=comments|live_comments]` are comments; `changes[field=mentions]` are mentions.
  - `object: page`: Messenger DMs and `feed` comments.
  - Reactions, reads, seen, our own comments and deleted messages are dropped.
- [ ] **Store once** by network id. Retries and echoes are duplicates.
- [ ] **DM ingest** (`social.dm.ingest.ts`):
  - A conversation is created on the first message, with the assignee from Settings `default_assignee_user_id`.
  - An inbound message reopens REPLIED/DONE (never SPAM), moves `last_inbound_at`, increments `unread_count`, and marks the AI read PENDING.
  - Opt-out keywords (default STOP, UNSUBSCRIBE, CANCEL, OPT OUT) and opt-in keywords (START, SUBSCRIBE) flip `opted_out`.
  - An inbound DM from a lead's handle is that lead replying, which stops their sequence (`linkDmToLeads`).
- [ ] **Profile fetch** for new people:
  - Name, username and picture are copied into our media store, because network URLs expire.
  - It is refreshed weekly while they write, and on Refresh (`social.chat.profile.ts`).
- [ ] **Contacts:** emails and phones written in a chat are kept on the conversation as lead-match keys (`social.chat.contacts.ts`).
- [ ] **Sync fallback and backfill** (`social.dm.sync.ts`, `social.sync.ts`):
  - It reads per-account conversations since the `dm_synced_at` cursor, with the first pass reaching `backfill_days` back (default 30).
  - X DMs arrive only this way, gated by Settings `x_direct_messages`.
  - It skips accounts lacking the messaging permission and Instagram accounts not linked to a Page.
  - The account sync reads recent posts' comments every `sync_every_hours` (default 3) and hands new ones to AI triage.
- [ ] **Messaging window** (`social.window.ts`), enforced on the server:
  - Within 24 hours of the person's last message, the state is OPEN (RESPONSE).
  - From 24 hours to 7 days, the state is HUMAN_AGENT: only a person may reply, and only when Settings `human_agent_replies` is on. Automation never may.
  - Otherwise the state is CLOSED. No cold DM is ever sent through the API.
  - `DM_LIMIT`: Instagram 1000, Facebook 2000, X 10000.
  - `DM_PERMISSION` applies per network.
  - `isWindowed` is true for Instagram and Facebook.

### MCP
- [ ] **Duncit:** webhook setup and deliveries tools live with Social Accounts (out of scope).
- [ ] **dashapp must expose:** `marketing_social_ingest_status` (last delivery and sync per account, read-only), so an agent can tell why nothing arrived.

### dashapp today
- **Paths:** `D:portals/integrations/server/src/adapters.rs` (`Outbound::Post` only; `Category::Social` "only publish posts"). There is no inbound route.
- **Status:** missing.
- **Gaps:**
  - Inbound social webhooks (Meta signed, X polling) in Integrations, emitting events such as `integrations.social.comment.received`, `integrations.social.message.received` and `integrations.social.mention.received`, which marketing reacts to.
  - A delivery log with retries.
  - Outbound actions: comment reply, comment remove, DM send (text, attachment, location), profile lookup and conversation listing.
  - Window rules, opt-out keywords, backfill cursors and lead linking.

---

## 4. dm-overview: Direct messages overview and sidebar

**Duncit routes:** `/dms` → `DmOverviewPage`.

**Nav** (`M:config/nav.ts`, `M:components/useNavMenuHandlers.ts`):
- A "Direct messages" group with leaves All `/dms`, Instagram, Facebook and X (shown only when the channel is enabled, with an unread badge and a 3-dot menu), Comments, Followers and Automation.

**Sources:**
- `M:pages/direct-messages/overview/` (`DmOverviewPage.tsx`, `ChannelCard.tsx`, `CapabilityChips.tsx`, `index.ts`).
- `M:pages/direct-messages/` root: `useChannels.ts`, `ChatTools.tsx`, `copy.ts`, `roles.ts`, `queries.ts`.

**Size:** 9.

### Screens
- [ ] Header, plus `ChatTools`: **AI review** (opens group 7 review) and **Export** (managers only, opens group 7 export).
- [ ] A ChannelCard grid, one card per network (`socialChatChannels`):
  - State: Unsupported (with `UNSUPPORTED_REASON` for Threads, YouTube and LinkedIn), Ready, or Not ready.
  - Counts: unread and open.
  - Accounts with readiness, `missing_permission` and status.
  - CapabilityChips: text max length; attachment kinds IMAGE/VIDEO/AUDIO/FILE with extensions and max bytes; emoji; location; tracked links; delete or no-delete; no-edit; windowed.
  - Button **Open chat** (to `/dms/<network>`) or **Connect** (to `/settings/social-accounts`).
- [ ] Sidebar per-network badge with the unread count (`SocialChatNav`, which is `socialChatChannels{platform,enabled,unread}`).
- [ ] Sidebar 3-dot menu:
  - "Show unread" goes to `?list=unread`.
  - "Mark all read" calls `markSocialConversationsRead(platform)`, which returns a count, then a toast, then a refetch of the nav and tables.

### Server behaviour
- [ ] Capabilities are written in one place (`S:…/social.chat.channels.ts`):
  - Instagram and Messenger: one file per message; no edit or unsend.
  - X: pictures, GIFs and video; can delete its own copy; no edit.
  - Threads, YouTube and LinkedIn: no DMs.
- [ ] `enabled` means any connected account is ready (has the messaging permission and is linked to a Page).
- [ ] `markSocialConversationsRead` zeroes unread for one network and returns how many chats were unread. Nothing is sent.

### MCP
- [ ] **Duncit:** `marketing_social_chat_channels`, `marketing_social_dm_summary`, `marketing_mark_social_conversations_read`.
- [ ] **dashapp must expose:** `marketing_dm_channels`, `marketing_dm_summary`, `marketing_dm_mark_all_read` (needs `mcp_reason`).

### dashapp today
- **Status:** missing.
- **Gaps:**
  - No DM section, nav badges, per-network sub-routes or capability matrix.
  - The `D:ui/src/PortalApp.tsx` router only knows `/o/:org/:section`, so it cannot route `/dms/:network?chat=`.

---

## 5. dm-chat-thread: the chat workspace (list + thread)

**Duncit routes:** `/dms/:network` → `DmChatPage`. Query params: `?chat=<id>` and `?list=all|unread|mine|flagged`.

**Sources:**
- `M:pages/direct-messages/chat/` (7 files): `DmChatPage.tsx`, `ChatWorkspace.tsx`, `ChatList.tsx`, `ChatListItem.tsx`, `OpenChat.tsx`, `useChatList.ts`, `index.ts`.
- `M:pages/direct-messages/thread/` (12 files): `ThreadPane.tsx`, `ThreadHeader.tsx`, `MessageList.tsx`, `MessageBubble.tsx`, `BubbleContent.tsx`, `MessageMenu.tsx`, `ClosedPanel.tsx`, `LinkInsightsDialog.tsx`, `LinkClicksTable.tsx`, `linkClickColumns.ts`, `useRightClick.ts`, `useThread.ts`.
- `M:pages/direct-messages/ScoreChip.tsx`, `LeadTag.tsx`.
- `M:pages/inbox-page/dms/` (`ParticipantId.tsx`, `WindowNotice.tsx`, `useConversationActions.ts`).
- `M:pages/inbox-page/new-message-form/` (5 files).
- `M:pages/inbox-page/dm.queries.ts`.

**Size:** 31.

### Screens: workspace
- [ ] A network that is not enabled shows its ChannelCard instead of the workspace (`DmChatPage.tsx`).
- [ ] Layout: list 320px | thread | details 320px. On narrow screens the details open as a drawer and the list and thread swap with a back button (`ChatWorkspace.tsx`).
- [ ] Header with ChatTools and a **New message** button.
- [ ] Chat list (`useChatList.ts`, `ChatList.tsx`):
  - Tabs all, unread, mine and flagged (URL `?list=`).
  - Filters: platform, an account select (shown only when there is more than one account), and unread meaning `unread_count >= 1`.
  - Search, debounced 300ms.
  - Page of 30, with "Show more" up to 100.
  - Sort `last_message_at desc`.
  - Polls every 15s while the tab is visible.
- [ ] List item (`ChatListItem.tsx`):
  - Avatar with an unread badge; the name is bold when unread.
  - Time as a clock time today, otherwise a day label.
  - Last text.
  - ScoreChip (`chat_score` and `chat_label` HOT_LEAD/INTERESTED/SUPPORT/COMPLAINT/GENERAL/SPAM).
  - LeadTag (mapped lead).
  - AutoReplyTag.
- [ ] Open chat (`OpenChat.tsx`, `useThread.ts`):
  - The thread polls every 15s.
  - It is marked read automatically, once per new inbound message (`markSocialConversationRead`).
  - If the chat's platform differs from the URL, it redirects.

### Screens: thread
- [ ] ThreadHeader:
  - Back (mobile), avatar, name, "@username · account".
  - Score chip.
  - Chat theme picker (bubble colour per user).
  - "Export this chat" (managers).
  - Details toggle.
- [ ] MessageList:
  - `role=log`, with day separator chips.
  - Auto-scroll to the newest message.
  - The thread is faded when the window is CLOSED.
- [ ] MessageBubble:
  - Ours on the right in the chat theme colour, theirs on the left.
  - Meta line: `sent_by_name` and time.
  - Chips: "Automated" (`automated`) and "Human agent" (`tag`).
  - A failed message shows its error.
  - Right-click or the More button opens the menu.
- [ ] BubbleContent:
  - A deleted message shows italic "deleted".
  - A location shows a Google Maps link with its label.
  - Text.
  - Attachments: image, sticker, video player, audio player, file link.
  - A link-clicks chip per tracked link.
- [ ] MessageMenu:
  - **Copy text**.
  - **Link insights**.
  - **Edit**, disabled with "not supported".
  - **Delete**, disabled with a reason: the network can't, this message can't (`can_delete`), or managers only. It asks for confirmation, then calls `deleteSocialMessage`.
- [ ] LinkInsightsDialog: see group 7.
- [ ] Footer (`ThreadPane.tsx`), shown in this order:
  - a missing-permission warning;
  - the ClosedPanel when the window is CLOSED (why, and "open in the network" by hand);
  - the HUMAN_AGENT window notice;
  - the composer (group 6);
  - the AutoReplySwitch.
- [ ] WindowNotice (`inbox-page/dms/WindowNotice.tsx`):
  - OPEN: success, "until <window_closes_at>".
  - HUMAN_AGENT: a warning.
  - CLOSED: info.
  - Plus an opted-out notice.
- [ ] ParticipantId (`inbox-page/dms/ParticipantId.tsx`): shows the scoped network ID with Copy.

### Forms: New message (`inbox-page/new-message-form/new-message.types.tsx`)
- [ ] `account_id`: a select of Instagram and Facebook accounts that are not EXPIRED and have the messaging permission. Required.
- [ ] `recipient`: digits (a scoped ID) or `@handle` (`isSocialHandle`). Required.
- [ ] `text`: required, at most the network's `DM_MAX_LENGTH` (Instagram 1000, Facebook 2000, X 10000), with each emoji counted as one.
- [ ] Server refusal is shown inline. `NO_CONVERSATION` with a `profile_url` extension shows `OpenInNetwork` (copy the text, then open the profile to send by hand).
- [ ] It calls `sendNewSocialMessage({account_id, recipient, text, allow_placeholders})`.

### Server behaviour
- [ ] **Conversation entity** (`S:…/social.conversation.model.ts`) has these fields:
  - account and participant `{external_id, username, name, avatar_url, profile_url}`;
  - `last_message_at`, `last_inbound_at`, `last_message_text`, `unread_count`;
  - `status` OPEN/REPLIED/DONE/SPAM and `assignee`;
  - `ai_sentiment`, `ai_severity`, `chat_score`, `chat_label`, `chat_score_reason`, `chat_scored_at`;
  - `opted_out`;
  - lead links (`marketing_lead_id`, mapped lead, pipeline lead);
  - `ai_reply{...}`;
  - `sentiment{score, mood, trend, urgency, emotions, reason, advice[], read_at, history[]}`;
  - `window_state` and `window_closes_at`, which are computed.
- [ ] **Message entity** has these fields:
  - `direction` IN/OUT, `text`, `attachments[{type,url,name}]`, `sent_at`;
  - `status` RECEIVED/SENT/FAILED and `error`;
  - `sent_by_name`, `automated`, `tag`;
  - `location{lat,lng,label}`;
  - `links[{id,url,short_url,clicks,last_clicked_at}]`;
  - `deleted_at` and `can_delete`.
- [ ] **Thread payload:** `{conversation, messages, missing_permission, max_length, detected_language, ai_replies_today}` (`social.conversations.ts`).
- [ ] **Views** are the same as comments (open, flagged, unassigned, mine), plus unread. Assign uses `assignSocialConversation`. Status uses `setSocialConversationStatus`. Read uses `markSocialConversationRead`.
- [ ] **Send** (`social.dm.send.ts`) checks, before anything goes:
  - the conversation exists and the text fits;
  - the person has not opted out (for automation);
  - the window allows it (`sendTerms`: RESPONSE, or the HUMAN_AGENT tag for a person only);
  - the account holds the messaging permission and is linked to a Page;
  - no other send to this conversation is in flight (send lock).

  The send is a MarketingRun. The message is kept with SENT/FAILED.
- [ ] **New message** (`social.dm.start.ts`):
  - It never opens a conversation. It finds one the person started (stored, or read from Meta by username on Instagram), then sends through the same path.
  - Otherwise it refuses `NO_CONVERSATION` with the person's profile URL.
- [ ] **Delete a sent message:** manager roles (`MANAGE_ROLES` in `social.chat.resolver.ts`), only where the network allows it (X).
- [ ] **Permissions:** `DM_ROLES` (`social.chat.resolver.ts`) for reading and working. `MANAGE_ROLES` for export and delete. The UI mirror is `M:pages/direct-messages/roles.ts` (`canManageChats`, `canMapChats`).

### MCP
- [ ] **Duncit tools:**
  - Read and triage: `marketing_social_conversations_table`, `marketing_social_conversation`, `marketing_social_inbox_items_table`.
  - Status and read state: `marketing_assign_social_conversation`, `marketing_set_social_conversation_status`, `marketing_mark_social_conversation_read`.
  - Sending and deleting: `marketing_send_social_message`, `marketing_send_social_chat_message`, `marketing_send_new_social_message`, `marketing_delete_social_message`.
- [ ] **dashapp must expose:**
  - Reads: `marketing_conversations_list`, `marketing_conversation_get` (thread with window state).
  - Status and read state: `marketing_conversation_assign`, `marketing_conversation_set_status`, `marketing_conversation_mark_read`.
  - Sending: `marketing_conversation_send` (text, attachment, location; window and opt-out enforced; needs `mcp_confirm` because it writes to a person), `marketing_conversation_start` (the new message to someone who wrote first).
  - Deleting: `marketing_message_delete` (manager, `mcp_confirm`).

### dashapp today
- **Paths:** `D:portals/marketing/portal.json` module `inbox` with `kind = dm`, a flat record and no messages.
- **Status:** missing.
- **Gaps:**
  - No conversation or message entities, thread, polling, unread counts, read receipts or send path.
  - No messaging window enforcement and no opt-out handling.
  - No message delete, link chips, attachments or locations.
  - No chat theme.
  - No ui chat or thread components (see shared needs).

---

## 6. dm-composer-ai: composer, placeholders, location, AI drafting, auto-reply switch

**Duncit routes:** `/dms/:network` (thread footer).

**Sources:**
- `M:pages/direct-messages/composer-form/` (10 files): `chat-composer.form.tsx`, `chat-composer.types.tsx`, `AttachButton.tsx`, `EmojiPicker.tsx`, `emoji.ts`, `Pending.tsx`, `attachments.ts`, `useAttachment.ts`, `useComposerDialogs.ts`, `index.tsx`.
- `blanks-form/` (6 files).
- `location-form/` (4 files).
- `reply-options-form/` (6 files).
- `auto-reply/` (3 files).

**Size:** 29.

### Forms: composer (`chat-composer.types.tsx`)
- [ ] `text`: up to the channel `max_length`, with emoji counted as one.
- [ ] `attachment`: one file. The rule is chosen by MIME prefix and extension and limited by `max_bytes` (from `socialChatChannels.attachments`). It is uploaded to `/marketing/chats` with a progress bar (`useAttachment.ts`, `Pending.tsx`).
- [ ] `location`: optional.
- [ ] At least one of text, attachment or location is required.
- [ ] Keys: Enter sends, Shift+Enter adds a newline, and the handling is IME-safe.
- [ ] Emoji picker: a grid of 60 emoji (`EmojiPicker.tsx`, `emoji.ts`).
- [ ] The caption "links are tracked" is shown when the text has a URL.
- [ ] **AI Suggest** opens ReplyOptionsDialog first, then `suggestSocialMessage(id, options)`, and fills the box.
- [ ] Voice dictation mic (`ChatMicButton` / `useChatVoice`).
- [ ] **Send** runs the BlanksDialog guard, then `sendSocialChatMessage({conversation_id, text?, attachment?, location?, allow_placeholders?})`.

### Forms: placeholders (`blanks-form/blanks.ts`, `blanks.types.tsx`, `BlanksDialog.tsx`, `useBlankGuard.ts`)
- [ ] Detection: `{{x}}`, `{x}`, `[x]`, `<x>`, `____`, `XXXX` (`@duncit/regex` PLACEHOLDER). A bracketed email, https URL or phone counts as a value, not a blank.
- [ ] A named blank is asked once.
- [ ] A preview highlights the fills.
- [ ] Buttons: "Fill and send" / "Fill", and "Send as written" / "Edit myself".
- [ ] Each answer is required and must not itself be a placeholder. The filled message must stay within the maximum.
- [ ] The server repeats the check (`S:…/social.chat.blanks.ts`): a send that still has a blank is refused unless `allow_placeholders`.

### Forms: location (`location-form/location.types.tsx`)
- [ ] `latitude` with |x| ≤ 90, `longitude` with |x| ≤ 180, `label` up to 200 characters.
- [ ] "Use my location" uses browser geolocation, with a warning when it is denied.
- [ ] The server sends it as a map link (`social.chat.content.ts`).

### Forms: reply options (`reply-options-form/reply-options.types.tsx`, `copy.ts`)
- [ ] `basis` HISTORY|PROMPT (radio, default HISTORY).
- [ ] `prompt`: 3–1000 characters, required only when the basis is PROMPT.
- [ ] `language`: AUTO plus 13 languages (ENGLISH, HINDI, HINGLISH, BENGALI, GUJARATI, KANNADA, MALAYALAM, MARATHI, ODIA, PUNJABI, TAMIL, TELUGU, URDU), default AUTO. AUTO shows the detected language (`detected_language`).
- [ ] Purposes:
  - SUGGEST.
  - AUTO_REPLY: shows a notice that the AI will write as the brand.
  - CHANGE_AUTO_REPLY.

### Screens: auto-reply switch (`auto-reply/AutoReplySwitch.tsx`, `AutoReplyOptions.tsx`, `AutoReplyTag.tsx`)
- [ ] The switch per chat:
  - Turning it on asks for ReplyOptions with the AUTO_REPLY purpose. Only managers may start it.
  - Anyone may stop it.
  - It calls `setSocialAutoReply(id, enabled, options)`.
- [ ] Paused alert: the `pause_reason` (HUMAN_ASKED, INJECTION, SENSITIVE, UNSURE, UNSAFE_REPLY, LIMIT, FAILED) and **Resume**.
- [ ] An options line with **Change**, and a link to the Automation settings.

### Server behaviour
- [ ] **Content split** (`social.chat.content.ts`): file first, then text, then the location map link, each as its own message (Meta takes one thing per message).
- [ ] **Tracked links** (`social.chat.links.ts`):
  - Every URL in an outgoing message becomes a short link.
  - There is one short link per address per conversation.
  - A refused address goes out as typed.
  - This depends on Short Links (another part; dashapp has marketing `links`).
- [ ] **Suggest** (`social.inbox.ai.ts` `suggestDirectMessage`):
  - HISTORY answers the person's latest words. PROMPT writes what the marketer asks, with the chat alongside.
  - The prompt is checked for injection before use (`social.reply.options.ts`).
  - The language is the one picked, or the one detected by `social.reply.language.ts` (null when it cannot tell).
  - It is a MarketingRun.
- [ ] **Auto-reply per chat:**
  - Scope (`social.aiReply.scope.ts`): chats switched on, plus (when the team setting answers every chat) chats nobody switched. A chat a person switched off stays off.
  - Queue (`social.aiReply.queue.ts`): an answer is due after a short wait following the person's message. Nothing happens for paused, opted-out or spam chats, or for history from before the window.
  - Engine (`social.aiReply.ts`) checks, in order:
    - the master switch, the hours, the window, the opt-out, and the caps per chat and per account;
    - the IN guard (`social.aiReply.guard.ts`: attempts to change rules or reveal them, staff claims, requests for a human);
    - the draft from public facts only (`social.aiReply.draft.ts`, `social.aiReply.facts.ts`);
    - the OUT guard: no link, email, phone, price, id or key not in the facts, no prompt leak, no blanks;
    - a re-check for newer messages.

    Then it sends through the normal send path. On any refusal the chat is paused with a reason and flagged for a person.
  - The scheduler runs AI-REPLY every 10s (`social.automation.scheduler.ts`).

### MCP
- [ ] **Duncit:** `marketing_suggest_social_message`, `marketing_set_social_auto_reply` (documented: "On is for managers; it also takes the chat off pause, so read pause_reason first"), `marketing_send_social_chat_message`.
- [ ] **dashapp must expose:**
  - `marketing_conversation_suggest_reply` (basis, prompt, language).
  - `marketing_conversation_set_auto_reply` (manager to enable, `mcp_confirm`).
  - `marketing_conversation_send` (shared with group 5), with an `allow_placeholders` flag and a server-side blank check.

### dashapp today
- **Status:** missing.
- **Gaps:**
  - No composer, attachments in chat, emoji, location, voice dictation, placeholder guard or AI drafting.
  - No per-chat auto-reply with guards.
  - No language detection.
  - `D:portals/marketing/web/src/Inbox.tsx` has only a plain reply textarea.

---

## 7. dm-reviews-export-links: AI review, export, link insights

**Duncit routes:** `/dms` (ChatTools), `/dms/:network` (ThreadHeader export, details Reviews, MessageMenu Link insights).

**Sources:**
- `M:pages/direct-messages/review-form/` (7 files): `ChatReviewDialog.tsx`, `ReviewPanel.tsx`, `SummaryView.tsx`, `chat-review.form.tsx`, `chat-review.types.tsx`, `useChatReviews.ts`, `index.tsx`.
- `export-form/` (4 files).
- `period.ts`, `PeriodFields.tsx`.
- `thread/LinkInsightsDialog.tsx`, `thread/LinkClicksTable.tsx`, `thread/linkClickColumns.ts`.

**Size:** 15.

### Forms: period (`period.ts`, `PeriodFields.tsx`)
- [ ] `period` is one of TODAY, YESTERDAY, LAST_7_DAYS, LAST_30_DAYS, ALL or CUSTOM.
- [ ] For CUSTOM, `from` and `to` (yyyy-MM-dd) are required and `to` must be on or after `from`.
- [ ] Days are counted in the admin's time zone (`S:…/social.chat.period.ts`).

### Screens: AI review
- [ ] ReviewPanel:
  - A period form and a "Run review" button calling `createSocialChatSummary({scope: platform|conversation_id, period…})`.
  - The last 5 summaries, newest first (`socialChatSummaries(platform, conversation_id, limit 5)`).
  - Scope is per network, or one conversation from the details pane.
- [ ] SummaryView shows:
  - Meta: period, messages, conversations, created_by_name and created_at.
  - overview.
  - hot_chats `{conversation_id, person, why}`, each clickable to open the chat.
  - highlights, questions, complaints, follow_ups, tomorrow_plan.

### Screens: export
- [ ] `ChatExportDialog`, managers only:
  - Period (default LAST_30_DAYS) and format CSV|JSON|TXT.
  - A privacy notice.
  - `exportSocialChats` returns `{filename, mime_type, content, conversations, messages, truncated}`. The file downloads, and a toast warns when the result was truncated.

### Screens: link insights
- [ ] LinkInsightsDialog (`socialChatLinkInsights(message_id)`):
  - Per link: `short_url`, `url`, clicks, visitors and last click.
  - Breakdown cards: countries, devices and "opened from" platforms.
  - A link to the full short-link analytics.
- [ ] LinkClicksTable (`socialChatLinkClicks(message_id, link_id, query)`), server-paged. Columns: who (visitor name or number), times opened, `clicked_at`, platform, referrer host, device type, OS, browser, country, region, city and consent signal. A visitor without consent is shown as anonymous.

### Server behaviour
- [ ] **Summary** (`social.chat.summary.ts`): AI Library prompts; each summary is stored and re-readable without paying again; it is a MarketingRun.
- [ ] **Export** (`social.chat.export.ts`):
  - CSV is one row per message, JSON is the conversations as data, TXT is a transcript.
  - Every export is logged with who took it and what it covered.
  - There is a row cap, after which the result is `truncated`.
  - `MANAGE_ROLES` only.
- [ ] **Clicks** (`social.chat.clicks.ts`): the visitor is the known member, else a salted address hash. A click without consent carries neither.

### MCP
- [ ] **Duncit:** `marketing_social_chat_summaries`, `marketing_create_social_chat_summary`, `marketing_export_social_chats`, `marketing_social_chat_link_insights`, `marketing_social_chat_link_clicks`.
- [ ] **dashapp must expose:**
  - `marketing_chat_reviews_list`.
  - `marketing_chat_review_create` (costs an AI call, needs `mcp_reason`).
  - `marketing_chats_export` (manager, audited).
  - `marketing_chat_link_insights` and `marketing_chat_link_clicks`.

### dashapp today
- **Paths:** `D:portals/marketing/server/src/links.rs` and the `links` module (short links exist, but are not wired to chats).
- **Status:** missing.
- **Gaps:**
  - No chat summaries entity or AI call.
  - No chat export (CSV, JSON or TXT) with an audit log.
  - No per-message link tracking or click drill-down.
  - No period helper in the admin's time zone.

---

## 8. dm-details-leads: details pane, score, sentiment, lead mapping

**Duncit routes:** `/dms/:network?chat=` (right pane or drawer).

**Sources:**
- `M:pages/direct-messages/details/` (10 files): `DetailsPane.tsx`, `DetailsSection.tsx`, `PersonHeader.tsx`, `ScoreCard.tsx`, `SentimentSection.tsx`, `LeadSection.tsx`, `PipelineLead.tsx`, `LinksSection.tsx`, `FilesSection.tsx`, `shared-items.ts`.
- `lead-map-form/` (5 files).

**Size:** 15.

### Screens
- [ ] PersonHeader:
  - A 64px avatar and the name, linked to `profile_url`.
  - LeadTag and ParticipantId (copy).
  - A **Map lead** button and **Refresh person** (`refreshSocialParticipant`).
- [ ] ScoreCard:
  - The score chip and a progress bar 0–100, the reason and the scored-at time.
  - **Score again** (`scoreSocialConversation`).
- [ ] Accordion sections (`DetailsSection.tsx`):
  - **Sentiment:**
    - Mood and score chip (POSITIVE/NEUTRAL/NEGATIVE/MIXED, 0–100), trend UP/STEADY/DOWN, urgency, emotions (10 kinds) and a bar.
    - The reason and an advice list.
    - History bars when there are at least 2 points.
    - **Analyse** / **Analyse again** (`analyseSocialConversation`).
  - **Lead:**
    - The mapped lead with a link, by whom and when (or "auto").
    - The pipeline lead (`PipelineLead.tsx`): pipeline, stage, source, created; **Open in CRM**, or an **Add to CRM** menu.
    - **Map** / **Change**, and **Unmap** with a confirm (`unmapSocialConversation`).
    - **Create lead** when there is no `marketing_lead_id` (`createLeadFromSocialConversation`, which returns `{lead_id, merged, thread}`).
  - **Work:** InboxWorkBar and the owner dialog (assign, status).
  - **Window**, when the network is windowed: the state and when it closes.
  - **Auto-reply:**
    - The state, and who switched it and when.
    - `ai_replies_today`.
    - "What AI knows" (its facts).
  - **Links:** shared links, de-duplicated, with clicks and who clicked (`LinksSection.tsx`, `shared-items.ts`).
  - **Files:** a pictures grid, files and places, latest first, excluding deleted (`FilesSection.tsx`).
  - **Reviews:** ReviewPanel scoped to this conversation (group 7).

### Forms: map lead (`lead-map-form/lead-map.types.tsx`, `LeadField.tsx`)
- [ ] `type`: `''` (any) or a lead type. Duncit types are Duncit-only; see excluded. In dashapp the choices are `contacts` and CRM `leads`.
- [ ] `lead`: an Autocomplete searched on the server (`socialChatLeadOptions(conversation_id, type, search)`, debounced 300ms). Matches come first with `matched_on` chips: HANDLE, PHONE, EMAIL, MARKETING_LEAD. Required.
- [ ] `update_social`: a switch, default true ("add this profile to the lead").
- [ ] Result `social` is one of ADDED, ALREADY_THERE, NO_PROFILE, NOT_KEPT or FULL, shown as a toast.

### Server behaviour
- [ ] **Score** (`social.chat.score.ts`):
  - A chat waits as PENDING after each inbound message and the next pass scores it.
  - The label is one of HOT_LEAD, INTERESTED, SUPPORT, COMPLAINT, GENERAL or SPAM, with a score 0–100, a reason and a needs-person flag.
  - AI Library prompts.
- [ ] **Sentiment** (`social.chat.sentiment.ts`):
  - It produces a score 0–100, mood, trend, urgency, emotions, reason and advice, and the history is kept.
  - It runs after inbound messages when Automation `auto_sentiment` is on, and on Analyse.
- [ ] **Lead mapping** (`social.chat.leads.ts`, `social.chat.match.ts`, `social.chat.leadNames.ts`, `social.chat.pipeline.ts`):
  - It maps automatically when the handle, phone or email matches exactly one lead. A shared name is never enough.
  - Mapping a CRM lead adds the profile to the lead: it fills an empty social link, otherwise adds one, and never overwrites.
  - The pipeline position comes from the marketing lead pipeline.
- [ ] **Create lead from chat:** it merges into an existing lead when one matches (`merged`).
- [ ] **Permissions:** mapping needs both DM and CRM read/write roles (`social.automation.resolver.ts`).

### MCP
- [ ] **Duncit:** `marketing_score_social_conversation`, `marketing_analyse_social_conversation`, `marketing_refresh_social_participant`, `marketing_social_chat_lead_options`, `marketing_map_social_conversation`, `marketing_unmap_social_conversation`, `marketing_create_lead_from_social_conversation`.
- [ ] **dashapp must expose:**
  - AI reads: `marketing_conversation_score`, `marketing_conversation_analyse`, `marketing_conversation_refresh_person`.
  - Lead options: `marketing_conversation_lead_options` (searches marketing `contacts` locally, plus CRM leads mirrored by events).
  - Lead writes: `marketing_conversation_map_lead`, `marketing_conversation_unmap_lead`, `marketing_conversation_create_contact` (creates a marketing contact and emits an event for the CRM).

### dashapp today
- **Paths:** `D:portals/marketing/portal.json` `contacts` (has `origin = social`), and the reactions `crm.leads.created`/`updated` that mirror leads into contacts.
- **Status:** missing.
- **Gaps:**
  - No details pane, chat score, sentiment history or lead-match keys.
  - No mapping UI.
  - No "create contact from chat" with merge.
  - No pipeline lookup.
  - Cross-portal lead writes must go by event (no coupling), which today exists only for CRM to marketing.

---

## 9. dm-automation: Direct messages › Automation settings

**Duncit routes:** `/dms/automation` → `DmAutomationPage`.

**Sources:** `M:pages/direct-messages/automation/` (8 files): `DmAutomationPage.tsx`, `queries.ts`, `index.ts`, and `dm-automation-form/{dm-automation.form.tsx, dm-automation.sections.tsx, dm-automation.types.tsx, dm-automation.copy.ts, index.tsx}`.

**Size:** 8.

### Forms (`dm-automation.types.tsx`; server defaults `S:…/social.automation.settings.ts` `DM_AUTOMATION_DEFAULTS`)
- [ ] **Reply:**
  - Switches: `ai_reply_enabled` (default true), `ai_reply_all_chats` (false), `ai_reply_new_chats` (false), `ai_reply_approval` (false).
  - `ai_reply_delay_seconds` 5–600 (default 10).
  - `ai_reply_chat_cap` 1–100 (default 20).
  - `ai_reply_account_cap` 1–1000 (default 200).
- [ ] **Schedule:**
  - `ai_reply_schedule` ALWAYS|BETWEEN|OUTSIDE.
  - `ai_reply_from` and `ai_reply_to` as HH:mm (defaults 20:00 and 09:00). They must differ and are in the admin's time zone. They are shown only when the schedule is not ALWAYS.
- [ ] **Voice:**
  - `ai_reply_tone` FRIENDLY/PROFESSIONAL/PLAYFUL/CONCISE.
  - `ai_reply_basis` HISTORY|PROMPT, with `ai_reply_prompt` required when the basis is PROMPT.
  - `ai_reply_language` AUTO plus the 13 languages.
  - `ai_reply_knowledge`, up to 4000 characters.
  - `ai_reply_disclosure`, up to 200 characters. The default names the brand and "Reply HUMAN"; dashapp uses the organization's name.
- [ ] **Handoff:**
  - `ai_reply_handoff_keywords`: a comma list of up to 20 entries of 30 characters (default HUMAN, AGENT, REAL PERSON, CALL ME).
  - `ai_reply_handoff_message`, up to 500 characters.
- [ ] **Follow-up:** `follow_up_enabled` (false) and `follow_up_hours` 1–20 (default 4). It is sent once, only inside the 24-hour window.
- [ ] **Care:**
  - `auto_sentiment` (true), `auto_map_leads` (true), `auto_lead_from_hot` (false).
  - `auto_close_days` 0–90 (0 means off).
- [ ] A safety info alert, read-only for non-managers, with a save that replaces the whole document.

### Server behaviour
- [ ] A singleton document, with every save change-logged. Nothing a setting changes can loosen the window, opt-out, guards or facts, which are enforced in code.
- [ ] CHAT-CARE runs every minute (`social.automation.scheduler.ts`, `social.chat.care.ts`). Each part runs independently:
  - profile refresh;
  - auto-mapping leads;
  - sentiment;
  - follow-ups;
  - hot chat to a lead in the pipeline;
  - closing quiet chats as DONE after `auto_close_days`.
- [ ] AI-REPLY runs every 10s (group 6).
- [ ] Permissions: reading for DM roles; enabling or changing for managers; switching off for anyone.

### MCP
- [ ] **Duncit:** `marketing_social_dm_automation` and `marketing_update_social_dm_automation`. The latter is documented as "replaces every setting, so read first".
- [ ] **dashapp must expose:** `marketing_dm_automation_get` and `marketing_dm_automation_update` (manager, `mcp_confirm`, full replace).

### dashapp today
- **Status:** missing.
- **Gaps:**
  - The settings singleton and its form.
  - The schedule window in the org time zone.
  - The tone, knowledge and disclosure.
  - Handoff keywords.
  - The follow-up job and the care jobs.
  - AI facts restricted to public organization knowledge (dashapp: website KB/FAQ via events), replacing Duncit's pods.

---

## 10. dm-followers: Direct messages › Followers

**Duncit routes:** `/dms/followers` → `FollowersPage`, with tabs `?selectedtab=list|messages|reads|settings` and `?network=`.

**Sources:** `M:pages/direct-messages/followers/` (35 files):
- Root: `FollowersPage.tsx`, `copy.ts`, `queries.ts`, `index.ts`.
- `accounts/` (`AccountCard.tsx`, `AccountCards.tsx`).
- `list/` (`FollowersTab.tsx`, `follower-columns.tsx`, `FollowerCells.tsx`, `follower-actions.tsx`, `FollowerBulkBar.tsx`, `NetworkFilter.tsx`).
- `logs/` (`MessageLog.tsx`, `ReadLog.tsx`, `log-columns.tsx`).
- `bulk-form/` (4 files).
- `message-form/` (5 files, including `ByHandNotice.tsx`).
- `import-form/` (6 files, including `parse-file.ts`, `FilesField.tsx`).
- `settings/` (`SettingsTab.tsx` and `follower-settings-form/` with 4 files).

**Size:** 35.

### Screens
- [ ] Page:
  - Tabs list, messages, reads and settings.
  - A guided tour.
  - Polls setup every 5s while any account is reading.
- [ ] AccountCards (`socialFollowerAccounts`), each showing:
  - Followers count versus listed, reachable, and left in the last 30 days.
  - The list source note: NETWORK, CHAT or FILE.
  - The block note: FILE_ONLY, SWITCHED_OFF, NEEDS_PERMISSION or RECONNECT, with `missing_permission`.
  - Last read, failed or updating.
  - **Update list**: not shown for FILE_ONLY, disabled when blocked, managers only (`readSocialFollowers`).
  - **Add file**: not shown for YouTube, managers only.
- [ ] NetworkFilter: chips with listed counts.
- [ ] Followers table (`socialFollowersTable(query, platform, reachable)`), server-paged, default sort `first_seen_at desc`, with row selection. Columns:
  - Follower: avatar, name, @handle, verified.
  - Network.
  - Account (enum).
  - Reach: NOW, BY_HAND or NONE, plus the reason (16 values, from READY to REFUSED).
  - State (enum FOLLOWING/LEFT).
  - Sources (enum).
  - Followers count.
  - Followed at (hidden by default).
  - First seen.
  - Last messaged.
  - Messages (hidden).
  - Do not message (hidden).
- [ ] Toolbar: a "Reachable only" switch.
- [ ] Row actions (`follower-actions.tsx`):
  - **Message**, disabled when reach is NONE.
  - **Open chat**, when there is a `conversation_id`.
  - **Open profile**.
  - Toggle **Do not message**.
- [ ] FollowerBulkBar:
  - The chosen count.
  - Warnings when bulk is off, or when more than `bulk_max` are chosen.
  - **Message chosen** (managers; previews with `socialFollowerBulkPreview(follower_ids)`, returning `{chosen, sendable, left_out[{reason,count}]}`).
  - **Mark do-not-message** (`setSocialFollowersDoNotMessage(ids, value)`, which returns a count).
  - **Clear**.
- [ ] Messages log (`socialFollowerMessagesTable`). Columns:
  - Follower, Network, Account, Message.
  - Status: QUEUED/SENDING/SENT/FAILED/SKIPPED/CANCELLED.
  - Why: a LOG_REASONS enum plus the error.
  - Way: DIRECT/BULK/BY_HAND.
  - By, Created, Due (hidden), Finished.
  - Action **Stop**: for a batch in QUEUED status, with a confirm (`cancelSocialFollowerMessages(batch_id)`, which returns a count).
- [ ] Reads log (`socialFollowerReadsTable`). Columns:
  - Started, Network, Account.
  - Source, with the file name.
  - Status: RUNNING/DONE/PARTIAL/FAILED.
  - Found, Added, Returned, Left, Skipped.
  - Error.
  - By (or "by schedule").
  - Ended.

### Forms
- [ ] **Bulk message** (`bulk-form/bulk-message.types.tsx`):
  - Shows who it reaches, and who is left out by reason.
  - `text` is required, at most `BULK_MAX_LENGTH` (the minimum DM limit, 1000), and only the `{name}` placeholder is allowed.
  - It calls `queueSocialFollowerMessages({follower_ids, text})`, which returns `{batch_id, sendable}`.
- [ ] **Single message** (`message-form/follower-message.types.tsx`):
  - Shows "from account · network", and the window "until" time.
  - The maximum is `max_length` when reach is NOW, otherwise 10000.
  - It runs the blanks guard.
  - It calls `sendSocialFollowerMessage`.
  - For BY_HAND, ByHandNotice explains the reason, offers "copy the words" and "open profile", and the button "Record as sent" calls `recordSocialFollowerMessage`.
- [ ] **Import file** (`import-form/follower-file.types.tsx`, `parse-file.ts`):
  - `account_id`: a select of accounts other than YouTube.
  - Instagram how-to steps.
  - Files: `.json`, `.csv` or `.txt`, several at once. It parses the Instagram export `followers_1.json` (`string_list_data`) and CSV with header detection of username, name and date columns, strips a BOM, and reports the problems EMPTY, FOLLOWING (the wrong file) or UNREADABLE.
  - At most 20,000 rows; `file_name` up to 200 characters.
  - `whole_list` switch, default false. Only a whole list marks people as left.
  - It calls `importSocialFollowers({account_id, file_name, whole_list, rows[{username, name?, followed_at?}]})`, which returns `{id, found, added, left, skipped}`.
- [ ] **Settings** (`settings/follower-settings-form/*`; server `FOLLOWER_SETTINGS_DEFAULTS`):
  - Reading:
    - `auto_read` (true), `check_chats` (true), `x_followers` (false).
    - `read_every_hours` 1–168 (24).
    - `x_read_limit` 100–20000 (1000), shown only when `x_followers` is on.
  - Bulk:
    - `bulk_enabled` (true).
    - `bulk_max` 1–100 (25).
    - `bulk_gap_seconds` 10–600 (30).
    - `bulk_person_gap_days` 0–90 (7).
    - `bulk_schedule` ALWAYS|BETWEEN (BETWEEN), with `bulk_from` and `bulk_to` HH:mm (10:00 and 20:00).
  - Limits: `account_daily_limit` 1–500 (50).

### Server behaviour
- [ ] **Reach** (`S:…/followers/follower.reach.ts`), the single source of truth:
  - Instagram and Facebook: only people who wrote, inside the window, are NOW; others are BY_HAND.
  - X: followers who accept DMs are NOW.
  - YouTube, Threads and LinkedIn: NONE.
  - **Bulk** is stricter: only those who wrote to us, and on Meta only within 24 hours.
  - Opt-out and do-not-message always block.
- [ ] **Reading lists** (`follower.read.ts`, `providers/followers.ts`):
  - X lists followers (paid, capped by `x_read_limit`). YouTube lists public subscribers. Instagram is checked person by person for those who wrote. Facebook, Threads and LinkedIn give neither.
  - One read at a time per account (a lock), and each read is a log row.
  - Nobody is marked as having left unless the network gave the whole list.
- [ ] **Store** (`follower.store.ts`):
  - One row per person per account, matched by network id or username.
  - A username that moved is taken off the old row.
  - Known values are never blanked.
- [ ] **Import** (`follower.import.ts`): lines are re-checked on the server; invalid usernames are counted as skipped.
- [ ] **Send one** (`follower.send.ts`): through the DM send path (window, permission, lock, tracked links, run). Every attempt, including by-hand records, is a log row.
- [ ] **Bulk** (`follower.bulk.ts`):
  - Queued one row per person.
  - Sent one by one, with `bulk_gap_seconds` between them, inside the schedule and the account's daily limit, and not to anyone messaged within `bulk_person_gap_days`.
  - Reach is re-checked before each message.
  - A message cut off by a restart is closed as interrupted and never re-sent.
- [ ] **Scheduler** (`follower.scheduler.ts`): SEND every 10s (at most one per account), READ every 30 minutes for accounts due by `read_every_hours`.
- [ ] **Permissions** (`follower.resolver.ts`):
  - DM roles: read, message one, mark one, stop a send.
  - Managers: read a list, import a file, bulk send, settings.

### MCP
- [ ] **Duncit tools:**
  - Accounts and lists: `marketing_social_follower_accounts`, `marketing_social_followers_table`, `marketing_social_follower_messages_table`, `marketing_social_follower_reads_table`.
  - Bulk preview and settings: `marketing_social_follower_bulk_preview`, `marketing_social_follower_settings`.
  - Reading and importing lists: `marketing_read_social_followers`, `marketing_import_social_followers`.
  - Messaging: `marketing_send_social_follower_message`, `marketing_record_social_follower_message`, `marketing_queue_social_follower_messages`, `marketing_cancel_social_follower_messages`.
  - Marking and settings: `marketing_set_social_followers_do_not_message`, `marketing_update_social_follower_settings`.
- [ ] **dashapp must expose:**
  - Reads: `marketing_followers_accounts`, `marketing_followers_list`, `marketing_follower_messages_list`, `marketing_follower_reads_list`, `marketing_followers_bulk_preview`.
  - List and settings writes: `marketing_followers_read` (manager), `marketing_followers_import` (manager), `marketing_followers_settings_get`/`_update`.
  - Messaging: `marketing_follower_message_send` (`mcp_confirm`), `marketing_follower_message_record`, `marketing_followers_queue_bulk` (manager, `mcp_confirm`), `marketing_followers_cancel_bulk`.
  - Marking: `marketing_followers_set_do_not_message`.

### dashapp today
- **Paths:**
  - `D:portals/marketing/portal.json` `channels.followers` (a number only).
  - `D:portals/marketing/server/src/jobs.rs` `snapshot_followers` (a daily count per account into `_follower_snapshots`).
  - `D:portals/marketing/server/src/analytics.rs` (follower growth).
- **Status:** missing.
- **Gaps:**
  - Follower entities, reach computation, reading lists from X and YouTube, and the Instagram follow check.
  - File import parsing (Instagram JSON, CSV).
  - Do-not-message, single and bulk messaging with a queue, gap, schedule and caps.
  - The messages and reads logs, and the settings.
  - The row-selection bulk bar UI.

---

## 11. reels-projects: Reel Studio list

**Duncit routes:** `/studio/reels` → `ReelProjectsPage`. Nav: Create › Reel Studio.

**Sources:**
- `M:pages/reels/projects-list/` (`index.tsx`, `ProjectsTable.tsx`, `useProjectActions.ts`).
- `M:pages/reels/types.ts`, `format.ts`, `license.ts`, `queries.ts` (`REEL_PROJECTS`, `CREATE/UPDATE/DELETE_REEL_PROJECT`).
- `M:forms/reel-project/` (3 files).

**Size:** 9.

### Screens
- [ ] PageHeader: title, subtitle and **New reel** (`reels-new` tour anchor). A RunsGuide with 3 steps and a 2-step tour.
- [ ] Table (client-side `clientTableFetch` over `reelProjects`), id `reel-projects`, default sort `updated_at desc`. Search covers name, created_by and drive_url. Columns:
  - Cover: a 36px thumbnail, or a film icon.
  - Name.
  - Length: `formatReelDuration`, e.g. `0:07`.
  - Checks: a pass or fail chip from `last_check_pass`, or "—".
  - Posts: `posts_count`.
  - Views.
  - Updated.
  - Actions: open, delete.
- [ ] A row click opens `/studio/reels/:id`. Delete asks for a destructive confirm, then `deleteReelProject`, then a toast and a refetch.
- [ ] An empty state.

### Forms: project (`forms/reel-project/reel-project.types.tsx`)
- [ ] `name`: trimmed, required, up to 80 characters.
- [ ] `drive_url`: optional, up to 500 characters. When given it must be an https URL on a `google.com` host with `/folders/<id>` or `?id=<id>` (the id is at least 10 characters of `[\w-]`).
- [ ] The same dialog edits a project. It is titled Save instead of Create and is opened from the studio's "Edit details".
- [ ] Create, then navigate to the new studio.

### Server behaviour
- [ ] **Project entity** (`S:modules/ai/reel/reel.model.ts`):
  - Fields: name, `drive_url` and the parsed `drive_folder_id`, assets[], spec, messages[], variants[], checks[], posts[], `cover_at_ms`, created_by and timestamps.
  - The summary adds `asset_count`, `scene_count`, `duration_ms`, `cover_url`, `last_check_pass`, `posts_count` and `views` (`reel.shared.ts`).
- [ ] **Permissions** (`reel.resolver.ts` `REEL_ROLES`): super admin, marketing manager, marketing editor and AI manager. In dashapp these are marketing members.
- [ ] Delete removes the project and its exports' files.

### MCP
- [ ] **Duncit:** `marketing_reel_projects`, `marketing_reel_project`, `marketing_create_reel_project`, `marketing_update_reel_project`, `marketing_delete_reel_project`.
- [ ] **dashapp must expose:** `marketing_reels_list`, `marketing_reel_get` (spec, assets, messages, variants, checks, posts), `marketing_reel_create`, `marketing_reel_update`, `marketing_reel_delete` (`mcp_confirm`).

### dashapp today
- **Paths:** `D:portals/marketing/portal.json` `content` (format `reel` is a select option only), `media` (images and documents) and `banners`.
- **Status:** missing.
- **Gaps:** there is no reel project entity, list or derived summary (cover, checks, posts, views).

---

## 12. reels-studio-sources: studio shell, pane layout, sources and preview

**Duncit routes:** `/studio/reels/:projectId` → `ReelStudioPage`, a lazy chunk (`M:pages/reels/studio/lazy.tsx`, `index.tsx`).

**Sources:**
- `M:pages/reels/studio/`: `Studio.tsx`, `StudioToolbar.tsx`, `StudioSidePanel.tsx`, `MediaThumb.tsx`, `useReelActions.ts`.
- `layout/` (7 files): `StudioWorkspace.tsx`, `PaneFrame.tsx`, `PaneWindow.tsx`, `SplitDivider.tsx`, `LayoutMenu.tsx`, `layoutModel.ts`, `useStudioLayout.ts`.
- `preview/` (`PreviewPane.tsx`, `SafeZones.tsx`).
- `sources/` (18 files).

**Size:** 33.

### Screens: studio shell
- [ ] Not found: a warning when the project is null. A missing id redirects to the list.
- [ ] RunsGuide with a 5-step tour (create, sources, timeline, validate, export), dismissible.
- [ ] Toolbar (`StudioToolbar.tsx`):
  - Back to the list, and the name.
  - Chips: "N scenes · length", checks pass/fail count, and cover "at m:ss".
  - LayoutMenu.
  - Buttons: **Edit details**, **Validate** (needs scenes), **Variants**, **Cover** (sets the cover to the frame under the playhead, needs scenes), **History**, **Analytics**, **Exports**, and **Export** (primary, needs scenes).
- [ ] Side panel tabs Chat, Create and Edit (URL `selectedtab`). Selecting a timeline item switches to Edit (`StudioSidePanel.tsx`).

### Screens: pane layout
- [ ] Four panes: SOURCES, PREVIEW, SIDE and TIMELINE (`layoutModel.ts`).
  - Each is DOCKED, POPPED (a floating window) or CLOSED.
  - Docked limits: SOURCES 240–640 (start 320), PREVIEW at least 320 (flexes), SIDE 300–720 (start 380), TIMELINE 180–640 (start 300).
  - A popped window starts at 480×560, and each later one is offset 40px.
- [ ] Docked panes sit in resizable splits: the row is sources | preview | side, with the timeline below. Dividers are focusable separators; arrow keys resize, Shift takes big steps, and Home/End go to the limits (`SplitDivider.tsx`). Below the `lg` breakpoint the panes stack.
- [ ] PaneFrame has a title bar with pop-out and close. PaneWindow is draggable and resizable with **Dock back**. When every pane is hidden, an empty state offers Restore.
- [ ] LayoutMenu:
  - Show or hide each pane.
  - **Save layout** (enabled when there are unsaved changes; the label shows "unsaved").
  - **Restore view**.
  - Saved per person (`myReelStudioLayout`, `saveReelStudioLayout(panes)`, `resetReelStudioLayout`). Nothing is saved until the person presses Save.

### Screens: preview
- [ ] A Remotion player of `MarketingVideoComposition` with controls and loop, sized to the aspect frame (`PreviewPane.tsx`).
- [ ] An empty preview shows different copy with and without footage.
- [ ] A safe-zones toggle overlays the top 15% and bottom 20% bands (`SafeZones.tsx`, `composition/aspect.ts` `SAFE_ZONE`).

### Screens: sources (left pane, `sources/SourcesPanel.tsx`)
- [ ] The asset list (`AssetList.tsx`):
  - Thumbnail, name, and meta (kind, length, source, licence, attribution).
  - Remove: confirms when the asset is used by the edit (scenes, overlays, music, voiceover or watermark).
  - An empty state.
- [ ] Tabs (URL param `sources`): drive, library, stock (Pexels), pixabay, music (Jamendo), upload and voice.
- [ ] **Drive** (`DriveTab.tsx`, `DriveBrowser.tsx`, `DriveEntryRow.tsx`, `useDriveFolder.ts`):
  - Status from `reelDriveStatus` `{configured, service_account_email, source OAUTH|SERVICE, account_email}`.
  - Notices: not configured, or no folder (with an "Add folder" link that opens the details).
  - A "reads as" or "share with <email>" line.
  - A breadcrumb browser that never climbs above the root, with folders stepped into, refresh, and a truncated notice.
  - File meta: length, W×H and size.
  - Add (`addReelDriveAssets(file_ids)`), or a tick when the file is already held.
- [ ] **Library** (`LibraryTab.tsx`, `LibraryFiles.tsx`):
  - Media Library folders and files, 50 per page, with search, newest first.
  - A Drive-backed library folder opens the DriveBrowser.
  - Add uses `addReelUploadAssets({url,name,width,height,size_bytes})`.
- [ ] **Stock** (`StockTab.tsx`, `StockCard.tsx`, `useStockSearch.ts`, `ShelfParts.tsx`):
  - A query and a kind toggle (Videos/Photos).
  - It searches in the reel's orientation (`reelMediaSearch(query, kind, orientation, page, provider)`). A change of aspect resets the results.
  - Paged "More" appends to the grid.
  - Each card shows the licence and credit line, and the provider is named.
  - The held id is `provider_id` for Pexels and `<provider>:<id>` otherwise.
  - Add uses `addReelStockAssets(items)`.
- [ ] **Music** (`MusicTab.tsx`, `MusicTrackRow.tsx`): a Jamendo search; each row shows cover, artist, length, licence and an audio preview with `preload=none`; add.
- [ ] **Upload** (`UploadTab.tsx`, `useReelUploads.ts`, `measureFile.ts`):
  - Multiple images and videos. Each is checked against the upload caps (max image and video MB shown) and measured (W×H).
  - Uploaded with real progress to `/marketing/reels/uploads`, then added.
  - A row per file, phase queued → uploading% → adding → done or failed (with the reason).
  - "Clear finished".
- [ ] **Voice** (`VoiceTab.tsx`): the voiceover form (group 15) and the list of GENERATED sounds, each with an audio player.

### Server behaviour
- [ ] **Asset entity** (an embedded array): kind VIDEO/IMAGE/AUDIO; source DRIVE/UPLOAD/STOCK/GENERATED; name, mime_type, drive_file_id, url, thumbnail_url, duration_ms, width, height, size_bytes, licence, attribution and provider_id.
  - Drive assets are pointers streamed through signed links.
  - Pexels assets are CDN pointers.
  - Pixabay and Jamendo picks are imported into the media store, because hotlinking is not allowed and CORS is needed for the export (`reel.library.ts`, `reel.picks.ts`).
- [ ] **Drive** (`reel.drive.ts`, `reel.media.ts`, `reel.router.ts`):
  - It reads as the default connected Google account, else the service account. Read-only.
  - `GET /reels/media/<token>` streams with Range passed through. `GET /reels/thumbnail/<token>`.
  - Signed links last hours and are stable within a window, so the player does not re-download.
- [ ] **Stock** (`reel.stock.ts`, `reel.pixabay.ts`, `reel.jamendo.ts`):
  - Pixabay: cached a day, the 100/min rate window respected.
  - Jamendo: only CC licences that allow commercial use and derivatives; the licence is re-checked per track; the download is re-read by id, never trusted from the browser.
  - Keys live in Tech settings.
- [ ] **Layout** per person (`reel.layout.ts`): the server refuses impossible shapes, and the portal owns defaults and limits.
- [ ] **Remove asset:** it is removed from the project (and from the spec through sanitizing).

### MCP
- [ ] **Duncit:**
  - Drive and stock: `marketing_reel_drive_status`, `marketing_reel_drive_folder`, `marketing_reel_media_search`.
  - Adding and removing assets: `marketing_add_reel_drive_assets`, `marketing_add_reel_stock_assets`, `marketing_add_reel_upload_assets`, `marketing_remove_reel_asset`.
  - Layout: `marketing_my_reel_studio_layout`, `marketing_save_reel_studio_layout`, `marketing_reset_reel_studio_layout`.
- [ ] **dashapp must expose:**
  - Browsing: `marketing_reel_drive_status`, `marketing_reel_drive_folder`, `marketing_reel_stock_search`.
  - Adding assets: `marketing_reel_add_drive_files`, `marketing_reel_add_stock`, `marketing_reel_add_uploads`.
  - Removing assets: `marketing_reel_remove_asset`.
  - Layout tools are optional (per-person UI state). The read and write pair should still exist for parity.

### dashapp today
- **Paths:** `D:portals/marketing/portal.json` `media` (kind logo/background/photo/sticker/document; there is no video or audio, and `D:engine/src/files.rs` accepts only images, PDF, office, CSV and text up to 25 MB), and `D:portals/marketing/web/src/Banners.tsx`.
- **Status:** missing.
- **Gaps:**
  - No video or audio storage or Range streaming.
  - No Google Drive client, Pexels, Pixabay or Jamendo search and import, or licence tracking.
  - No dockable/pop-out pane layout or per-user layout storage.
  - No video player or preview.
  - No sub-route for `/studio/reels/:id`.

---

## 13. reels-timeline: timeline editor and spec edits

**Duncit routes:** `/studio/reels/:projectId` (TIMELINE pane).

**Sources:**
- `M:pages/reels/studio/timeline/` (8 files): `TimelinePanel.tsx`, `TimelineToolbar.tsx`, `TimeRuler.tsx`, `SceneTrack.tsx`, `ItemTrack.tsx`, `AddMenu.tsx`, `geometry.ts`, `useTimelineActions.ts`.
- `M:pages/reels/editor/` (6 files): `useSpecEditor.ts`, `specEdits.ts`, `layout.ts`, `limits.ts`, `labels.ts`, `usePlayerFrame.ts`.

**Size:** 14.

### Screens
- [ ] Tracks drawn to scale, with zoom 30–240 px/s (default 80, step 10) and a sticky track label column 96px. The tracks are Ruler, Scenes, Text (info tone), Overlays (secondary tone) and Music (warning tone) (`TimelinePanel.tsx`, `geometry.ts`).
- [ ] TimeRuler:
  - Tick spacing is chosen so labels are at least 64px apart (1, 2, 5, 10, 15, 30 or 60 s).
  - Click or drag seeks the player.
  - It is a slider for assistive technology: arrows move 100ms, Shift moves 1s, and Home/End go to the ends.
- [ ] SceneTrack: blocks with a thumbnail, "N. name" and length, selected by click.
  - A right-edge resize handle (a slider): the drag is previewed and lands as **one** undoable edit, and arrows step 100ms.
  - Length is clamped between `minSceneMs` 500 and `maxSceneMs`. The maximum is how long the clip can still run from its trim at its speed.
- [ ] ItemTrack: text and overlay blocks laid out in lanes so overlaps never hide, music as one block, and an empty-track caption.
- [ ] Toolbar (`TimelineToolbar.tsx`):
  - **Add scene**: a colour card or any non-audio asset; inserted after the selected scene.
  - **Add text**: to the selected scene, or the scene under the playhead.
  - **Add overlay**: picture assets.
  - **Music**: a song, or "remove music".
  - **Split** at the playhead, **Duplicate**, **Move earlier** and **Move later**, **Remove**.
  - **Undo** and **Redo**.
  - A save-state label: saved, pending, saving or failed.
  - A zoom slider.
- [ ] Keyboard, not while typing in a field: Ctrl/Cmd+Z undoes, Ctrl/Cmd+Y or Shift+Ctrl/Cmd+Z redoes, and Delete/Backspace removes the selection.
- [ ] Limits (`editor/limits.ts`, the same as the server's `reel.edit.ts` sanitizeSpec):

  | Limit | Value |
  |---|---|
  | Scenes | 40 max |
  | Scene length | 500–60000 ms |
  | Total length | 180000 ms max |
  | Texts per scene | 6 max |
  | Text length | 220 characters max |
  | Overlays per scene | 4 max |
  | Item length | 200 ms min |
  | Playback rate | 0.25–4 |
  | Overlay width | 5–100% |
  | Overlay opacity | 0.1 min |
  | Lower thirds | 6 max |
  | Lower third length | 1000 ms min |
  | End card length | 1500–8000 ms |
  | Default scene | 3000 ms |

### Behaviour (client editor, `useSpecEditor.ts`, `specEdits.ts`)
- [ ] Every hand edit is a pure function on the spec: insert, update, remove, move, duplicate (fresh ids all the way down) and split.
  - Split keeps items before the cut. The second half continues the trim at `cut × rate`, with no transition.
  - Add text defaults: BOTTOM, CAPTION, FADE, white, to the scene end.
  - Add overlay defaults: TOP_RIGHT, 22% width, opacity 1.
  - Set music defaults: volume 0.6, trim 0.
  - Strips (lower thirds) and the end card are covered in group 14.
- [ ] Edits draw at once and save debounced by 700ms through `saveReelSpec(project_id, spec_json)`. The server returns the sanitized spec, which replaces the draft when nothing is queued.
- [ ] History is limited to 50 steps.
- [ ] A server-side spec change (a chat reply, a restore) replaces the draft only when no hand edit is pending.
- [ ] A pending save is flushed on unmount.
- [ ] Span math comes from `composition/timing.ts` `sceneTimings`: transitions overlap, and items get lanes (`editor/layout.ts`).

### Server behaviour
- [ ] `sanitizeSpec` (`S:modules/ai/reel/reel.edit.ts`) is the only way a spec is written or read. It clamps every field to the limits above, drops unknown asset ids, fixes types, and caps a transition at half of the shorter neighbour.
- [ ] `saveReelSpec` stores the sanitized spec and returns it.

### MCP
- [ ] **Duncit:** `marketing_save_reel_spec` (`spec_json`).
- [ ] **dashapp must expose:** `marketing_reel_save_spec` (whole spec JSON, sanitized on the server), plus read through `marketing_reel_get`.

### dashapp today
- **Status:** missing.
- **Gaps:**
  - No spec model, sanitizer or timeline UI.
  - No undo/redo editor hook or debounced autosave pattern in `D:ui`.

---

## 14. reels-inspector: Edit tab (selected item or reel settings)

**Duncit routes:** `/studio/reels/:projectId` (SIDE › Edit).

**Sources:**
- `M:pages/reels/studio/inspector/` (`InspectorPanel.tsx`, `ReelSettingsSection.tsx`, `EndingSection.tsx`).
- Forms:
  - Scene, text and overlay: `M:forms/reel-scene/`, `reel-text/`, `reel-overlay/`.
  - Music and reel settings: `reel-music/`, `reel-settings/`.
  - Lower thirds and end card: `reel-strip/`, `reel-ending/`.
  - Shared live-edit helpers: `reel-live/` (`useLiveForm.ts`, `rules.ts`, `RhfSelectField.tsx`).
- `M:pages/reels/editor/labels.ts`.

**Size:** 28.

### Behaviour
- [ ] Live forms with no Save button. Every valid change is applied through the same `apply` as the timeline, so it is undoable and autosaved.
  - The form resets when the item changes from elsewhere (drag, undo, chat) but ignores its own echo (`reel-live/useLiveForm.ts`).
  - Units are shown as a person thinks of them: seconds to 0.1, and percent (`rules.ts` `toSeconds`, `toMs`, `toPercent`, `toShare`).
  - `numberIn` coerces and names the allowed range. `hexColor` is `#RRGGBB`. `optionalHexColor` allows empty.
- [ ] With no selection, the panel shows the reel settings and the ending (below). A "Reel settings" button deselects.

### Forms
- [ ] **Scene** (`reel-scene.types.tsx`):
  - `asset_id` (footage select, plus "Colour card" as empty).
  - `duration_s` (0.5 up to the maximum for the clip).
  - Only for a video: `trim_s` (0–3600), `speed` (0.25–4) and `volume_pct` (0–100).
  - `fit` COVER/CONTAIN.
  - `motion` NONE/ZOOM_IN/ZOOM_OUT/PAN_LEFT/PAN_RIGHT.
  - `transition` NONE/FADE/SLIDE/WIPE.
  - `background` hex.
  - New scene defaults: a video gets volume 1 and motion NONE; a picture gets volume 0 and ZOOM_IN.
- [ ] **Text** (`reel-text.types.tsx`):
  - `text` 1–220 characters.
  - `position` TOP/CENTER/BOTTOM.
  - `style` TITLE/SUBTITLE/CAPTION.
  - `animation` NONE/FADE/POP/SLIDE_UP/TYPEWRITER.
  - `start_s` and `duration_s`, each 0 to the scene length (a duration of 0 lasts to the scene end).
  - `color` hex.
  - `background` optional hex.
- [ ] **Overlay** (`reel-overlay.types.tsx`):
  - `corner` TOP_LEFT/TOP_RIGHT/BOTTOM_LEFT/BOTTOM_RIGHT/CENTER.
  - `width_pct` 5–100.
  - `opacity_pct` 10–100.
  - `start_s` and `duration_s` within the scene.
- [ ] **Music** (`reel-music.types.tsx`): `volume_pct` 0–100 and `trim_s` 0–3600.
- [ ] **Reel settings** (`reel-settings.types.tsx`):
  - `aspect` PORTRAIT 1080×1920, SQUARE 1080×1080 or LANDSCAPE 1920×1080. Changing it also sets width and height.
  - `caption_style` PLAIN/BOX/HIGHLIGHT.
  - `watermark_asset_id` (a picture, or none).
  - `watermark_corner`.
  - `watermark_width_pct` 5–50.
  - `primary_color` optional hex.
  - `watermark_animation` NONE/FADE/POP/SLIDE.
  - `voiceover_volume_pct` 0–100, applied only when the reel has a voiceover.
- [ ] **Lower thirds** (`EndingSection.tsx`, `reel-strip.types.tsx`):
  - A list with add (disabled at 6) and remove per strip.
  - `title` 1–60 characters, `subtitle` up to 80.
  - `side` LEFT/RIGHT.
  - `start` from 0 up to 180 s.
  - `seconds` from 1 up to 180.
  - New strip defaults: LEFT, start 0, 3 s.
- [ ] **End card** (`reel-ending.types.tsx`):
  - An on/off switch.
  - `headline` up to 80, `button_label` up to 40, `link_text` up to 80.
  - `seconds` 1.5–8.
  - `background` and `color` hex.
  - `logo_asset_id`.
  - `logo_animation`.
  - At least one of headline, button or logo is required.
  - Defaults: 3 s, black and white, POP.

### MCP
- [ ] Same as group 13: edits go through `saveReelSpec`. Duncit has no per-field tools.
- [ ] dashapp: `marketing_reel_save_spec`. Optional helpers: `marketing_reel_update_settings` (aspect, captions, brand) and `marketing_reel_set_end_card`, to save agents from writing a whole spec.

### dashapp today
- **Status:** missing.
- **Gaps:**
  - No live-apply form pattern (FieldInput and FormDialog are save-on-submit).
  - No colour field with hex validation.
  - No range number fields that show their range.
  - No brand watermark, lower thirds or end card model.

---

## 15. reels-ai-create: Chat editor, Create flow, voice and subtitles

**Duncit routes:** `/studio/reels/:projectId` (SIDE › Chat, Create; SOURCES › Voice).

**Sources:**
- `M:pages/reels/studio/chat/` (6 files): `ChatPanel.tsx`, `ChatTranscript.tsx`, `ChatBubble.tsx`, `SavedPromptsMenu.tsx`, `useReelChat.ts`, `useSavedPrompts.ts`.
- `M:pages/reels/studio/create/` (10 files): `CreatePanel.tsx`, `ConceptsStep.tsx`, `ApplyStep.tsx`, `AfterApply.tsx`, `RunProgress.tsx`, `useCreateFlow.ts`, `useRunWatch.ts`, `useVoiceTools.ts`, `voices.ts`, `briefText.ts`.
- Forms: `M:forms/reel-chat/` (4, including `ReelChatAttachments.tsx`), `reel-prompt/` (3), `reel-brief/` (3), `reel-script/` (4, including `ScriptSceneFields.tsx`), `reel-voiceover/` (3), `reel-subtitles/` (3).

**Size:** 36.

### Screens: chat editor
- [ ] Transcript:
  - The operator on the right, the editor on the left; a failed reply is tinted as an error and says so in words.
  - Attached image thumbnails.
  - Time.
  - **Restore this version** on restorable replies.
  - **Add key** (`fix_url`) when a provider key is missing.
  - An intro with an example when empty.
  - A pending bubble with "working…".
  - Auto-scrolls to the end.
- [ ] A model picker above the composer: provider, then a live model, then effort. It is remembered in the browser (`REEL_CHAT_MODEL_KEY`).
- [ ] Composer (`forms/reel-chat`):
  - `text` 1–2000 characters (`MAX_REQUEST_LENGTH`).
  - Up to 6 images (`MAX_ATTACHMENTS`), uploaded when picked to `/ai/reels`, each removable.
  - Voice dictation (spoken words wait in the box while the editor is busy).
  - A saved-prompts popover: use (fills the box) or delete with a confirm.
  - **Save current as prompt** (`forms/reel-prompt`: `name` 1–80, `content` 1–2000, filed under the category "Reel Studio").
- [ ] A turn calls `sendReelMessage({project_id, text, uploads[{url,name}], model?, effort?})` and returns the **whole project**. The transcript and the player update without a second read.

### Screens: Create flow (vertical stepper, steps reachable once their input exists)
- [ ] **Brief** (`forms/reel-brief`):
  - `topic` 1–300 characters, `audience` up to 200.
  - `tone` ENERGETIC/CALM/PLAYFUL/INSPIRING/INFORMATIVE (default ENERGETIC).
  - `length_s` 15/30/45/60 (default 30).
  - It is turned into labelled lines (`briefText.ts`), then `generateReelIdeas(project_id, brief, count 4)`.
- [ ] **Concepts:**
  - Radio cards showing title, hook, angle and why.
  - **More ideas** merges new concepts without duplicates.
  - **Write script** calls `generateReelScript(project_id, concept{title,hook,angle}, length_s, tone)`.
- [ ] **Script** (`forms/reel-script`):
  - Pick one hook from those offered, or type one (1–220 characters).
  - Scenes 1–40, each with `text` (1–220), `shot` (up to 200), `duration_s` (0.5–60) and `asset_query` (up to 120). Add and remove scenes; a new blank scene is 3 s.
  - `cta` up to 220.
  - **Use script**.
- [ ] **Apply:**
  - An `auto_media` switch (default on; with a help tip).
  - **Apply** / **Apply again** calls `applyReelStoryboard(project_id, script, auto_media)`.
  - Afterwards it offers a voiceover (prefilled from the script lines) and subtitles.
- [ ] RunProgress:
  - "Working" with **Cancel** (abandons the request) until the run id is known.
  - Then the run status chip, name, steps and failure reason, with **Cancel run** while it is active (`cancelMarketingRun`). It polls every 2s while PENDING, RUNNING or AWAITING_APPROVAL.
  - A late answer from an abandoned step is dropped by a generation counter.
- [ ] **Voiceover form** (`forms/reel-voiceover`):
  - `text` 1–2000.
  - `voice` alloy/echo/fable/onyx/nova/shimmer (default alloy).
  - `language`: the workspace locales, else all locales.
  - It calls `generateReelVoiceover(project_id, text, voice, language)`.
- [ ] **Subtitles form** (`forms/reel-subtitles`):
  - `asset_id`: GENERATED sounds or videos with sound. Required.
  - `language`: at least 2 characters.
  - It calls `generateReelSubtitles(project_id, asset_id, language)`.

### Server behaviour
- [ ] **Director** (`S:modules/ai/reel/reel.director.ts`, prompts `S:modules/ai/prompt/catalog/reels.prompts.ts`):
  - The model returns the **whole spec** each turn, never a patch, which is then sanitized.
  - The request includes each asset's preview frame (vision), labelled with its id.
  - The transcript is capped (`reel.service.ts`). Messages that changed the spec are `restorable`.
  - `restoreReelVersion` puts that spec back.
  - A missing provider key fails the turn with a `fix_url`.
- [ ] **AI production line** (`reel.ai.ts`): ideas, then script, then variants, then the next-reel recommendation.
  - Every call is one step of a REEL MarketingRun (prompt, answer and cost visible in Activity).
  - Answers are strict JSON, sanitized.
- [ ] **Storyboard** (`reel.storyboard.ts`): one scene per script line.
  - Footage: the project asset whose name matches the query words; else (when `auto_media` is on) the first portrait stock result, added as a STOCK asset; else a colour card carrying the line as a title.
  - Saved with a message, so it can be restored.
- [ ] **Voice** (`reel.voice.ts`):
  - A TTS provider (Sarvam in Duncit) speaks the text and the result is stored as a GENERATED asset and set as `spec.voiceover`.
  - Subtitles are cut from a transcript with timing onto the scenes that play the sound.
  - Both are REEL runs.
- [ ] Saved prompts are AI Library prompts with `kind AI` and category "Reel Studio" (`AI_PROMPTS`, `CREATE_AI_PROMPT`, `DELETE_AI_PROMPT`).

### MCP
- [ ] **Duncit:** `marketing_send_reel_message`, `marketing_restore_reel_version`, `marketing_generate_reel_ideas`, `marketing_generate_reel_script`, `marketing_apply_reel_storyboard`, `marketing_generate_reel_voiceover`, `marketing_generate_reel_subtitles`. AI prompt tools live in the AI console.
- [ ] **dashapp must expose:**
  - Chat editor: `marketing_reel_chat` (send a turn), `marketing_reel_restore_version`.
  - Create flow: `marketing_reel_ideas`, `marketing_reel_script`, `marketing_reel_apply_storyboard`.
  - Voice: `marketing_reel_voiceover`, `marketing_reel_subtitles`.
  - Saved prompts: `marketing_reel_prompts_list`/`_create`/`_delete` (stored locally in marketing, or mirrored from `ai.prompts` by event; no direct call into the `ai` portal).

### dashapp today
- **Paths:** `D:portals/ai/portal.json` (prompts, usage, flows modules; no completion endpoint another portal can call).
- **Status:** missing.
- **Gaps:**
  - No LLM or vision client, run tracking with steps, cost or cancel, TTS or transcription.
  - No stepper with async run progress.
  - No chat transcript UI or saved prompts in marketing.

---

## 16. reels-render-export: composition and rendering

**Duncit routes:** `/studio/reels/:projectId` (Export button, Export dialog).

**Sources:**
- `M:pages/reels/composition/` (17 files): `ReelComposition.tsx`, `MarketingVideoComposition.tsx`, `SceneLayer.tsx`, `TextLayer.tsx`, `LowerThirdLayer.tsx`, `EndCardLayer.tsx`, `WatermarkLayer.tsx`, `VoiceoverTrack.tsx`, `aspect.ts`, `captions.ts`, `corners.ts`, `fonts.ts`, `motion.ts`, `timing.ts`, `remotion/{RemotionRoot.tsx, cloudRender.ts, index.ts}`.
- `M:pages/reels/studio/export/` (11 files): `ExportDialog.tsx`, `ExportActions.tsx`, `ExportStoredLink.tsx`, `ReelComposer.tsx`, `exportView.ts`, `localAssets.ts`, `useCopyLink.ts`, `useExportOptions.ts`, `useExportRecord.ts`, `useReelExport.ts`, `useReelPost.ts`.
- `M:pages/reels/license.ts`, `M:pages/reels/export.queries.ts`.

**Size:** 28.

### Composition (what is drawn; one component for the player, the browser export and the cloud render)
- [ ] Scenes in sequence with transitions: FADE, SLIDE and WIPE overlap, NONE is a cut. Transitions are floored and capped at half of the shorter scene (`timing.ts`).
- [ ] Each scene draws its background colour, the footage (fit COVER/CONTAIN), drift motion (zoom or pan; a pan is drawn zoomed in), the video's trim, rate and volume, then overlays at corners (insets clear of the safe zones), then texts.
- [ ] Text: sized in composition pixels, kept outside the safe-zone bands.
  - Caption styles: PLAIN with an outline, BOX as a pill (brand colour, else the text background, else the ink, with a contrasting ink computed by `contrastOn`), and HIGHLIGHT, which emphasises words in turn across the duration.
  - Entrances: FADE, POP, SLIDE_UP and TYPEWRITER (counted in code points, so emoji are safe).
- [ ] Global layers:
  - A brand watermark on every frame, with corner, width and entrance animation.
  - The voiceover track (not looped) and the music track (looped, with trim and volume).
  - Lower thirds that slide in from their side, in the brand colour or dark.
  - An end card after the reel: the logo entrance, headline, a picture of a button, and the link text.
- [ ] A system font stack (no web-font load). Only opacity and transform are animated.
- [ ] Remotion licence key from public config (optional): `acknowledgeRemotionLicense` (`license.ts`).

### Export (browser)
- [ ] **Options form** (`forms/reel-export/reel-export.types.tsx`, `reel-export.options.ts`):
  - `container`: mp4, webm, mkv, mov, mp3 or wav.
  - `video_codec`: h264, h265, vp9, vp8 or av1, limited by the container (mp4: h264, h265, av1; webm: vp9, vp8, av1; mkv: all; mov: h264, h265; audio-only: none).
  - `video_quality` and `audio_quality`: very-low through very-high.
  - `scale`: 0.5, 1, 1.5 or 2.
  - `hardware`: no-preference, prefer-hardware or prefer-software.
  - `keyframe_s`: 1–10.
  - `muted`: not allowed with an audio-only container.
  - `from_s` and `to_s` within the duration, with `to` greater than `from`.
  - Defaults: mp4, h264, high, ×1, keyframe 5 s, the whole reel.
  - The audio codec follows the container (aac, opus, mp3 or pcm-s16). The last options are remembered for the session.
- [ ] **Render flow** (`useReelExport.ts`):
  - Check `canRenderMediaOnWeb` and show the reason when the browser cannot render.
  - Start the export record (`startReelExport`).
  - Download every used asset into the tab, one by one with progress (`localAssets.ts`). A failure names the file.
  - `renderMediaOnWeb` with progress and cancel.
  - Store the file on the server: `prepareReelExportUpload(id, size)` gives a ticket, the file is uploaded, then `completeReelExport`. Failures go to `failReelExport`, and a cancel to `cancelReelExport`.
  - The file name is the slugified reel name plus the container extension.
- [ ] **Dialog** (`ExportDialog.tsx`, `exportView.ts`):
  - Modal and not dismissable while busy.
  - Phases: downloading, rendering, storing and uploading, each with a percentage. Only the first two can be cancelled.
  - Ready: the stored download link with **Copy link**, or why it was not stored.
  - Actions: **Save** (downloads the file), **Post to social**, and **Retry** after a failure (same options).
- [ ] **Post to social** (`useReelPost.ts`, `ReelComposer.tsx`):
  - The file is checked against the video upload cap (it says "too large: X MB of Y").
  - Uploaded with progress to `/marketing/reels`.
  - Then the Social Calendar composer opens with `{text: caption (from the chosen variant or the reel name), media_url, reel_project_id}`.

### Server behaviour
- [ ] **Export record** (`S:modules/ai/reel/reel.export.model.ts`, `reel.export.service.ts`):
  - Fields: engine BROWSER/CLOUD; status QUEUED/RENDERING/UPLOADING/READY/FAILED/CANCELLED; file_name, container, width, height, duration_ms, size_bytes, progress, error, requested_by, run_url and download_url.
  - The server measures the file on disk before READY.
  - Stale records are closed: browser after 3 hours, cloud after 1 hour.
  - The maximum duration is 10 minutes.
- [ ] **Storage** (`reel.export.store.ts`):
  - Kept on the server's disk under a public path with an unguessable UUID name, downloadable without a session.
  - An upload is refused when the disk would run short.
  - Deleting the record deletes the file.
- [ ] **Cloud render** (`reel.export.cloud.ts`, `reel.export.router.ts`):
  - `requestReelExport` dispatches a CI runner (GitHub Actions `reel-render.yml`) that renders the same composition.
  - The runner gets a one-time token, stored as sha256, valid for 3 hours, covering only this export.
  - Endpoints under `/reels/render/<id>/`: `job`, `progress`, `upload`, `complete` and `fail`. Any bad token answers 404.
- [ ] The post stamps `reel_project_id` on the social post. Analytics joins on it (group 17).

### MCP
- [ ] **Duncit:** `marketing_request_reel_export` (cloud render; how an AI client exports), `marketing_reel_export`, `marketing_reel_exports`, `marketing_cancel_reel_export`, `marketing_delete_reel_export`. The denylist keeps `start/prepare/complete/failReelExport` browser-only (`S:microservices/mcp/catalog/denylist.ts`).
- [ ] **dashapp must expose:** `marketing_reel_export_request` (server or CI render), `marketing_reel_export_get`, `marketing_reel_exports_list`, `marketing_reel_export_cancel`, `marketing_reel_export_delete` (`mcp_confirm`). The browser bookkeeping stays HTTP-only.

### dashapp today
- **Status:** missing.
- **Gaps:**
  - No video composition or renderer (browser WebCodecs or a server or CI worker).
  - No large-file store with public download links (GridFS is capped at 25 MB).
  - No one-time upload tickets or worker tokens.
  - The social composer handoff from another screen with a prefilled media URL is not wired: the `posts` module has `mediaUrl`, but there is no reel link field.

---

## 17. reels-tools: Validate, Variants, History, Analytics, Exports list, Cover

**Duncit routes:** `/studio/reels/:projectId` (toolbar dialogs and drawers).

**Sources:**
- `M:pages/reels/studio/tools/` (10 files): `StudioDialogs.tsx`, `ValidateDialog.tsx`, `VariantsDialog.tsx`, `HistoryDrawer.tsx`, `AnalyticsDrawer.tsx`, `PlatformPicker.tsx`, `useStudioTools.ts`, `useValidation.ts`, `useVariants.ts`, `useReelAnalytics.ts`.
- `M:pages/reels/studio/exports/` (4 files): `ExportsDialog.tsx`, `ExportRow.tsx`, `useReelExports.ts`, `copy.ts`.
- `M:forms/reel-variants/` (3 files).

**Size:** 21.

### Screens
- [ ] **Validate:**
  - Pick networks with PlatformPicker (checkboxes for every network), then **Run checks**, which calls `validateReel(project_id, platforms)` and always asks the server again.
  - The list shows pass or fail icons with the name and detail, and a summary "passed/total".
  - The last result stays on the reel and feeds the toolbar chip.
- [ ] **Variants:**
  - Pick networks, then **Generate** / **Generate again** (`generateReelVariants`).
  - The form edits each network's `title` (up to 100), `caption` (up to 2200) and `hashtags` (up to 500, typed with spaces or commas, `#` optional, de-duplicated).
  - **Use for post** sets the caption for the composer: the caption, a blank line, then `#tags`.
- [ ] **History drawer:** the restorable chat replies, newest first; "Latest · when" first; text clamped to 3 lines; **Restore**.
- [ ] **Analytics drawer** (`reelAnalytics`):
  - Totals for views, likes, comments, shares and engagement.
  - Each post with network, published time, numbers and **Open post**.
  - An empty state.
  - **Recommend next reel** (`recommendNextReel`), which returns title, why and evidence on demand.
- [ ] **Exports dialog** (`reelExports`):
  - **Render in the cloud** (needs scenes).
  - Rows show:
    - the file name and the status and engine chips;
    - the facts: when, who, length, W×H, and the size when READY;
    - progress, determinate for cloud;
    - the error.
  - Row actions: **Download**, **Copy link**, **Open run** (`run_url`), **Cancel** while active, and **Delete** (confirm) otherwise.
  - Polls every 5s while any export is active.
- [ ] **Cover:** `setReelCover(project_id, at_ms = playhead)`; the toolbar chip shows the time.

### Server behaviour
- [ ] **Checks** (`S:modules/ai/reel/reel.checks.ts`):
  - `duration:<network>`, against the maximum per network: Instagram, Facebook and Threads 90 s, YouTube 60 s, LinkedIn 600 s, X 140 s.
  - `aspect:<network>`: Instagram, YouTube and Threads accept portrait only.
  - `sound`: a voiceover, music or a clip with volume.
  - `text`: per-scene count and length limits.
  - `hook`: the first scene has text starting within 500 ms and lasts at least 1500 ms.
  - `watermark`: a brand watermark is set.
  - The result is stored on the project (`checks`, `last_check_pass`).
- [ ] **Variants:** AI per network, stored on the project (`reel.ai.ts`).
- [ ] **Analytics** (`reel.analytics.ts`): a join from posts with `reel_project_id` to published targets to the synced social post metrics. There is no second copy of the numbers.
- [ ] **Recommend:** AI over the reel's results, as a MarketingRun.
- [ ] **Cover:** stores `cover_at_ms`, and the server derives `cover_url` (the frame thumbnail).

### MCP
- [ ] **Duncit:** `marketing_validate_reel`, `marketing_generate_reel_variants`, `marketing_reel_analytics`, `marketing_recommend_next_reel`, `marketing_set_reel_cover`, `marketing_reel_exports`.
- [ ] **dashapp must expose:** `marketing_reel_validate`, `marketing_reel_variants_generate`, `marketing_reel_variants_update`, `marketing_reel_analytics`, `marketing_reel_recommend_next`, `marketing_reel_set_cover`.

### dashapp today
- **Paths:**
  - `D:portals/marketing/portal.json` `posts` (likes, comments, shares, views per post; no `reel` reference).
  - `D:portals/marketing/server/src/analytics.rs`.
- **Status:** missing.
- **Gaps:**
  - No checks engine, network limits table or variants.
  - No history drawer, since there are no versions.
  - No per-reel analytics join (needs a `reel` ref on `posts`).
  - No recommend call.
  - No exports list with polling or cover frame.

---

## Excluded (Duncit-only or covered by another part)

| Route / feature | Reason |
|---|---|
| `/dms` details › "Promote to VENUE / HOST / ECOMM lead" (`PromoteMarketingLead(id, kind)`, `M:pages/direct-messages/queries.ts`) | Duncit-only lead kinds (venues, hosts, ecomm). The generic "create a contact or lead from a chat" is kept in group 8. |
| Lead types VENUE_LEAD, HOST_LEAD, ECOMM_LEAD, CREATOR_LEAD, COMMUNITY_LEAD, WA_LEAD in the lead-map form (`M:pages/direct-messages/copy.ts` `LEAD_TYPES`) | Duncit CRM lead taxonomy, and OpenWA (WA_LEAD). dashapp maps to marketing `contacts` and CRM `leads` instead. |
| DM automation facts "upcoming pods" (`S:…/social.aiReply.facts.ts`) | Pods are Duncit-only. The facts source becomes the organization's public KB and FAQ and the team notes (`ai_reply_knowledge`). |
| Chats tabs on CRM lead, WhatsApp lead and user pages (`socialChatHistory`, `socialChatHistoryThread`, `S:…/social.chat.match.ts`) | Shown on CRM and user screens, not in these pages; WhatsApp leads are OpenWA. The CRM part should consume `marketing.conversations.*` events. |
| `CITY_ADMIN` / `ZONAL_ADMIN` access to inbox and chats (`S:…/social.inbox.resolver.ts`, `social.chat.resolver.ts`) | Duncit city and zone geography. dashapp uses org membership plus manager/member. |
| `/settings/social-accounts` (Connect, Webhooks setup and deliveries, `socialWebhookSetup`, `registerSocialWebhook`, `socialWebhookDeliveries`) | social-accounts-page part (out of this scope); the inbound pipeline itself is group 3. |
| Social Settings (`socialSettings` / `updateSocialSettings`: opt-out keywords, `human_agent_replies`, `backfill_days`, `default_assignee`, `ai_reply_guidelines`, `x_direct_messages`) | settings-page part; this part depends on its values. |
| Auto-reply rules (`socialAutoReplyRulesTable`, create/update/delete rule; KEYWORD/FAQ/WELCOME/COMMENT_TO_DM; `S:…/social.autoReply*.ts`) | settings-page part; their sends use the DM and private-reply paths defined here. |
| Manual tasks (`socialManualTasksTable`, create/set status/delete) and Mentions and hashtags (`socialMentions`, `socialHashtagSearch`) | Exposed by the same schema, but their screens are in other folders (social-accounts, competitors, outreach). |
| `/approvals` (comment automation and AI reply approvals land there) | approvals-page part; this part only creates the approval item and reacts to the decision. |
| `/studio/video` Video Generation and `S:modules/ai/videoGen/toReel.ts` (clips rendered on the person's GPU, then opened in Reel Studio) | video-generation part; also `forms/video-brief`, `video-scenes`, `video-share`. |
| Media Library and Google Drive manager pages (`MEDIA_ASSETS_TABLE`, library folders, `googleDriveTypeDefs`) | media-library-page and google-drive-page parts; Reel Studio only reads them (group 12). |
| Social Calendar composer (`ComposerDialog`, `useSocialSetup`) | social-calendar-page part; Reel Studio only opens it with a prefilled media URL and reel id. |
| Duncit-specific copy in `ai_reply_disclosure` ("Duncit's AI assistant") and the director prompts that name Duncit | Brand text; dashapp uses the organization's name. |
| Duncit ops: ImageKit upload folders, VPS `/app-builds/reel-exports`, GitHub Actions `reel-render.yml`, Sarvam TTS, Pexels, Pixabay and Jamendo keys in the Tech portal | Infrastructure choices; dashapp needs equivalents (see shared needs), not the same vendors. |

---

## Shared building blocks missing in dashapp

Only what `D:engine/src` and `D:ui/src` do not already offer. The following already exist and are not repeated: `uploadFile` with progress, `FormDialog`, `Wizard`, `LogView` (which has a right drawer), `MonthCalendar`, `RecordTable`/`ModuleToolbar`, `SpecChart`, `TrendChart` and the zod helpers.

### engine
- **Extension MCP tools.** A hook on the `Extension` trait (`D:engine/src/extension.rs`) to register portal-specific MCP tools. Each tool declares read or write, its schema, `mcp_reason` and `mcp_confirm` requirements, a manager-only flag and audit. Today `D:engine/src/mcp.rs` serves only generic CRUD and refuses writes to `writes: "extension"` modules, so none of the actions above (reply, send, remove, generate, export) can be an MCP tool.
- **Scheduled jobs.** A job API on `Extension`: named jobs, intervals from seconds to daily, a leader-only lock, per-org iteration, one pass at a time, skipped in tests. The marketing `jobs.rs` hand-rolls a 5-minute tick, but this part needs jobs every 10 s (AI reply, bulk send), every minute (comment automation, chat care, webhook retry) and every 30 minutes (follower reads).
- **AI completion client.** Provider-agnostic (Anthropic and OpenAI), with a strict JSON mode, image (vision) inputs and model/effort choice. Prompts are templated from synced AI prompts, and every call emits `ai.usage` (tokens, cost) as an event. It is needed by triage, suggest, auto-reply, score, sentiment, summary, the reel director, ideas, script, variants and recommend. There is no LLM call path in any dashapp Rust today.
- **Runs with steps.** A run/step record (status PENDING/RUNNING/AWAITING_APPROVAL/DONE/FAILED/PARTIAL/CANCELLED, steps with errors, cost, cancel) that the Activity screen and UIs poll. The marketing `activity` is a log, not cancellable runs.
- **Speech services.** TTS (text, voice and language to audio) and transcription with word timings, for reel voiceovers and subtitles.
- **Large and media file store.** Video and audio MIME types, files above 25 MB (`D:engine/src/files.rs` `MAX_SIZE_MB = 25`, images, office, CSV and text only), HTTP Range streaming, signed time-boxed public links, one-time upload tickets, and a disk-room guard.
- **Signed proxy streaming.** Range pass-through to an external source (Google Drive), so footage is never copied.
- **Social provider operations in Integrations.** New `Outbound` variants beyond `Post`:
  - comment reply;
  - comment remove (DELETE/HIDE/REJECT by network);
  - DM send (text, attachment, location, HUMAN_AGENT tag) and DM delete;
  - profile lookup;
  - conversation list since a cursor;
  - follower list (X, YouTube) and the follows-check (Instagram).

  Each must report `missing_permission` per network.
- **Inbound webhooks in Integrations.** A Meta signed webhook route (GET challenge, POST HMAC), a stored delivery log with a retry queue and retention, and parsed events emitted to RabbitMQ (`integrations.social.comment.received`, `.message.received`, `.mention.received`). Today Integrations has no inbound route.
- **Singleton settings documents.** One document per org, defaults merged over saved values, every save change-logged, full-replace semantics. Needed for comment automation, DM automation and follower settings.
- **Per-user preference documents.** For example the Reel Studio layout per person.
- **File export generation.** CSV, JSON or TXT built server-side from a query with a row cap and `truncated` flag, plus an audit row of who exported what. Needed for the chat export.
- **Messaging-window and opt-out rule helpers.** A shared, tested helper for "24 h response / 7 d human agent / closed" and keyword opt-in/opt-out, so every send path enforces the same rule.
- **Org time-zone period helper.** TODAY, YESTERDAY, LAST_7_DAYS, LAST_30_DAYS, ALL and CUSTOM resolved in the org's time zone. Needed for reviews and exports.

### ui
- **Nested routes and URL state.** `PortalApp` routes only `/o/:org/:section`, which cannot express `/dms/:network?chat=`, `/studio/reels/:id`, tab params or a `useTabParam`-style hook.
- **Server-paged data table.** Column enum filters, hidden-by-default columns and a column chooser, row selection with a bulk-action bar, a per-table saved state id, and an actions column with disabled-with-reason items.
- **Right-side detail drawer shell.** A generic record drawer with a header, sections, an accordion of detail sections and a sticky work bar (only `LogView` has a private one).
- **Chat workspace kit:**
  - a conversation list (avatar, unread badge, last text, chips);
  - a message list with day separators and auto-scroll;
  - bubbles (ours/theirs, failed, automated) with a right-click menu;
  - a composer (Enter to send, IME-safe), an emoji picker and an attachment chip with upload progress;
  - voice dictation;
  - a three-pane responsive layout (list | thread | details-drawer).
- **Placeholder (blanks) guard dialog.** Detect `{x}`, `[x]` and similar, ask once per name, preview the fills, and pass `allow_placeholders` through.
- **Confirm dialog hook.** `useConfirm({title, message, destructive})` returning a promise.
- **Period field.** A preset select plus custom from/to with validation.
- **Live-apply form hook.** Fields that apply valid changes immediately (no Save), reset on outside change and ignore their own echo. Plus range number fields and a hex colour field.
- **Undo/redo editor hook.** History limit and debounced autosave with saved/pending/saving/failed state.
- **Dockable pane workspace.** Resizable split panes with accessible dividers, pop-out floating windows, close/restore, and a saved layout.
- **Media components:**
  - a video player or preview surface;
  - an audio row with `preload=none`;
  - a media thumbnail with icon fallback;
  - a breadcrumb file browser;
  - an image grid with credit bars.
- **Timeline primitives.** A time ruler slider, scaled tracks with lanes, a resizable block handle and zoom.
- **Async run progress.** A status chip, a steps list, cancel, and 2 s polling until a final state.
- **Stepper flow** with steps that become reachable and keep state. `Wizard` exists, but it is linear and save-at-end.
- **Guided tour / "how this works" banner.** RunsGuide-style, dismissible, with anchored tour steps.
- **Capability chips.** A small reusable chip set for "what this channel allows".
