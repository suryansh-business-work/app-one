//! The one Leads section (Duncit's CRM leads, ported without its per-type lists): the lead model and its form
//! rules, the leads table (search, filters, sort, nearby), the lead form's routes, the forward-only status, the
//! lead stage and dynamic field settings, the "Recalculate scores" job and the lead MCP tools.

pub mod ai;
pub mod audience;
mod audience_routes;
pub mod broadcasts;
pub mod calls;
pub mod comms;
pub mod detail;
mod detail_mcp;
mod detail_routes;
#[cfg(test)]
mod detail_tests;
pub mod import;
pub mod insights;
pub mod mcp;
pub mod media;
pub mod model;
pub mod notes;
pub mod places;
pub mod reminders;
mod report_mcp;
#[cfg(test)]
mod report_tests;
pub mod reports;
mod routes;
pub mod service;
pub mod settings;
pub mod social;
pub mod surveys;
mod tab_mcp;
mod tab_routes;
#[cfg(test)]
mod tab_tests;
pub mod table;
#[cfg(test)]
mod tests;
pub mod web;
pub mod website;

use axum::Router;
use portal_engine::ai::PromptDef;
use portal_engine::http::AppState;
use portal_engine::jobs::{JobCtx, JobKind, Step};
use serde_json::{Map, json};

/// The job kind of "Recalculate scores" (every lead's quality score, 50 a step).
pub const RESCORE_JOB: &str = "lead-rescore";
const RESCORE_BATCH: usize = 50;

pub fn router() -> Router<AppState> {
    routes::router()
        .merge(detail_routes::router())
        .merge(tab_routes::router())
        .merge(reports::router())
        .merge(audience_routes::router())
        .merge(import::router())
}

pub fn jobs() -> Vec<JobKind> {
    let mut kinds = vec![JobKind::new(RESCORE_JOB, rescore_step)];
    kinds.extend(audience::jobs());
    kinds
}

pub fn ai_prompts() -> Vec<PromptDef> {
    let mut list = settings::prompts();
    list.extend(comms::prompts());
    list.extend(ai::prompts());
    list.extend(reports::prompts());
    list.extend(audience::prompts());
    list.extend(broadcasts::prompts());
    list.extend(import::prompts());
    list
}

/// Where the CRM's own emails go (a teammate tagged in a manual log): the broadcast outbox, which Communications
/// sends through the default email connection.
pub fn mail_outbox() -> portal_engine::mail::MailOutbox {
    portal_engine::mail::MailOutbox::new("broadcast-messages", "recipient", "subject", "body")
        .set("channel", "email")
        .set("status", "queued")
}

/// The throttled sender every broadcast message waits in.
pub fn senders() -> Vec<portal_engine::sender::SenderKind> {
    vec![broadcasts::sender_kind()]
}

/// The minute sweep of running broadcasts (done, auto-pause).
pub fn schedules() -> Vec<portal_engine::schedule::Schedule> {
    broadcasts::schedules()
}

/// Leads carry a map point (`geo`) for "Nearby".
pub fn geo_modules() -> Vec<String> {
    vec![service::MODULE.to_owned()]
}

async fn rescore_step(ctx: JobCtx) -> Result<Step, String> {
    let at = ctx.cursor.as_ref().and_then(|c| c.as_u64()).unwrap_or(0) as usize;
    let mut all = ctx
        .records
        .all(&ctx.org, service::MODULE, &Map::new())
        .await
        .map_err(|e| e.message)?;
    all.sort_by(|a, b| a.id.cmp(&b.id));
    let total = all.len();
    let actor = ctx.started_by.clone();
    let mut ok = 0u64;
    let mut failures = Vec::new();
    for l in all.iter().skip(at).take(RESCORE_BATCH) {
        if ctx.cancelled().await {
            break;
        }
        match crate::routes::auto_check(None, &ctx.records, &ctx.org, l, &actor).await {
            Ok(_) => ok += 1,
            Err(e) => failures.push((l.id.clone(), e.message)),
        }
    }
    let next = at + RESCORE_BATCH;
    let mut step = if next >= total {
        Step::done().result(json!({ "leads": total }))
    } else {
        Step::more(json!(next))
    };
    if at == 0 {
        step = step.total(total as u64);
    }
    step = step.succeeded(ok);
    for (id, message) in failures {
        step = step.failure(id, message);
    }
    Ok(step)
}
