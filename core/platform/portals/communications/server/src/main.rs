//! The Communications portal (communications.dashapp.cloud). The definition (`../portal.json`) holds the records:
//! messages, templates and fragments, mail preferences, mailboxes, Slack, OTP logs, calls and the sending rules.
//! This crate adds the routes and MCP tools that work across them: rendering and sending templates, the logs with
//! retry and clean-up, the dashboards, mail preferences with their public page, ready-made templates, the AI writer,
//! OTP analytics and the calls dashboard. Sending itself stays with Integrations: a message saved as `queued` is
//! what it sends, so every message obeys the mail preferences and the sending rules on its way to `queued`. Notices
//! the other portals publish become emails here too (`notices`).

mod catalogue;
mod compose;
#[cfg(test)]
mod compose_tests;
mod desk;
#[cfg(test)]
mod desk_tests;
mod envelope;
mod library;
mod logs;
mod mcp;
mod notices;
#[cfg(test)]
mod notices_tests;
mod outbox;
mod preferences;
mod routes;
mod rules;
#[cfg(test)]
mod tests;
mod traffic;

use portal_engine::error::ApiResult;
use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Draft, Extension, WriteKind};
use portal_engine::records::{Actor, Records};
use portal_engine::schedule::{self, Schedule};
use serde_json::{Map, Value, json};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::Duration;

/// Templates show pictures and calls play recordings from other hosts; nothing else may load from outside.
const CSP: &str = "default-src 'self'; img-src 'self' data: https:; media-src 'self' https:; style-src 'self' 'unsafe-inline'; \
font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

pub struct Communications;

impl Extension for Communications {
    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router()
    }

    fn public_routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        envelope::public_router()
    }

    fn init<'a>(&'a self, records: &'a Records) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(envelope::ensure_indexes(records))
    }

    fn bindings(&self) -> Vec<String> {
        notices::EVENTS
            .iter()
            .chain(&[catalogue::DELETED])
            .map(|e| (*e).to_owned())
            .collect()
    }

    /// Whoever queues a message (a person, another portal's campaign, a retry), the sending rules hold: see
    /// [`outbox::prepare`]. A fragment that templates still use cannot be deleted.
    fn before_write<'a>(
        &'a self,
        records: &'a Records,
        draft: &'a mut Draft,
    ) -> BoxFuture<'a, ApiResult<()>> {
        Box::pin(async move {
            match (draft.module.as_str(), draft.kind) {
                ("messages", WriteKind::Create | WriteKind::Update) => {
                    let was = draft.current.as_ref().map(|c| &c.values);
                    outbox::prepare(records, &draft.org, was, &mut draft.values).await
                }
                ("fragments", WriteKind::Delete) => {
                    let id = draft.current.as_ref().map_or("", |c| c.id.as_str());
                    match library::users_of(records, &draft.org, id).await? {
                        0 => Ok(()),
                        n => Err(routes::refuse(format!(
                            "{n} {} this fragment. Connect them to another one first.",
                            if n == 1 {
                                "template uses"
                            } else {
                                "templates use"
                            }
                        ))),
                    }
                }
                _ => Ok(()),
            }
        })
    }

    /// What Integrations reports about a call becomes a line of the call's event log, a notice of another portal an
    /// email, and a template the provider dropped leaves the list.
    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            let done = if ev.kind.starts_with("integrations.deliveries.") {
                call_event(records, ev).await
            } else if ev.kind == catalogue::DELETED {
                catalogue::forget(records, ev).await
            } else if notices::EVENTS.contains(&ev.kind.as_str()) {
                notices::handle(records, ev).await
            } else {
                Ok(())
            };
            done.map_err(|e| e.message)
        })
    }

    fn csp(&self) -> Option<&'static str> {
        Some(CSP)
    }

    fn mcp_tools(self: Arc<Self>) -> Vec<portal_engine::mcp::McpTool> {
        mcp::tools()
    }

    /// Scheduled messages go at their moment, messages on hold as soon as their channel runs and has room.
    fn schedules(self: Arc<Self>) -> Vec<Schedule> {
        vec![Schedule::every(
            "communications.release-held",
            Duration::from_secs(60),
            |records| async move {
                for org in schedule::orgs(&records).await? {
                    outbox::release_due(&records, &org)
                        .await
                        .map_err(|e| e.message)?;
                    outbox::release(&records, &org)
                        .await
                        .map_err(|e| e.message)?;
                }
                Ok(())
            },
        )]
    }

    fn ai_prompts(&self) -> Vec<portal_engine::ai::PromptDef> {
        library::prompts()
    }

    fn public_pages(self: Arc<Self>) -> Vec<portal_engine::links::PublicPage> {
        vec![preferences::public_page()]
    }
}

async fn call_event(records: &Records, ev: &Envelope) -> ApiResult<()> {
    let empty = Map::new();
    let values = ev.data["values"].as_object().unwrap_or(&empty);
    let Some((message, kind, level)) = traffic::call_event(values) else {
        return Ok(());
    };
    let id = ev.data["id"].as_str().unwrap_or_default();
    let delivery = format!("integrations.deliveries:{id}");
    let Some(call) = records
        .find_by_source(&ev.org_id, "calls", &delivery)
        .await?
    else {
        return Ok(());
    };
    // One line per status, however often the event is delivered.
    let status = rules::text(values, "status");
    let source = format!("{delivery}:{status}");
    if records
        .find_by_source(&ev.org_id, "call-events", &source)
        .await?
        .is_some()
    {
        return Ok(());
    }
    let line = json!({
        "message": message, "call": call.id, "kind": kind, "level": level, "provider": rules::text(values, "provider"),
        "data": Value::Object(values.clone()).to_string().chars().take(routes::BODY_MAX).collect::<String>(),
    });
    let line = line.as_object().cloned().unwrap_or_default();
    let actor = Actor::person("integrations@communications");
    records
        .create(&ev.org_id, "call-events", &line, Some(source), &actor)
        .await?;
    Ok(())
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Communications)))
}
