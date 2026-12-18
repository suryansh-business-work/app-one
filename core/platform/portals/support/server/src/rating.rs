//! The page a customer rates a closed ticket on (`/s/<token>`, no sign-in): 1 to 5 and a comment, once. The link is in
//! the email about the closed ticket; an agent can also copy one from the ticket.

use crate::routes::{field_error, live, number_of, person, rate, refuse};
use crate::rules::{self, number, text};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::post;
use axum::{Json, Router};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::links::{NewLink, PageCtx, PublicPage};
use portal_engine::records::{RecordView, Records};
use serde_json::{Value, json};
use std::time::Duration;

pub const KIND: &str = "ticket-rating";
/// How long a customer can take to rate.
const VALID: Duration = Duration::from_secs(30 * 86_400);
/// Who a rating from the page is written by when the ticket has no email.
const VISITOR: &str = "customer@support";

/// A new rating link for `ticket`.
pub async fn link(
    records: &Records,
    org: &str,
    ticket: &RecordView,
    by: &str,
) -> ApiResult<String> {
    let made = records
        .links()
        .create(
            org,
            NewLink::new(KIND, &ticket.id, by)
                .max_uses(1)
                .expires_in(VALID),
        )
        .await?;
    Ok(made.url.unwrap_or_default())
}

/// A rating link an agent copies: only while the ticket can still be rated.
pub async fn link_for(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<String> {
    let ticket = live(records, org, "tickets", id).await?;
    let status = text(&ticket.values, "status").unwrap_or_default();
    if !rules::is_done(&status) {
        return Err(refuse("Resolve the ticket before asking for a rating."));
    }
    if number(&ticket.values, "rating").is_some() {
        return Err(refuse("This ticket is already rated."));
    }
    link(records, org, &ticket, by).await
}

async fn show(ctx: PageCtx) -> ApiResult<Value> {
    let ticket = live(&ctx.records, &ctx.org, "tickets", &ctx.link.subject).await?;
    let v = &ticket.values;
    Ok(json!({
        "ticketNo": number_of(&ticket),
        "subject": text(v, "subject"),
        "rated": number(v, "rating").is_some(),
        "open": !rules::is_done(&text(v, "status").unwrap_or_default()),
    }))
}

async fn submit(ctx: PageCtx, body: Value) -> ApiResult<Value> {
    let rating = body["rating"]
        .as_f64()
        .ok_or_else(|| field_error("rating", "Rating must be 1-5"))?;
    let comment = body["comment"].as_str().unwrap_or_default();
    let ticket = live(&ctx.records, &ctx.org, "tickets", &ctx.link.subject).await?;
    let by = text(&ticket.values, "email").unwrap_or_else(|| VISITOR.into());
    rate(&ctx.records, &ctx.org, &ticket.id, rating, comment, &by).await?;
    Ok(json!({ "saved": true }))
}

pub fn page() -> PublicPage {
    PublicPage::new(KIND, show).on_submit(submit)
}

async fn link_route(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let (email, _) = person(&state, &headers, &org).await?;
    let url = link_for(&state.records, &org, &id, &email).await?;
    Ok(Json(json!({ "url": url })))
}

pub fn router() -> Router<AppState> {
    Router::new().route(
        "/o/{org}/support/tickets/{id}/rating-link",
        post(link_route),
    )
}
