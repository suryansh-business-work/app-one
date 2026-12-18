//! The models an AI connection can use, read live from its provider, with what the provider says of each: how much it
//! reads at once, what it costs, and when it is switched off. A model that ends soon or is dear says so before it is
//! chosen.

use crate::Integrations;
use crate::ai;
use crate::calls::logged;
use crate::health::{TESTING, testing};
use crate::http::{Ctx, truncate};
use crate::oauth::value_str;
use crate::providers::Category;
use crate::routes::{Ext, find, manager};
use crate::store::{self, Conn};
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::routing::{get, put};
use axum::{Extension, Json, Router};
use mongodb::bson::{DateTime, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

/// Dollars for a million tokens of answer from which a model counts as dear.
const DEAR: f64 = 25.0;
/// Warn this long before a model is switched off.
const SOON_DAYS: i64 = 90;

pub fn routes(ext: Arc<Integrations>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/connections/{id}/models", get(list_route))
        .route("/o/{org}/connections/{id}/model", put(choose_route))
        .layer(Extension(ext))
}

/// One model in one shape. Providers leave out what they do not tell.
fn model(v: &Value, now: i64) -> Option<Value> {
    let id = value_str(&v["id"]);
    let id = if id.is_empty() {
        // Gemini: "models/gemini-3".
        value_str(&v["name"])
            .trim_start_matches("models/")
            .to_owned()
    } else {
        id
    };
    if id.is_empty() {
        return None;
    }
    let any = |keys: &[&str]| keys.iter().map(|k| &v[*k]).find(|x| !x.is_null());
    let name = any(&["display_name", "displayName"])
        .or_else(|| any(&["name"]).filter(|_| !v["id"].is_null()))
        .map(value_str)
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| id.clone());
    let reads = any(&[
        "context_length",
        "context_window",
        "max_context_length",
        "max_input_tokens",
        "inputTokenLimit",
    ])
    .and_then(Value::as_u64);
    // OpenRouter tells dollars for one token, as text.
    let price = |k: &str| {
        let one: f64 = value_str(&v["pricing"][k]).parse().ok()?;
        (one >= 0.0).then(|| (one * 1e6 * 1e4).round() / 1e4)
    };
    let (input, output) = (price("prompt"), price("completion"));
    let ends: String = any(&["deprecation", "expiration_date", "deprecation_date"])
        .map(value_str)
        .unwrap_or_default()
        .chars()
        .take(10)
        .collect();
    let left = DateTime::parse_rfc3339_str(format!("{ends}T00:00:00Z"))
        .ok()
        .map(|t| (t.timestamp_millis() - now).div_euclid(86_400_000));
    let warning = match (left, output) {
        (Some(d), _) if d < 0 => format!("Switched off since {ends}."),
        (Some(d), _) if d <= SOON_DAYS => format!("Will be switched off on {ends}."),
        (_, Some(p)) if p >= DEAR => {
            format!("Dear: ${p:.0} for a million tokens of answer.")
        }
        _ => String::new(),
    };
    let ends = left.map(|_| ends);
    Some(
        json!({ "id": id, "name": name, "reads": reads, "input": input, "output": output, "ends": ends,
        "warning": warning }),
    )
}

/// Every model the connection's key can use, by id.
pub async fn fetch(ctx: &Ctx, conn: &Conn) -> Result<Vec<Value>, String> {
    let now = DateTime::now().timestamp_millis();
    let mut all: Vec<Value> = ai::models(ctx, conn)
        .await?
        .iter()
        .filter_map(|v| model(v, now))
        .collect();
    all.sort_by_key(|m| value_str(&m["id"]));
    all.dedup_by(|a, b| a["id"] == b["id"]);
    Ok(all)
}

async fn opened(state: &AppState, ext: &Integrations, org: &str, id: &str) -> ApiResult<Conn> {
    let d = find(state, org, id).await?;
    let conn = store::open(&ext.vault, &d).map_err(ApiError::bad_request)?;
    if conn.provider.category != Category::Ai {
        return Err(ApiError::bad_request("This is not an AI connection."));
    }
    Ok(conn)
}

