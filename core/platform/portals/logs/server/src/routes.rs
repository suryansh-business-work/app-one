//! The Logs API (under /api): the Monitoring page's figures for any member, and importing a logs file for owners and
//! admins.

use crate::Logs;
use crate::import;
use crate::monitor::{self, Blocked, Event, Input, Log, Message, Payment, Rule};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::calendar::add_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::Actor;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::Arc;

/// The most rows of one module the figures read.
const ROWS: i64 = 20_000;

pub fn router(_ext: Arc<Logs>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/monitoring", get(monitoring))
        .route("/o/{org}/telemetry/import", post(import_logs))
}

pub fn today() -> String {
    DateTime::now()
        .try_to_rfc3339_string()
        .unwrap_or_default()
        .chars()
        .take(10)
        .collect()
}

fn text(values: Option<&Document>, key: &str) -> String {
    values
        .and_then(|v| v.get_str(key).ok())
        .unwrap_or_default()
        .to_owned()
}

fn number(values: Option<&Document>, key: &str) -> f64 {
    match values.and_then(|v| v.get(key)) {
        Some(Bson::Double(d)) => *d,
        Some(Bson::Int32(i)) => f64::from(*i),
        #[allow(clippy::cast_precision_loss)]
        Some(Bson::Int64(i)) => *i as f64,
        _ => 0.0,
    }
}

/// When a row happened: its own time field, else when it was stored (RFC 3339).
fn when(d: &Document, field: &str) -> String {
    let own = text(d.get_document("values").ok(), field);
    if own.is_empty() {
        d.get_datetime("createdAt")
            .ok()
            .and_then(|t| t.try_to_rfc3339_string().ok())
            .unwrap_or_default()
    } else {
        own
    }
}

fn day(at: &str) -> String {
    at.chars().take(10).collect()
}

/// Live rows of `module` stored, or that happened (`field`), on or after `from`.
async fn rows(
    state: &AppState,
    org: &str,
    module: &str,
    field: &str,
    from: &str,
) -> ApiResult<Vec<Document>> {
    let since = DateTime::parse_rfc3339_str(format!("{from}T00:00:00Z"))
        .map_err(|e| ApiError::internal(&e))?;
    Ok(state
        .records
        .coll(module)
        .find(doc! { "orgId": org, "deletedAt": Bson::Null, "$or": [
            { "createdAt": { "$gte": since } },
            { format!("values.{field}"): { "$gte": format!("{from}T00:00:00Z") } },
        ] })
        .sort(doc! { "createdAt": -1 })
        .limit(ROWS)
        .await?
        .try_collect()
        .await?)
}

async fn load(state: &AppState, org: &str, from: &str) -> ApiResult<Input> {
    let logs = rows(state, org, "telemetry", "occurredAt", from)
        .await?
        .iter()
        .map(|d| {
            let v = d.get_document("values").ok();
            let at = when(d, "occurredAt");
            Log {
                id: d.get_str("_id").unwrap_or_default().to_owned(),
                day: day(&at),
                when: at,
                level: text(v, "level"),
                environment: text(v, "environment"),
                summary: text(v, "summary"),
                error_name: text(v, "errorName"),
                page: text(v, "page"),
            }
        })
        .collect();
    let messages = rows(state, org, "message-logs", "sentAt", from)
        .await?
        .iter()
        .map(|d| {
            let v = d.get_document("values").ok();
            Message {
                day: day(&when(d, "sentAt")),
                channel: text(v, "channel"),
                status: text(v, "status"),
            }
        })
        .collect();
    let payments = rows(state, org, "payment-logs", "occurredAt", from)
        .await?
        .iter()
        .map(|d| {
            let v = d.get_document("values").ok();
            Payment {
                day: day(&when(d, "occurredAt")),
                status: text(v, "status"),
                amount: number(v, "amount"),
            }
        })
        .collect();
    let blocked = rows(state, org, "blocked-requests", "occurredAt", from)
        .await?
        .iter()
        .map(|d| {
            let v = d.get_document("values").ok();
            Blocked {
                day: day(&when(d, "occurredAt")),
                mode: text(v, "mode"),
                rule: text(v, "rule"),
            }
        })
        .collect();
    let since = DateTime::parse_rfc3339_str(format!("{from}T00:00:00Z"))
        .map_err(|e| ApiError::internal(&e))?;
    let events: Vec<Document> = state
        .records
        .db
        .collection::<Document>(portal_engine::events::AUDIT)
        .find(doc! { "orgId": org, "occurredAt": { "$gte": since } })
        .projection(doc! { "type": 1, "source": 1, "occurredAt": 1 })
        .limit(ROWS)
        .await?
        .try_collect()
        .await?;
    let events = events
        .iter()
        .map(|d| Event {
            day: d
                .get_datetime("occurredAt")
                .ok()
                .and_then(|t| t.try_to_rfc3339_string().ok())
                .map(|s| day(&s))
                .unwrap_or_default(),
            kind: d.get_str("type").unwrap_or_default().to_owned(),
            source: d.get_str("source").unwrap_or_default().to_owned(),
        })
        .collect();
    let rules = state
        .records
        .all(org, "alert-rules", &Map::new())
        .await?
        .into_iter()
        .map(|r| {
            let s = |k: &str| {
                r.values
                    .get(k)
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned()
            };
            Rule {
                id: r.id.clone(),
                name: s("name"),
                pattern: s("pattern"),
                severity: s("severity"),
                enabled: r
                    .values
                    .get("enabled")
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            }
        })
        .collect();
    Ok(Input {
        logs,
        messages,
        payments,
        blocked,
        events,
        rules,
    })
}

async fn monitoring(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<monitor::Monitoring>> {
    state.org(&headers, &org).await?;
    let days = q
        .get("days")
        .and_then(|d| d.parse::<i64>().ok())
        .unwrap_or(7)
        .clamp(1, 90);
    let today = q
        .get("today")
        .filter(|d| portal_engine::values::is_date(d))
        .cloned()
        .unwrap_or_else(today);
    // Twice the window: the errors of the window before are the comparison.
    let from = add_days(&today, 1 - 2 * days);
    let input = load(&state, &org, &from).await?;
    Ok(Json(monitor::summarize(&input, &today, days)))
}

async fn import_logs(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Json(file): Json<Value>,
) -> ApiResult<Json<Value>> {
    let (user, access) = state.org(&headers, &org).await?;
    if !(user.admin || matches!(access.role.as_str(), "owner" | "admin")) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can import logs.",
        ));
    }
    let logs = import::parse(&file)
        .map_err(|m| ApiError::new(axum::http::StatusCode::UNPROCESSABLE_ENTITY, m))?;
    let actor = Actor::person(&user.email);
    let (mut created, mut skipped) = (0_u64, 0_u64);
    for values in logs {
        if let Some(id) = values.get("logId").and_then(Value::as_str) {
            let known = state
                .records
                .coll("telemetry")
                .count_documents(doc! { "orgId": &org, "values.logId": id })
                .await?;
            if known > 0 {
                skipped += 1;
                continue;
            }
        }
        state
            .records
            .create(&org, "telemetry", &values, None, &actor)
            .await?;
        created += 1;
    }
    Ok(Json(json!({ "created": created, "skipped": skipped })))
}
