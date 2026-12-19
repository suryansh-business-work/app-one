//! The models an AI connection can use, read live from its provider, with what the provider says of each: how much it
//! reads at once, what it costs, and when it is switched off. A model that ends soon or is dear says so before it is
//! chosen.

use crate::Integrations;
use crate::ai;
use crate::ai_catalogue::{judge, known, limits, price_list};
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

/// The day in "2027-01-15T12:00:00Z" or "2027-01-15", when it is one.
pub fn date_of(text: &str) -> Option<String> {
    let day: String = text.chars().take(10).collect();
    DateTime::parse_rfc3339_str(format!("{day}T00:00:00Z"))
        .ok()
        .map(|_| day)
}

pub fn routes(ext: Arc<Integrations>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/connections/{id}/models", get(list_route))
        .route("/o/{org}/connections/{id}/model", put(choose_route))
        .layer(Extension(ext))
}

/// One model in one shape. Providers leave out what they do not tell.
fn model(v: &Value) -> Option<Value> {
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
    let ends = any(&["deprecation", "expiration_date", "deprecation_date"])
        .and_then(|d| date_of(&value_str(d)));
    Some(
        json!({ "id": id, "name": name, "reads": reads, "input": price("prompt"), "output": price("completion"),
        "ends": ends }),
    )
}

/// Every model the connection's key can use, by id.
pub async fn fetch(ctx: &Ctx, conn: &Conn) -> Result<Vec<Value>, String> {
    let mut all: Vec<Value> = ai::models(ctx, conn)
        .await?
        .iter()
        .filter_map(model)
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
    let mut all = logged(&state.records, &conn, "models", fetch(&ext.ctx, &conn))
        .await
        .map_err(|e| ApiError::bad_request(truncate(&e, 300)))?;
    let (l, prices) = (
        limits(&state.records.db, org).await?,
        price_list(&ext.ctx, &state.records.db).await,
    );
    for m in &mut all {
        let more = known(&prices, &conn.provider.id, &value_str(&m["id"])).clone();
        for k in ["reads", "input", "output", "ends"] {
            if m[k].is_null() {
                m[k] = more[k].clone();
            }
        }
        let ends = value_str(&m["ends"]);
        m["warning"] = json!(judge(&ends, m["input"].as_f64(), m["output"].as_f64(), &l).2);
    }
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
        let m = |v: Value| model(&v).unwrap();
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
        assert_eq!(router["name"], "A: B");
        let soon = m(json!({ "id": "m", "deprecation": "2027-01-15T12:00:00Z" }));
        assert_eq!(soon["ends"], "2027-01-15");
        let never = m(json!({ "id": "m", "expiration_date": "some day" }));
        assert_eq!(never["ends"], Value::Null);
        let later =
            m(json!({ "id": "m", "deprecation": "2028-01-15", "pricing": { "completion": "-1" } }));
        assert_eq!(
            (&later["ends"], &later["output"]),
            (&json!("2028-01-15"), &Value::Null)
        );
        let bare = m(json!({ "id": "gpt", "object": "model", "deprecation": null }));
        assert_eq!(
            (&bare["name"], &bare["ends"]),
            (&json!("gpt"), &Value::Null)
        );
        assert_eq!(model(&json!({ "object": "model" })), None);
    }
}
