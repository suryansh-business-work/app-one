//! The routes of the tracking rules, the history of the tracking settings and their file.

use crate::access::{Right, holder};
use crate::history::{self, ImportBody, Plan, What};
use crate::rules::{self, Rule, Subject};
use crate::store;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use portal_engine::error::ApiResult;
use portal_engine::http::AppState;
use portal_engine::records::Records;
use serde::Deserialize;
use serde_json::{Value, json};

/// What the right to the settings lets somebody do, for a refusal.
pub const CHANGE: &str = "changing how visits are tracked";

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/analytics/rules", get(list).post(create))
        .route("/o/{org}/analytics/rules/{id}", put(change).delete(delete))
        .route("/o/{org}/analytics/rules/effective", get(effective))
        .route("/o/{org}/analytics/settings/versions", get(versions))
        .route(
            "/o/{org}/analytics/settings/versions/{version}/restore",
            post(restore),
        )
        .route("/o/{org}/analytics/settings/reset", post(reset))
        .route("/o/{org}/analytics/settings/export", get(export))
        .route("/o/{org}/analytics/settings/import", post(import))
}

fn rules_json(p: &Plan) -> Value {
    let now = store::now();
    json!({ "rules": p.rules.iter().map(|r| r.shown(now)).collect::<Vec<_>>() })
}

pub async fn rules_of(records: &Records, org: &str) -> ApiResult<Value> {
    Ok(rules_json(&history::load(&records.db, org).await?))
}

/// Adds a rule, or changes the one of the same id.
pub async fn save_rule(records: &Records, org: &str, by: &str, rule: Rule) -> ApiResult<Value> {
    let before = history::load(&records.db, org).await?;
    let mut next = before.clone();
    let saved = rules::put(&mut next.rules, rule, by, store::now())?;
    let what = What {
        by,
        action: "rules",
        reason: &saved.reason,
    };
    history::commit(records, org, &before, next, &what).await?;
    Ok(saved.shown(store::now()))
}

pub async fn delete_rule(records: &Records, org: &str, by: &str, id: &str) -> ApiResult<Value> {
    let before = history::load(&records.db, org).await?;
    let mut next = before.clone();
    rules::take(&mut next.rules, id)?;
    let what = What {
        by,
        action: "rules",
        reason: "",
    };
    let after = history::commit(records, org, &before, next, &what).await?;
    Ok(rules_json(&after))
}

/// What would be stored of a subject now, and why.
pub async fn effective_of(records: &Records, org: &str, s: &Subject) -> ApiResult<Value> {
    let p = history::load(&records.db, org).await?;
    let v = rules::decide(&p.settings, &p.rules, s, store::now());
    Ok(json!({ "tracked": v.tracked, "percent": v.percent, "because": v.because }))
}

async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    Ok(Json(rules_of(&state.records, &org).await?))
}

async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(mut rule): Json<Rule>,
) -> ApiResult<Json<Value>> {
    let user = holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    rule.id = String::new();
    Ok(Json(
        save_rule(&state.records, &org, &user.email, rule).await?,
    ))
}

async fn change(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(mut rule): Json<Rule>,
) -> ApiResult<Json<Value>> {
    let user = holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    rule.id = id;
    Ok(Json(
        save_rule(&state.records, &org, &user.email, rule).await?,
    ))
}

async fn delete(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let user = holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    Ok(Json(
        delete_rule(&state.records, &org, &user.email, &id).await?,
    ))
}

async fn effective(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(s): Query<Subject>,
) -> ApiResult<Json<Value>> {
    holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    Ok(Json(effective_of(&state.records, &org, &s).await?))
}

async fn versions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    Ok(Json(history::versions(&state.records.db, &org).await?))
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct WhyBody {
    reason: String,
}

async fn restore(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, version)): Path<(String, i64)>,
    Json(b): Json<WhyBody>,
) -> ApiResult<Json<Value>> {
    let user = holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    let p = history::restore(&state.records, &org, &user.email, version, &b.reason).await?;
    Ok(Json(json!({ "version": p.version })))
}

async fn reset(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<WhyBody>,
) -> ApiResult<Json<Value>> {
    let user = holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    let p = history::reset(&state.records, &org, &user.email, &b.reason).await?;
    Ok(Json(json!({ "version": p.version })))
}

async fn export(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    Ok(Json(history::export(&state.records.db, &org).await?))
}

async fn import(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(b): Json<ImportBody>,
) -> ApiResult<Json<Value>> {
    let user = holder(&state, &headers, &org, Right::Settings, CHANGE).await?;
    Ok(Json(
        history::import(&state.records, &org, &user.email, b).await?,
    ))
}
