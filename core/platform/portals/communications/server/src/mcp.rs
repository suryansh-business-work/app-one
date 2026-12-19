//! MCP tools of this portal's own features, next to the engine's generic record tools. They run the same functions
//! as the routes, so opt-outs, pauses and limits hold here too.

use crate::{
    campaigns, catalogue, compose, design, library, logs, notices, outbox, preferences, routes,
    rules, traffic,
};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars::{self, JsonSchema};
use portal_engine::mcp::{McpTool, ToolCall};
use portal_engine::records::{Actor, ListQuery};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct LogArgs {
    /// messages (email, SMS and WhatsApp), slack-messages, otp-logs, calls or call-events.
    log: String,
    /// Words to find.
    search: String,
    /// Exact values of filter fields, e.g. {"channel": "whatsapp", "status": "failed"}.
    filters: BTreeMap<String, String>,
    /// Only rows logged from this moment (RFC 3339).
    from: String,
    /// Only rows logged before this moment (RFC 3339).
    to: String,
    page: u64,
    /// 10, 25 (default), 50 or 100.
    page_size: i64,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct MessageArgs {
    /// The message's id.
    message_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct RetryArgs {
    /// The messages to send again, at most 200.
    message_ids: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CancelArgs {
    /// The messages to stop, at most 200.
    message_ids: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct MessageDraft {
    /// The message and who gets it.
    message: compose::Compose,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CampaignArgs {
    /// The campaign's id.
    campaign_id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CampaignSave {
    /// The campaign to change; leave it out for a new one. All its fields are replaced, so read it first.
    #[serde(default)]
    campaign_id: Option<String>,
    campaign: campaigns::Draft,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CampaignTestArgs {
    /// The campaign's id.
    campaign_id: String,
    /// One address or number.
    to: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct CampaignAct {
    /// The campaign's id.
    campaign_id: String,
    /// start, pause, resume, cancel (for good), retry (sends its failed messages again) or copy (a new draft).
    action: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct DesignArgs {
    /// The email template's id.
    template_id: String,
    /// All of its blocks, from top to bottom.
    design: design::Design,
    /// A new subject; left out, it stays.
    #[serde(default)]
    subject: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct NoticeArgs {
    /// The notice's kind, from get_notice_rules.
    kind: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct NoticeChange {
    /// The notice's kind, from get_notice_rules.
    kind: String,
    /// false stops these emails, true sends them.
    enabled: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct DeleteArgs {
    /// messages, slack-messages, otp-logs, calls or call-events.
    log: String,
    what: logs::DeleteInput,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct DashboardArgs {
    /// email, sms or whatsapp; empty for every channel.
    channel: String,
    /// First day, YYYY-MM-DD (default 30 days ago).
    from: String,
    /// Last day, YYYY-MM-DD (default today).
    to: String,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct DaysArgs {
    /// How many days back.
    days: Option<i64>,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct TestArgs {
    template_id: String,
    /// One email address for an email template, one phone number for a WhatsApp or SMS template.
    to: String,
    /// The values by name; left out, the samples are used.
    values: BTreeMap<String, String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct SendingArgs {
    /// email, sms or whatsapp.
    channel: String,
    /// What to change; the rest stays.
    rules: outbox::RuleChange,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct InstallArgs {
    /// Which ones (from list_starter_templates); empty for all that are missing.
    names: Vec<String>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ResetArgs {
    /// template or fragment.
    kind: String,
    id: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ConnectArgs {
    fragment_id: String,
    which: library::ConnectInput,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct ChangeArgs {
    /// The person, the kind of message and whether they want it.
    change: preferences::ChangeInput,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct PersonArgs {
    email: String,
    /// email (default) or whatsapp.
    channel: String,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct SummaryArgs {
    /// email (default) or whatsapp.
    channel: String,
    days: Option<i64>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct OtpArgs {
    /// First day, YYYY-MM-DD.
    start: String,
    /// Last day, YYYY-MM-DD (at most 31 days later).
    end: String,
}

fn channel(asked: &str) -> &'static str {
    if asked == "whatsapp" {
        "whatsapp"
    } else {
        "email"
    }
}

fn today() -> String {
    rules::iso(routes::now_ms()).chars().take(10).collect()
}

async fn log(call: &ToolCall, a: LogArgs) -> ApiResult<Value> {
    let query = logs::LogQuery {
        list: ListQuery {
            page: a.page.max(1),
            page_size: if a.page_size == 0 { 25 } else { a.page_size },
            q: Some(a.search),
            filters: a.filters.into_iter().collect(),
            ..ListQuery::default()
        },
        from: a.from,
        to: a.to,
        exact: vec![],
    };
    logs::list(&call.state.records, &call.org, &a.log, &query).await
}

async fn test(call: &ToolCall, a: TestArgs) -> ApiResult<Value> {
    let records = &call.state.records;
    let t = routes::template(records, &call.org, &a.template_id).await?;
    if rules::text(&t.values, "channel") == "email" {
        let body = routes::TestBody {
            to: a.to,
            vars: json!(a.values),
        };
        return routes::test_email(records, &call.org, &t.id, &body, &call.actor).await;
    }
    let vars = a.values.into_iter().collect();
    let made = library::test_message(records, &call.org, &t.id, &a.to, &vars, &call.actor).await?;
    Ok(json!({ "record": made }))
}

async fn reset(call: &ToolCall, a: &ResetArgs) -> ApiResult<Value> {
    let (records, org, actor): (_, _, &Actor) = (&call.state.records, &call.org, &call.actor);
    Ok(json!(match a.kind.as_str() {
        "template" => library::reset_template(records, org, &a.id, actor).await?,
        "fragment" => library::reset_fragment(records, org, &a.id, actor).await?,
        _ => return Err(ApiError::bad_request("kind must be template or fragment.")),
    }))
}

pub fn tools() -> Vec<McpTool> {
    let mut all = reads();
    all.extend(writes());
    all
}

fn reads() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "search_message_log",
            "One page of a log (messages, Slack, OTP, calls or call events) by words, exact filters and time, with how many rows each status has.",
            |call: ToolCall, a: LogArgs| async move { log(&call, a).await },
        ),
        McpTool::read(
            "get_message_delivery",
            "One message's story (created, handed over, sent, delivered, read or failed), what a failure means and what to do, and whether it can be sent again. The text of a message that carries a code or a private link is never shown (hidden says so).",
            |call: ToolCall, a: MessageArgs| async move {
                logs::delivery(&call.state.records, &call.org, &a.message_id).await
            },
        ),
        McpTool::read(
            "get_messaging_dashboard",
            "Messages sent, delivered, read, failed and skipped in a period against the one before, per day, channel, category and template, with cost, monthly targets, failure reasons and channels that stopped working.",
            |call: ToolCall, a: DashboardArgs| async move {
                let range = traffic::Range::parse(&a.from, &a.to, &today())?;
                traffic::dashboard(&call.state.records, &call.org, &a.channel, &range).await
            },
        ),
        McpTool::read(
            "get_email_deliverability",
            "Email over the last days (default 30): attempts, sent, skipped, failed, why, which templates, addresses that keep failing, and a warning when email silently stopped.",
            |call: ToolCall, a: DaysArgs| async move {
                routes::dashboard_of(&call.state.records, &call.org, a.days).await
            },
        ),
        McpTool::read(
            "get_email_template_usage",
            "How often each email template was sent, skipped and failed, and when it was last sent.",
            |call: ToolCall, _: NoArgs| async move {
                routes::usage_of(&call.state.records, &call.org).await
            },
        ),
        McpTool::read(
            "preview_email",
            "Renders an email (HTML with {{variables}}, or a design made of blocks) through a fragment with the values given, with warnings for what is missing. Nothing is saved or sent.",
            |call: ToolCall, a: routes::RenderBody| async move {
                routes::render_of(&call.state.records, &call.org, &a).await
            },
        ),
        McpTool::read(
            "get_sending_rules",
            "Each channel's rules: paused or not, daily and weekly limits, monthly target, rates per message; with how many messages went out in 24 hours and how many wait on hold.",
            |call: ToolCall, _: NoArgs| async move {
                Ok(json!({ "items": outbox::overview(&call.state.records, &call.org).await? }))
            },
        ),
        McpTool::read(
            "check_message",
            "Checks an email, SMS or WhatsApp message before it is sent: who it reaches, who opted out, wrong addresses, missing variables, limits, what it costs, and how it looks. Nothing is saved or sent.",
            |call: ToolCall, a: MessageDraft| async move {
                compose::check(&call.state.records, &call.org, &a.message).await
            },
        ),
        McpTool::read(
            "list_campaigns",
            "The campaigns (one message to a list of people) with their status, how many people, and how many messages were sent, delivered, read, skipped and failed.",
            |call: ToolCall, _: NoArgs| async move {
                campaigns::list(&call.state.records, &call.org).await
            },
        ),
        McpTool::read(
            "get_campaign",
            "One campaign: its message, the columns and first people of its list, how many are left and how it went.",
            |call: ToolCall, a: CampaignArgs| async move {
                campaigns::detail(&call.state.records, &call.org, &a.campaign_id).await
            },
        ),
        McpTool::read(
            "check_campaign",
            "Checks a campaign before it starts: what is wrong, who it reaches, who opted out or has no value for a variable, what it costs, how many days it takes, and how it looks. Nothing is sent.",
            |call: ToolCall, a: CampaignArgs| async move {
                campaigns::check(&call.state.records, &call.org, &a.campaign_id).await
            },
        ),
        McpTool::read(
            "list_provider_templates",
            "The WhatsApp templates as the provider has them: approval, language, text, buttons and the variables each needs.",
            |call: ToolCall, a: catalogue::CatalogueQuery| async move {
                catalogue::list(&call.state.records, &call.org, &a).await
            },
        ),
        McpTool::read(
            "get_notice_rules",
            "Which notices of the other portals (leave, salary, access, approvals, provider connections) are sent by email, and the template of each.",
            |call: ToolCall, _: NoArgs| async move {
                notices::list(&call.state.records, &call.org).await
            },
        ),
        McpTool::read(
            "preview_notice",
            "What one kind of notice email looks like, with sample values.",
            |call: ToolCall, a: NoticeArgs| async move {
                notices::preview(&call.state.records, &call.org, &a.kind).await
            },
        ),
        McpTool::read(
            "list_starter_templates",
            "The ready-made templates, which ones the organization has, and which it changed.",
            |call: ToolCall, _: NoArgs| async move {
                library::list(&call.state.records, &call.org).await
            },
        ),
        McpTool::read(
            "get_person_preferences",
            "What one person receives today, category by category, and every change they made.",
            |call: ToolCall, a: PersonArgs| async move {
                routes::person_of(
                    &call.state.records,
                    &call.org,
                    &a.email,
                    channel(&a.channel),
                )
                .await
            },
        ),
        McpTool::read(
            "get_preference_summary",
            "How many people switched messages off or back on over the last days, by category and reason.",
            |call: ToolCall, a: SummaryArgs| async move {
                routes::summary_of(&call.state.records, &call.org, channel(&a.channel), a.days)
                    .await
            },
        ),
        McpTool::read(
            "get_otp_analytics",
            "Codes asked for and verified per day between two days (at most 31), by channel, with the verify rate.",
            |call: ToolCall, a: OtpArgs| async move {
                routes::otp_of(&call.state.records, &call.org, &a.start, &a.end, &today()).await
            },
        ),
        McpTool::read(
            "get_call_statistics",
            "Calls over the last days (default 30) by carrier: placed, connected, minutes, cost; and how fast the AI answered.",
            |call: ToolCall, a: DaysArgs| async move {
                routes::calls_of(&call.state.records, &call.org, a.days).await
            },
        ),
        McpTool::read(
            "get_slack_summary",
            "Slack messages by origin and status.",
            |call: ToolCall, _: NoArgs| async move {
                routes::slack_of(&call.state.records, &call.org).await
            },
        ),
    ]
}

fn writes() -> Vec<McpTool> {
    vec![
        McpTool::write(
            "retry_messages",
            "Sends failed, skipped or cancelled messages again (never one that carried a code or a private link). Opt-outs, pauses and limits still hold; each id comes back with what became of it. Ask the user first.",
            |call: ToolCall, a: RetryArgs| async move {
                logs::retry(&call.state.records, &call.org, &a.message_ids, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "send_message",
            "Sends an email, SMS or WhatsApp message to up to 200 people, now or at sendAt; each gets a message of their own. Run check_message first and show the user what it says. Ask the user first.",
            |call: ToolCall, a: MessageDraft| async move {
                compose::send(&call.state.records, &call.org, &a.message, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "save_campaign",
            "Writes a campaign: one email, SMS or WhatsApp message for a list of up to 10 000 people, with their own values, for now, a set time, or every few days. It is a draft until change_campaign starts it.",
            |call: ToolCall, a: CampaignSave| async move {
                let at = a.campaign_id.as_deref().map(|id| (id, None));
                campaigns::save(&call.state.records, &call.org, at, &a.campaign, &call.actor).await
            },
        ),
        McpTool::write(
            "send_campaign_test",
            "Sends what one person of the campaign's list would get to another address or number. Ask the user first.",
            |call: ToolCall, a: CampaignTestArgs| async move {
                let r = &call.state.records;
                campaigns::test(r, &call.org, &a.campaign_id, &a.to, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "change_campaign",
            "Starts, pauses, resumes, cancels, retries or copies a campaign. Starting writes to everyone on the list: run check_campaign first, show the user what it says and ask.",
            |call: ToolCall, a: CampaignAct| async move {
                let boss = call.person.as_ref().is_none_or(|p| p.manages());
                let r = &call.state.records;
                campaigns::act(r, &call.org, &a.campaign_id, &a.action, boss, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "delete_campaign",
            "Deletes a campaign that sends nothing any more, with its list of people. Its messages stay in the log. Ask the user first.",
            |call: ToolCall, a: CampaignArgs| async move {
                let r = &call.state.records;
                campaigns::delete(r, &call.org, &a.campaign_id, None, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "cancel_messages",
            "Stops messages that have not gone out yet (scheduled, on hold, queued or waiting for another try). Ask the user first.",
            |call: ToolCall, a: CancelArgs| async move {
                logs::cancel(&call.state.records, &call.org, &a.message_ids, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "update_notice_rule",
            "Switches one kind of notice email on or off for the whole organization. Ask the user first.",
            |call: ToolCall, a: NoticeChange| async move {
                let r = &call.state.records;
                notices::save(r, &call.org, &a.kind, a.enabled, None, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "delete_log_rows",
            "Deletes rows of a log, by id or everything finished before a moment, at most 200 a call (remaining says how many are left). Rows still on their way stay. Ask the user first.",
            |call: ToolCall, a: DeleteArgs| async move {
                logs::delete(&call.state.records, &call.org, &a.log, &a.what, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "send_template_email",
            "Sends an email template to an address with the values given. A missing or switched-off template or an opted-out person is logged with the reason instead. Ask the user first.",
            |call: ToolCall, a: routes::SendBody| async move {
                let r = &call.state.records;
                Ok(json!({ "message": routes::send_email(r, &call.org, &a, &call.actor).await? }))
            },
        )
        .confirmed(),
        McpTool::write(
            "send_template_test",
            "Sends a template to one address or number as a test, with the values given or its samples. Ask the user first.",
            |call: ToolCall, a: TestArgs| async move { test(&call, a).await },
        )
        .confirmed(),
        McpTool::write(
            "update_sending_rules",
            "Changes a channel's rules: pause or resume it (a pause holds every message except sign-in codes, which are skipped), limits, target and rates. Resuming lets waiting messages go. Ask the user first.",
            |call: ToolCall, a: SendingArgs| async move {
                let r = &call.state.records;
                outbox::save(r, &call.org, &a.channel, &a.rules, None, &call.actor).await
            },
        )
        .confirmed(),
        McpTool::write(
            "install_starter_templates",
            "Adds ready-made templates that are missing, emails with the general header and footer. What exists is never changed.",
            |call: ToolCall, a: InstallArgs| async move {
                library::install(&call.state.records, &call.org, &a.names, &call.actor).await
            },
        ),
        McpTool::write(
            "reset_to_original",
            "Puts the texts of a ready-made template, or of the general fragment, back to the original. The changes made are lost: ask the user first.",
            |call: ToolCall, a: ResetArgs| async move { reset(&call, &a).await },
        )
        .confirmed(),
        McpTool::write(
            "design_email_template",
            "Makes an email template out of blocks (heading, text, button, image, divider, spacer, columns) that look right in every mail app. It replaces the template's blocks or HTML: read it first, and show the user preview_email before you save.",
            |call: ToolCall, a: DesignArgs| async move {
                let r = &call.state.records;
                design::save(r, &call.org, &a.template_id, &a.design, &a.subject, &call.actor).await
            },
        ),
        McpTool::write(
            "connect_fragment",
            "Wraps email templates in a fragment (its header and footer) at once. Use dryRun first to see what would change.",
            |call: ToolCall, a: ConnectArgs| async move {
                let r = &call.state.records;
                library::connect(r, &call.org, &a.fragment_id, &a.which, &call.actor).await
            },
        ),
        McpTool::write(
            "draft_email",
            "Writes or reworks an email with AI and answers its subject, HTML and variables. Nothing is saved; it uses the organization's AI credit.",
            |call: ToolCall, a: library::DraftInput| async move {
                library::draft(&call.state.records, &call.org, &a, &call.actor.email).await
            },
        ),
        McpTool::write(
            "record_preference_change",
            "Records that a person wants or does not want a kind of message, and can send them an email that says what changed (confirm).",
            |call: ToolCall, a: ChangeArgs| async move {
                let r = &call.state.records;
                Ok(json!(preferences::record(r, &call.org, &a.change, &call.actor).await?))
            },
        ),
    ]
}