/// The list, the model in use, and whether the provider still has it.
pub async fn list(ext: &Integrations, state: &AppState, org: &str, id: &str) -> ApiResult<Value> {
    let conn = opened(state, ext, org, id).await?;
    let all = logged(&state.records, &conn, "models", fetch(&ext.ctx, &conn))
        .await
        .map_err(|e| ApiError::bad_request(truncate(&e, 300)))?;
    let current = conn.cfg("model");
    let known = all.iter().any(|m| m["id"] == json!(current));
    Ok(json!({ "models": all, "current": current, "known": known }))
}

/// Questions that name no model go to this one from now on.
pub async fn choose(
    ext: &Integrations,
    state: &AppState,
    org: &str,
    id: &str,
    model: &str,
) -> ApiResult<()> {
    let conn = opened(state, ext, org, id).await?;
    let model = model.trim();
    if model.is_empty() || model.len() > 200 || model.contains(char::is_whitespace) {
        return Err(ApiError::bad_request("Choose a model."));
    }
    store::coll(&state.records.db)
        .update_one(
            doc! { "_id": &conn.id, "org": org },
            doc! { "$set": { "config.model": model, "updatedAt": store::now() }, "$inc": { "version": 1_i64 } },
        )
        .await?;
    Ok(())
}

async fn list_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    testing(&state, &headers, &org, TESTING)?;
    Ok(Json(list(&ext, &state, &org, &id).await?))
}

#[derive(Deserialize)]
struct ModelBody {
    model: String,
}

async fn choose_route(
    State(state): State<AppState>,
    Extension(ext): Ext,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(b): Json<ModelBody>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    choose(&ext, &state, &org, &id, &b.model).await?;
    let d = find(&state, &org, &id).await?;
    Ok(Json(store::view(&ext.vault, &d)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_each_provider_tells() {
        let now = DateTime::parse_rfc3339_str("2026-12-01T00:00:00Z")
            .unwrap()
            .timestamp_millis();
        let m = |v: Value| model(&v, now).unwrap();
        let gemini =
            m(json!({ "name": "models/g-3", "displayName": "G 3", "inputTokenLimit": 1000 }));
        assert_eq!(
            (&gemini["id"], &gemini["name"]),
            (&json!("g-3"), &json!("G 3"))
        );
        assert_eq!(
            (&gemini["reads"], &gemini["input"]),
            (&json!(1000), &Value::Null)
        );
        let router = m(json!({ "id": "a/b", "name": "A: B", "context_length": 200,
            "pricing": { "prompt": "0.000015", "completion": "0.000075" } }));
        assert_eq!(
            (&router["input"], &router["output"]),
            (&json!(15.0), &json!(75.0))
        );
        assert_eq!(
            router["warning"],
            "Dear: $75 for a million tokens of answer."
        );
        assert_eq!(router["name"], "A: B");
        let soon = m(json!({ "id": "m", "deprecation": "2027-01-15T12:00:00Z" }));
        assert_eq!(soon["warning"], "Will be switched off on 2027-01-15.");
        let gone = m(json!({ "id": "m", "expiration_date": "2026-11-30" }));
        assert_eq!(gone["warning"], "Switched off since 2026-11-30.");
        let later =
            m(json!({ "id": "m", "deprecation": "2028-01-15", "pricing": { "completion": "-1" } }));
        assert_eq!(
            (&later["warning"], &later["ends"], &later["output"]),
            (&json!(""), &json!("2028-01-15"), &Value::Null)
        );
        let bare = m(json!({ "id": "gpt", "object": "model", "deprecation": null }));
        assert_eq!(
            (&bare["name"], &bare["ends"]),
            (&json!("gpt"), &Value::Null)
        );
        assert_eq!(model(&json!({ "object": "model" }), now), None);
    }
}
