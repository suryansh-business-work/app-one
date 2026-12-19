//! MCP tools over the tracking rules, the history of the tracking settings and who has access to tracking data. Only
//! owners, admins and the operator call them; they run the same functions as the pages.

use crate::access::{self, Grant};
use crate::history::{self, ImportBody};
use crate::plan;
use crate::rules::{Action, Rule, Scope, Subject};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars::{self, JsonSchema};
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct IdArgs {
    id: String,
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct RuleArgs {
    /// The rule to change, from list_tracking_rules; left out for a new one. A change sends the whole rule.
    id: String,
    /// everyone, platform, version, person, screen, page, event or element.
    scope: String,
    /// What it is about: web, mweb, ios, android, desktop or server; a version like 1.4.2, 1.4.* or <2.0; a person's
    /// id or d:<device>; a screen's name (Checkout* for every one that starts so); a path like /admin; an event name;
    /// an element's id or label. Left out for everyone.
    about: String,
    /// Only on this platform.
    platform: String,
    /// leave-out stores nothing; sample keeps `percent` of the visitors; track keeps all, for a platform, version or
    /// person.
    action: String,
    /// 1 to 99, for sample.
    percent: Option<i64>,
    /// Switched off, the rule stays and does nothing.
    off: bool,
    /// ISO 8601 instants. Tracking one person in full must end within 30 days.
    starts_at: Option<String>,
    ends_at: Option<String>,
}

fn choice<T: DeserializeOwned>(typed: &str, words: &str) -> ApiResult<T> {
    serde_json::from_value(json!(typed.trim())).map_err(|_| ApiError::bad_request(words))
}

impl RuleArgs {
    fn rule(self, reason: String) -> ApiResult<Rule> {
        let scope: Scope = choice(
            &self.scope,
            "Scope is everyone, platform, version, person, screen, page, event or element.",
        )?;
        let action: Action = choice(&self.action, "Action is leave-out, sample or track.")?;
        Ok(Rule {
            id: self.id,
            scope,
            about: self.about,
            platform: self.platform,
            action,
            percent: self.percent,
            enabled: !self.off,
            starts_at: self.starts_at,
            ends_at: self.ends_at,
            reason,
            ..Rule::default()
        })
    }
}

#[derive(Default, Deserialize, JsonSchema)]
#[serde(default, deny_unknown_fields)]
struct SubjectArgs {
    /// web, mweb, ios, android, desktop or server.
    platform: String,
    version: String,
    /// A person's id.
    person: String,
    screen: String,
    /// A path, like /shop/cart.
    page: String,
    event: String,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct VersionArgs {
    /// The version's number, from list_tracking_versions.
    version: i64,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct FileArgs {
    /// The file as export_tracking_settings answers it.
    file: Value,
    /// true only says what would change.
    #[serde(default)]
    preview: bool,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct GrantArgs {
    /// A plain member's email address.
    email: String,
    /// Any of people (look at single people), export (download), settings (change tracking) and delete (delete
    /// somebody's data).
    rights: Vec<String>,
    /// When it ends: an ISO 8601 instant within 90 days.
    ends_at: String,
}

fn why(call: &ToolCall) -> String {
    call.reason.clone().unwrap_or_default()
}

fn reading() -> Vec<McpTool> {
    vec![
        McpTool::read(
            "list_tracking_rules",
            "The exceptions to the tracking settings: which platform, version, person, screen, page, event or element is left out, sampled or tracked in full, until when and why.",
            |call: ToolCall, _: NoArgs| async move {
                plan::rules_of(&call.state.records, &call.org).await
            },
        ),
        McpTool::read(
            "explain_tracking",
            "Whether something is tracked now, for what part of the visitors, and which settings and rules decide it.",
            |call: ToolCall, a: SubjectArgs| async move {
                let s = Subject {
                    platform: a.platform,
                    version: a.version,
                    person: a.person,
                    screen: a.screen,
                    page: a.page,
                    event: a.event,
                    ..Subject::default()
                };
                plan::effective_of(&call.state.records, &call.org, &s).await
            },
        ),
        McpTool::read(
            "list_tracking_versions",
            "Every change of the tracking settings and rules: what changed, who changed it, when and why.",
            |call: ToolCall, _: NoArgs| async move {
                history::versions(&call.state.records.db, &call.org).await
            },
        ),
        McpTool::read(
            "export_tracking_settings",
            "The tracking settings and rules as one file, for another organization. Rules about single people are left out.",
            |call: ToolCall, _: NoArgs| async move {
                history::export(&call.state.records.db, &call.org).await
            },
        ),
        McpTool::read(
            "list_data_access",
            "Who was given access to tracking data beyond the reports: what they may do, why, and until when.",
            |call: ToolCall, _: NoArgs| async move {
                access::grants_of(&call.state.records.db, &call.org).await
            },
        ),
    ]
}

fn writing() -> Vec<McpTool> {
    vec![
        McpTool::write(
            "save_tracking_rule",
            "Adds or changes a tracking rule. What a rule leaves out is never stored and cannot be brought back. Check it with explain_tracking after.",
            |call: ToolCall, a: RuleArgs| async move {
                let rule = a.rule(why(&call))?;
                let by = &call.actor.email;
                plan::save_rule(&call.state.records, &call.org, by, rule).await
            },
        ),
        McpTool::write(
            "delete_tracking_rule",
            "Deletes a tracking rule; the history keeps it. Ask the user first.",
            |call: ToolCall, a: IdArgs| async move {
                let by = &call.actor.email;
                plan::delete_rule(&call.state.records, &call.org, by, &a.id).await
            },
        )
        .confirmed(),
        McpTool::write(
            "restore_tracking_version",
            "Puts an earlier version of the tracking settings and rules back. A version that keeps events for less long deletes the older ones. Ask the user first.",
            |call: ToolCall, a: VersionArgs| async move {
                let (by, reason) = (&call.actor.email, why(&call));
                let r = &call.state.records;
                let p = history::restore(r, &call.org, by, a.version, &reason).await?;
                Ok(json!({ "version": p.version }))
            },
        )
        .confirmed(),
        McpTool::write(
            "reset_tracking_settings",
            "Back to how an organization starts: everything tracked and kept, no rules. Ask the user first.",
            |call: ToolCall, _: NoArgs| async move {
                let (by, reason) = (&call.actor.email, why(&call));
                let p = history::reset(&call.state.records, &call.org, by, &reason).await?;
                Ok(json!({ "version": p.version }))
            },
        )
        .confirmed(),
        McpTool::write(
            "import_tracking_settings",
            "Replaces the tracking settings and rules with those of a file; rules about single people stay. Run it with preview first, show the changes, and ask the user.",
            |call: ToolCall, a: FileArgs| async move {
                let body = ImportBody {
                    file: a.file,
                    reason: why(&call),
                    preview: a.preview,
                };
                let by = &call.actor.email;
                history::import(&call.state.records, &call.org, by, body).await
            },
        )
        .confirmed(),
        McpTool::write(
            "give_data_access",
            "Gives a plain member access to single people, downloads, the tracking settings or deleting data, until a day. Ask the user first.",
            |call: ToolCall, a: GrantArgs| async move {
                let g = Grant {
                    email: a.email,
                    rights: a.rights,
                    reason: why(&call),
                    ends_at: a.ends_at,
                };
                access::add(&call.state.records, &call.org, &call.actor.email, g).await
            },
        )
        .confirmed(),
        McpTool::write(
            "end_data_access",
            "Ends somebody's access to tracking data before its time.",
            |call: ToolCall, a: IdArgs| async move {
                let by = &call.actor.email;
                access::end_one(&call.state.records, &call.org, by, &a.id).await
            },
        ),
    ]
}

pub fn tools() -> Vec<McpTool> {
    let mut all = reading();
    all.extend(writing());
    all
}
