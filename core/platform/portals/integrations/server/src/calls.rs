//! The request log: every call made to a provider for a connection, with its answer and time. Never a header, a body
//! or an address' query, and nothing in the path that could be a key or a phone number. Kept for two weeks.

use crate::Integrations;
use crate::http::{Call, traced};
use crate::routes::manager;
use crate::store::{self, Conn};
use crate::webhooks::{expires, expiry};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Extension, Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, Document, doc};
use mongodb::{Database, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;

const LOG: &str = "_calls";
const DAYS: u64 = 14;

pub fn routes(ext: Arc<Integrations>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/calls", get(list))
        .layer(Extension(ext))
}

pub async fn init(db: &Database) -> mongodb::error::Result<()> {
    expires(db, LOG).await?;
    db.collection::<Document>(LOG)
        .create_index(
            IndexModel::builder()
                .keys(doc! { "org": 1, "connection": 1, "at": -1 })
                .build(),
        )
        .await?;
    Ok(())
}

/// The path without keys: Telegram and Slack have theirs in it, others a phone number.
fn clean(conn: &Conn, path: &str) -> String {
    let mut path = path.to_owned();
    for v in conn.secrets.values().filter_map(Value::as_str) {
        if v.len() > 3 {
            path = path.replace(v, "•••");
        }
    }
    let parts: Vec<String> = path
        .split('/')
        .map(|p| {
            let digits = p.chars().filter(char::is_ascii_digit).count();
            // Account and message ids help to find a problem, long random words do not.
            if p.chars().count() > 40 || p.contains('%') || (digits >= 10 && p.starts_with('+')) {
                "•••".to_owned()
            } else {
                p.to_owned()
            }
        })
        .collect();
    parts.join("/")
}

async fn keep(records: &Records, conn: &Conn, purpose: &str, calls: &[Call]) {
    if calls.is_empty() {
        return;
    }
    let rows = calls.iter().map(|c| {
        let mut reason = c.error.clone().unwrap_or_default();
        for v in conn.secrets.values().filter_map(Value::as_str) {
            if v.len() > 3 {
                reason = reason.replace(v, "•••");
            }
        }
        doc! {
            "_id": uuid::Uuid::new_v4().simple().to_string(), "org": &conn.org, "connection": &conn.id,
            "provider": &conn.provider.id, "purpose": purpose, "method": &c.method, "host": &c.host,
            "path": clean(conn, &c.path), "status": c.status.map(i32::from),
            "millis": i64::try_from(c.millis).unwrap_or(i64::MAX), "error": reason,
            "ok": c.status.is_some_and(|s| s < 400) && !c.busy,
            "at": store::now(), "expireAt": expiry(Duration::from_secs(DAYS * 86_400)),
        }
    });
    // The log helps people; it never stops what they do.
    if let Err(e) = records
        .db
        .collection::<Document>(LOG)
        .insert_many(rows)
        .await
    {
        tracing::warn!(org = %conn.org, error = %e, "writing the request log failed");
    }
}

/// Runs `f` and logs what it called, for callers that also want to see the calls.
pub async fn watched<F: Future>(
    records: &Records,
    conn: &Conn,
    purpose: &str,
    f: F,
) -> (F::Output, Vec<Call>) {
    let (out, calls) = traced(f).await;
    keep(records, conn, purpose, &calls).await;
    (out, calls)
}

/// Runs `f` and logs what it called.
pub async fn logged<F: Future>(records: &Records, conn: &Conn, purpose: &str, f: F) -> F::Output {
    watched(records, conn, purpose, f).await.0
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct CallsQuery {
    pub connection: String,
    /// Only calls that went wrong.
    pub failed: bool,
    pub limit: i64,
}

pub async fn rows(records: &Records, org: &str, q: &CallsQuery) -> ApiResult<Vec<Value>> {
    let mut filter = doc! { "org": org };
    if !q.connection.is_empty() {
        filter.insert("connection", &q.connection);
    }
    if q.failed {
        filter.insert("ok", false);
    }
    let limit = if q.limit <= 0 { 50 } else { q.limit.min(200) };
    let found: Vec<Document> = records
        .db
        .collection::<Document>(LOG)
        .find(filter)
        .sort(doc! { "at": -1, "_id": -1 })
        .limit(limit)
        .await?
        .try_collect()
        .await?;
    Ok(found
        .iter()
        .map(|d| {
            let s = |k: &str| d.get_str(k).unwrap_or_default();
            json!({
                "id": s("_id"), "connection": s("connection"), "provider": s("provider"), "purpose": s("purpose"),
                "method": s("method"), "host": s("host"), "path": s("path"), "error": s("error"),
                "status": match d.get("status") { Some(Bson::Int32(n)) => json!(n), _ => Value::Null },
                "millis": d.get_i64("millis").unwrap_or(0), "ok": d.get_bool("ok").unwrap_or(false),
                "at": d.get_datetime("at").ok().map(|t| t.timestamp_millis()),
            })
        })
        .collect())
}

async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<CallsQuery>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    Ok(Json(
        json!({ "calls": rows(&state.records, &org, &q).await? }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mock_tests::conn;

    #[test]
    fn keeps_no_keys_in_a_path() {
        let c = conn("telegram", json!({}), json!({ "bot_token": "12:abc" }));
        assert_eq!(clean(&c, "/bot12:abc/sendMessage"), "/bot•••/sendMessage");
        assert_eq!(
            clean(&c, &format!("/hooks/{}/+919876543210/AC1", "x".repeat(41))),
            "/hooks/•••/•••/AC1"
        );
    }
}
