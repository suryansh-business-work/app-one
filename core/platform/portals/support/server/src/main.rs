//! The Support portal (support.dashapp.cloud): tickets with their reply threads and response times, callback
//! requests, live chat, FAQs and the questions people ask, learnings and their insights, reported problems, mail
//! automation and alerts. The definition (`../portal.json`) holds the records; this crate adds the steps a plain
//! save cannot do (numbering, response times, status moves, threads, transcripts, alerts and the checks the pages
//! show), and finishes the tickets the website's contact form opens.

mod routes;
mod rules;
#[cfg(test)]
mod tests;

use portal_engine::events::Envelope;
use portal_engine::extension::{BoxFuture, Extension};
use portal_engine::records::Records;
use serde_json::Value;
use std::process::ExitCode;
use std::sync::Arc;

pub struct Support;

/// Who the extension's own writes are recorded as.
pub const SYSTEM: &str = "support@events";

/// A website message became a ticket through the reaction: number it, set its response time and put the message
/// in its thread.
async fn finish_website_ticket(records: &Records, ev: &Envelope) -> Result<(), String> {
    let Some(id) = ev.data.get("id").and_then(Value::as_str) else {
        return Ok(());
    };
    let source = format!("website.submissions:{id}");
    let Some(ticket) = records
        .find_by_source(&ev.org_id, "tickets", &source)
        .await
        .map_err(|e| e.message)?
    else {
        return Ok(());
    };
    if ticket.deleted_at.is_some() || rules::text(&ticket.values, "ticketNo").is_some() {
        return Ok(());
    }
    let v = &ticket.values;
    let first = routes::FirstMessage {
        author: rules::text(v, "customer")
            .or_else(|| rules::text(v, "email"))
            .unwrap_or_else(|| "Customer".into()),
        author_email: rules::text(v, "email").unwrap_or_default(),
        role: "customer",
        body: rules::text(v, "description").unwrap_or_default(),
        attachments: Value::Array(Vec::new()),
    };
    routes::start_ticket(records, &ev.org_id, ticket, Some(first), SYSTEM)
        .await
        .map(|_| ())
        .map_err(|e| e.message)
}

impl Extension for Support {
    fn on_event<'a>(
        &'a self,
        records: &'a Records,
        ev: &'a Envelope,
    ) -> BoxFuture<'a, Result<(), String>> {
        Box::pin(async move {
            if ev.kind == "website.submissions.created" {
                finish_website_ticket(records, ev).await?;
            }
            Ok(())
        })
    }

    fn routes(self: Arc<Self>) -> axum::Router<portal_engine::http::AppState> {
        routes::router(self)
    }
}

const DEFINITION: &str = include_str!("../../portal.json");

fn main() -> ExitCode {
    portal_engine::run_with(DEFINITION, Some(Arc::new(Support)))
}
