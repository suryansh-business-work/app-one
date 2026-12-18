//! The MCP tools for connections. They answer what the Connections page shows; a key, a token or an address for
//! webhooks is never in an answer, and a key cannot be set here.

use crate::Integrations;
use crate::calls::{self, CallsQuery};
use crate::carrier::{self, RecordsQuery};
use crate::providers;
use crate::routes::{activate, choose_default, find, views};
use crate::store::{self, Conn};
use crate::webhooks::{self, LogQuery};
use crate::{health, templates};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::mcp::schemars::JsonSchema;
use portal_engine::mcp::{McpTool, ToolCall};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct IdArgs {
    /// The connection's id, from `list_connections`.
    connection: String,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct SwitchArgs {
    /// The connection's id, from `list_connections`.
    connection: String,
    /// true switches it on, false off.
    active: bool,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct PostsArgs {
    /// Only posts to this connection.
    #[serde(default)]
    connection: String,
    /// Only posts that ended so: handled, unknown, ignored, off, failed, refused or unreadable.
    #[serde(default)]
    result: String,
    /// How many, at most 200.
    #[serde(default)]
    limit: i64,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct CallsArgs {
    /// Only calls made for this connection.
    #[serde(default)]
    connection: String,
    /// Only calls that went wrong.
    #[serde(default)]
    failed: bool,
    /// How many, at most 200.
    #[serde(default)]
    limit: i64,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct PostArgs {
    /// The post's id, from `list_webhook_posts`.
    id: String,
}

#[derive(Deserialize, JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
struct RecordsArgs {
    /// The connection's id, from `list_connections`.
    connection: String,
    /// The page, from 0.
    #[serde(default)]
    page: usize,
    /// Only calls to this number.
    #[serde(default)]
    number: String,
}

fn open(ext: &Integrations, d: &mongodb::bson::Document) -> ApiResult<Conn> {
    store::open(&ext.vault, d).map_err(ApiError::bad_request)
}

async fn providers_list(_: ToolCall, _: NoArgs) -> ApiResult<Value> {
    let all: Vec<Value> = providers::registry()
        .providers
        .iter()
        .map(|p| {
            json!({ "id": p.id, "name": p.name, "usedFor": providers::slot_name(p.slot()), "summary": p.summary,
                "docs": p.docs, "setup": p.setup,
                "needs": p.fields.iter().map(|f| json!({ "label": f.label, "required": f.required, "secret": f.secret,
                    "help": f.help })).collect::<Vec<_>>() })
        })
        .collect();
    Ok(json!({ "providers": all }))
}

#[allow(clippy::too_many_lines)]
pub fn tools(ext: &Arc<Integrations>) -> Vec<McpTool> {
    let (e1, e2, e3, e4, e5, e6, e7, e8, e9, e10) = (
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
        ext.clone(),
    );
    vec![
        McpTool::read(
            "list_providers",
            "Every provider an organization can connect, what it is used for and which keys a person has to enter. Keys \
             are entered in the portal, never here.",
            providers_list,
        ),
        McpTool::read(
            "list_connections",
            "The organization's connections: provider, what each is used for, whether it is the default, switched on and \
             working, and its last test. Keys are never shown, only which are set.",
            move |call: ToolCall, _: NoArgs| {
                let ext = e1.clone();
                async move { Ok(json!({ "connections": views(&call.state, &ext, &call.org).await? })) }
            },
        ),
        McpTool::read(
            "list_connections_needing_attention",
            "Connections somebody should look at, worst first: failed, waiting for a sign-in, sign-in ending, low \
             credit, never tested, templates not readable.",
            move |call: ToolCall, _: NoArgs| {
                let ext = e2.clone();
                async move { Ok(json!({ "items": health::attention(&ext, &call.state.records, &call.org).await? })) }
            },
        ),
        McpTool::read(
            "diagnose_connection",
            "Why a connection does not send or report: its state, last test, sign-in, the provider's posts and their \
             signatures, delivery reports, waiting tries and templates. The provider is not called.",
            move |call: ToolCall, a: IdArgs| {
                let ext = e3.clone();
                async move {
                    let d = find(&call.state, &call.org, &a.connection).await?;
                    Ok(json!({ "checks": health::diagnostics(&ext, &call.state.records, &d).await? }))
                }
            },
        ),
        McpTool::write(
            "test_connection",
            "Ask the provider whether a connection's keys work. Nothing is sent to anybody. A failed test stops sends \
             through it until one passes.",
            move |call: ToolCall, a: IdArgs| {
                let ext = e4.clone();
                async move {
                    let d = find(&call.state, &call.org, &a.connection).await?;
                    let t = health::test(&ext, &call.state.records, &d, &call.actor.email).await?;
                    Ok(json!({ "ok": t.result.is_ok(), "message": t.result.unwrap_or_else(|e| e), "durationMs": t.millis }))
                }
            },
        ),
        McpTool::write(
            "set_default_connection",
            "Make a connection the one its kind of message goes through, and switch it on. Every portal sends through it \
             from then on.",
            move |call: ToolCall, a: IdArgs| {
                let ext = e5.clone();
                async move {
                    choose_default(&call.state, &call.org, &a.connection).await?;
                    Ok(json!({ "connections": views(&call.state, &ext, &call.org).await? }))
                }
            },
        )
        .confirmed(),
        McpTool::write(
            "switch_connection",
            "Switch a connection on or off. Switched off, nothing is sent through it, even when it is the default.",
            move |call: ToolCall, a: SwitchArgs| {
                let ext = e6.clone();
                async move {
                    activate(&call.state, &ext, &call.org, &a.connection, a.active).await?;
                    Ok(json!({ "connections": views(&call.state, &ext, &call.org).await? }))
                }
            },
        )
        .confirmed(),
        McpTool::read(
            "list_webhook_posts",
            "What providers posted to the connections (messages, delivery reports, news of templates) and what came of it. \
             Numbers and addresses are shortened.",
            |call: ToolCall, a: PostsArgs| async move {
                let q = LogQuery {
                    connection: a.connection,
                    result: a.result,
                    limit: a.limit,
                };
                Ok(json!({ "webhooks": webhooks::rows(&call.state.records, &call.org, &q).await? }))
            },
        ),
        McpTool::write(
            "replay_webhook_post",
            "Handle a provider's post again, while its content is still kept (3 days). Doing it twice changes nothing.",
            move |call: ToolCall, a: PostArgs| {
                let ext = e7.clone();
                async move { webhooks::again(&ext, &call.state, &call.org, &a.id, &call.actor.email).await }
            },
        ),
        McpTool::read(
            "list_provider_calls",
            "The requests made to providers: address, answer and time, without keys or contents. Kept for two weeks.",
            |call: ToolCall, a: CallsArgs| async move {
                let q = CallsQuery {
                    connection: a.connection,
                    failed: a.failed,
                    limit: a.limit,
                };
                Ok(json!({ "calls": calls::rows(&call.state.records, &call.org, &q).await? }))
            },
        ),
        McpTool::write(
            "sync_whatsapp_templates",
            "Read a WhatsApp connection's approved templates from its provider now. They are read every six hours anyway.",
            move |call: ToolCall, a: IdArgs| {
                let ext = e8.clone();
                async move {
                    let d = find(&call.state, &call.org, &a.connection).await?;
                    let count = templates::sync(&ext, &call.state.records, &d).await?;
                    Ok(json!({ "count": count, "busy": count.is_none() }))
                }
            },
        ),
        McpTool::read(
            "get_carrier_balance",
            "The credit left at an SMS or calling provider (Twilio, Plivo, Vobiz, Vonage, Fast2SMS).",
            move |call: ToolCall, a: IdArgs| {
                let ext = e9.clone();
                async move {
                    let d = find(&call.state, &call.org, &a.connection).await?;
                    let conn = open(&ext, &d)?;
                    let b = carrier::keep_balance(&ext, &call.state.records, &conn).await?;
                    Ok(json!({ "balance": b, "low": carrier::is_low(&conn, &b) }))
                }
            },
        ),
        McpTool::read(
            "list_carrier_calls",
            "The calls a calling provider (Twilio, Plivo, Vobiz, Exotel) has on record, newest first: who, how long, what \
             it cost.",
            move |call: ToolCall, a: RecordsArgs| {
                let ext = e10.clone();
                async move {
                    let d = find(&call.state, &call.org, &a.connection).await?;
                    let conn = open(&ext, &d)?;
                    let q = RecordsQuery {
                        page: a.page,
                        number: a.number,
                    };
                    carrier::read_records(&ext, &call.state.records, &conn, &q).await
                }
            },
        ),
    ]
}
