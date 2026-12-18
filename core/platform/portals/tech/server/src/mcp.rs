//! MCP tools of Tech: what its pages do, through the same functions. Writes need a reason; what cannot be taken back
//! (a new status page address, revoking a key) also needs `confirm: true`. Nothing of dashapp's platform team is here.

use crate::desk::{ask_domains, check_monitor};
use crate::errors::{self, Triage};
use crate::flags::{self, Flag, Subject};
use crate::incidents::{self, Step};
use crate::keys::{self, NewKey};
use crate::probe::Net;
use crate::routes::{every, expiry_of};
use crate::{monitors, status};
use portal_engine::mcp::{McpTool, ToolCall, schemars};
use serde::Deserialize;
use serde_json::{Value, json};

macro_rules! args {
    ($name:ident { $($(#[$doc:meta])* $field:ident: $kind:ty,)* }) => {
        #[derive(Deserialize, schemars::JsonSchema)]
        #[schemars(crate = "portal_engine::mcp::schemars")]
        #[serde(deny_unknown_fields)]
        struct $name { $($(#[$doc])* $field: $kind,)* }
    };
}

args!(Nothing {});
args!(ById {
    /// The record's id.
    id: String,
});
args!(StepArgs {
    /// The incident's id.
    id: String,
    /// investigating, identified, monitoring or resolved.
    status: String,
    /// What people should know, in plain words. Visitors of the status page read it when the incident is on it.
    message: String,
});
args!(TriageArgs {
    /// The error's id.
    id: String,
    /// open, resolved or ignored; leave out to keep it.
    #[serde(default)]
    status: Option<String>,
    /// An email address; empty for nobody; leave out to keep it.
    #[serde(default)]
    assignee: Option<String>,
});
args!(FlagArgs {
    /// The person's email address; leave out for a visitor who is not signed in.
    #[serde(default)]
    email: Option<String>,
    /// development, staging or production.
    #[serde(default)]
    environment: Option<String>,
});
args!(KeyArgs {
    /// What it is for, such as "GitHub Actions".
    name: String,
    /// flags (read which flags are on) or releases (report a deploy).
    #[serde(rename = "use")]
    usage: String,
});

pub fn tools(net: &Net) -> Vec<McpTool> {
    let (check_net, domain_net) = (net.clone(), net.clone());
    vec![
        McpTool::read(
            "status_page",
            "The status page as its visitors see it, its link, and the open incidents with every update",
            |c: ToolCall, _: Nothing| async move { status::desk(&c.state.records, &c.org).await },
        )
        .for_members(),
        McpTool::write(
            "publish_status_page",
            "Put the status page online at a new address, or move it: an old address stops working. Anyone with the link can open it",
            |c: ToolCall, _: Nothing| async move { status::publish(&c.state.records, &c.org, &c.actor.email).await },
        )
        .confirmed(),
        McpTool::read(
            "monitors_now",
            "Every monitor with whether it is up, since when, its certificate and its uptime over a day, a week, a month and 90 days",
            |c: ToolCall, _: Nothing| async move {
                let all = monitors::watched(&c.state.records, &c.org).await?;
                let items: Vec<Value> = all.iter().map(monitors::Watched::shown).collect();
                Ok(json!({ "items": items }))
            },
        )
        .for_members(),
        McpTool::write(
            "check_monitor",
            "Check one monitor now; it may open or close an incident like every other check",
            move |c: ToolCall, a: ById| {
                let net = check_net.clone();
                async move { check_monitor(&c.state, &net, &c.org, &a.id).await }
            },
        )
        .for_members(),
        McpTool::write(
            "post_incident_update",
            "Say where an incident stands; its status moves along, and visitors read it when the incident is on the status page",
            |c: ToolCall, a: StepArgs| async move {
                let step = Step { status: a.status, message: a.message };
                incidents::post(&c.state.records, &c.org, &a.id, &step, &c.actor.email).await
            },
        )
        .for_members(),
        McpTool::read(
            "errors_summary",
            "How many different errors are open, new today or came back, and errors per day for 30 days",
            |c: ToolCall, _: Nothing| async move { errors::summary(&c.state.records, &c.org).await },
        )
        .for_members(),
        McpTool::read(
            "error_details",
            "One error: message, stack, releases, who works on it and its count per day",
            |c: ToolCall, a: ById| async move { errors::detail(&c.state.records, &c.org, &a.id).await },
        )
        .for_members(),
        McpTool::write(
            "triage_error",
            "Resolve, ignore or reopen an error, or give it to someone",
            |c: ToolCall, a: TriageArgs| async move {
                let t = Triage { status: a.status, assignee: a.assignee, version: None };
                Ok(json!(errors::triage(&c.state.records, &c.org, &a.id, &t, &c.actor.email).await?))
            },
        )
        .for_members(),
        McpTool::write(
            "create_issue_from_error",
            "Make an engineering issue from an error and link them",
            |c: ToolCall, a: ById| async move { errors::issue(&c.state.records, &c.org, &a.id, &c.actor.email).await },
        )
        .for_members(),
        McpTool::write(
            "create_bug_from_error",
            "Ask the Tests portal for a bug with everything known about an error",
            |c: ToolCall, a: ById| async move { errors::bug(&c.state.records, &c.org, &a.id, &c.actor.email).await },
        )
        .for_members(),
        McpTool::read(
            "releases_compared",
            "The last releases with the errors a day before and after each, and the errors that began with it",
            |c: ToolCall, _: Nothing| async move { errors::releases(&c.state.records, &c.org).await },
        )
        .for_members(),
        McpTool::read(
            "domains_expiry",
            "When each domain and the certificate it shows run out, from the public registry and a real connection",
            |c: ToolCall, _: Nothing| async move { expiry_of(&c.state.records, &c.org, false).await },
        )
        .for_members(),
        McpTool::write(
            "check_domains",
            "Ask the internet about every domain again: its certificate and the day its registration ends",
            move |c: ToolCall, _: Nothing| {
                let net = domain_net.clone();
                async move { ask_domains(&c.state, &net, &c.org).await }
            },
        )
        .for_members(),
        McpTool::read(
            "check_flags",
            "Which feature flags one person gets in an environment, and why",
            |c: ToolCall, a: FlagArgs| async move {
                let all: Vec<Flag> = every(&c.state.records, &c.org, "feature-flags").await?.iter().map(Flag::from_record).collect();
                let who = Subject { email: a.email, environment: a.environment };
                Ok(json!({ "decisions": flags::decide_all(&all, &who) }))
            },
        )
        .for_members(),
        McpTool::read("api_keys", "The API keys of apps and deploys, without their secrets", |c: ToolCall, _: Nothing| async move {
            Ok(json!({ "items": keys::list(&c.state.records, &c.org).await? }))
        }),
        McpTool::write(
            "create_api_key",
            "Make an API key. The answer shows it once; give it to the user and keep it nowhere else",
            |c: ToolCall, a: KeyArgs| async move {
                let new = NewKey { name: a.name, usage: a.usage };
                keys::create(&c.state.records, &c.org, &new, &c.actor.email).await
            },
        )
        .confirmed(),
        McpTool::write("revoke_api_key", "Stop an API key for good", |c: ToolCall, a: ById| async move {
            keys::revoke(&c.state.records, &c.org, &a.id, &c.actor.email).await?;
            Ok(json!({ "revoked": a.id }))
        })
        .confirmed(),
    ]
}
