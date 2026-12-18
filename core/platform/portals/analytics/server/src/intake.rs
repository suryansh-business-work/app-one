//! `POST /api/analytics/ingest`: the one address anyone may call. The key names the source, nothing else does: no
//! cookie is read, a website's key works only from its own domain, and a visitor who asked not to be tracked is not.

use crate::ingest;
use crate::routes::{KEY_PREFIX, hash_key};
use crate::settings;
use crate::store::{self, KEYS};
use crate::visit;
use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use mongodb::bson::{Bson, DateTime, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::ratelimit::{Limit, client_ip};
use serde_json::{Value, json};

/// The header an ingestion key travels in.
pub const KEY_HEADER: &str = "x-analytics-key";

/// Requests with any key, per client address and over all of them: what guessing keys can cost the database.
const KNOCK_LIMIT: Limit = Limit::per_minute(600, 60_000);
/// Batches per client address (an office shares one) and per organization.
const INGEST_LIMIT: Limit = Limit::per_minute(600, 12_000);

fn header<'a>(headers: &'a HeaderMap, name: &str) -> &'a str {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .trim()
}

fn refused() -> ApiError {
    ApiError::new(
        StatusCode::UNAUTHORIZED,
        "This ingestion key is not valid, or was revoked.",
    )
}

/// Whether the visitor's browser asks sites not to track them.
fn asks_not_to_be_tracked(headers: &HeaderMap) -> bool {
    header(headers, "dnt") == "1" || header(headers, "sec-gpc") == "1"
}

fn answer(accepted: usize, duplicates: usize, dropped: usize) -> Response {
    let body = json!({ "accepted": accepted, "duplicates": duplicates, "dropped": dropped });
    (StatusCode::ACCEPTED, Json(body)).into_response()
}

pub async fn ingest_batch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult<Response> {
    let db = &state.records.db;
    let ip = client_ip(&headers);
    state
        .limiter
        .check("analytics-knock", ip.as_deref(), "", KNOCK_LIMIT)?;
    let key = header(&headers, KEY_HEADER);
    if !key.starts_with(KEY_PREFIX) {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Send an ingestion key in the x-analytics-key header.",
        ));
    }
    let found = store::coll(db, KEYS)
        .find_one(doc! { "hash": hash_key(key), "revokedAt": Bson::Null })
        .await?
        .ok_or_else(refused)?;
    let (Ok(org), Ok(source)) = (found.get_str("orgId"), found.get_str("sourceId")) else {
        return Err(refused());
    };
    state
        .limiter
        .check("analytics-ingest", ip.as_deref(), org, INGEST_LIMIT)?;
    let live = state
        .records
        .get(org, "sources", source)
        .await?
        .filter(|s| s.deleted_at.is_none())
        .ok_or_else(|| ApiError::forbidden("The source of this key was deleted."))?;
    let told = |k: &str| {
        live.values
            .get(k)
            .and_then(Value::as_str)
            .unwrap_or_default()
    };
    if told("status") == "paused" {
        return Err(ApiError::forbidden(
            "This source is paused: its events are not taken.",
        ));
    }
    // A browser names the site it is on. The key is in that site's page for anyone to copy, so it works nowhere else.
    let origin = header(&headers, "origin");
    let domain = if matches!(told("kind"), "website" | "web-app") {
        visit::domain_of(told("domain"))
    } else {
        String::new()
    };
    let site = visit::host_of(origin);
    if !origin.is_empty() && !domain.is_empty() && !visit::within(&site, &domain) {
        return Err(ApiError::forbidden(format!(
            "This key is for {domain}: events from another website are not taken."
        )));
    }

    let batch = ingest::parse_batch(&body).map_err(ApiError::invalid)?;
    let sent = batch.events.len();
    let rules = settings::load(db, org).await?;
    if !rules.collecting || asks_not_to_be_tracked(&headers) {
        return Ok(answer(0, 0, sent));
    }
    let agent = header(&headers, "user-agent");
    let robot = visit::is_robot(agent);
    let mut docs = ingest::documents(&batch, store::now());
    docs.retain(|e| {
        !(robot && matches!(e.platform.as_str(), "web" | "mweb")) && rules.takes(org, e)
    });
    let fresh = store::store_events(db, org, source, &docs).await?;
    let from = visit::read(batch.context.as_ref(), agent, &site);
    store::roll_up(db, org, source, &ingest::session_deltas(&fresh), &from).await?;
    store::coll(db, KEYS)
        .update_one(
            doc! { "_id": found.get_str("_id").unwrap_or_default() },
            doc! { "$set": { "lastUsedAt": DateTime::now() } },
        )
        .await?;
    Ok(answer(
        fresh.len(),
        docs.len() - fresh.len(),
        sent - docs.len(),
    ))
}
