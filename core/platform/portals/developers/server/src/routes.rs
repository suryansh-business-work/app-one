//! The Developers API (under /api). Key management needs an organization owner or admin; `GET /api/v1/whoami` is
//! called with an API key instead of a sign-in, and every such call is written to the request log.

use crate::Developers;
use crate::keys::{self, check_expiry, check_name, check_scopes};
use crate::stats::{self, Row};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::auth::User;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Outcome, RecordView};
use portal_engine::tenancy::OrgAccess;
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

/// Where key hashes live: `{ _id: hash, org, key: <api-keys record id>, at }`. Never returned by any route.
pub const HASHES: &str = "_api_key_hashes";
const KEYS: &str = "api-keys";
const REQUESTS: &str = "api-requests";
const CLIENTS: &str = "api-clients";
/// The most request-log rows the figures read.
const STATS_ROWS: i64 = 50_000;

pub fn router(_ext: Arc<Developers>) -> Router<AppState> {
    Router::new()
        .route("/o/{org}/keys", post(create_key))
        .route("/o/{org}/keys/{id}/rotate", post(rotate_key))
        .route("/o/{org}/keys/{id}/revoke", post(revoke_key))
        .route("/o/{org}/requests/stats", get(request_stats))
        .route("/v1/whoami", get(whoami))
}

pub fn now() -> String {
    DateTime::now().try_to_rfc3339_string().unwrap_or_default()
}

pub fn today() -> String {
    now().chars().take(10).collect()
}

fn hashes(state: &AppState) -> mongodb::Collection<Document> {
    state.records.db.collection::<Document>(HASHES)
}

async fn manager(state: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<(User, OrgAccess)> {
    let (user, access) = state.org(headers, org).await?;
    if !(user.admin || matches!(access.role.as_str(), "owner" | "admin")) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can manage API keys.",
        ));
    }
    Ok((user, access))
}

fn changed_under_you() -> ApiError {
    ApiError::new(
        StatusCode::CONFLICT,
        "This key was changed a moment ago. Reload and try again.",
    )
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyBody {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub client: Option<String>,
    #[serde(default)]
    pub scopes: Option<Vec<String>>,
    #[serde(default)]
    pub expires_on: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

/// The record values of a new key from the form, or the field errors.
fn key_values(body: &KeyBody, today: &str) -> ApiResult<Map<String, Value>> {
    let mut errors = FieldErrors::new();
    let name = check_name(&body.name)
        .map_err(|e| errors.insert("name".into(), e))
        .ok();
    let scopes = check_scopes(body.scopes.as_deref())
        .map_err(|e| errors.insert("scopes".into(), e))
        .ok();
    let expires = check_expiry(body.expires_on.as_deref(), today)
        .map_err(|e| errors.insert("expiresOn".into(), e))
        .ok();
    if !errors.is_empty() {
        return Err(ApiError::invalid(errors));
    }
    let mut v = Map::new();
    v.insert("name".into(), json!(name));
    v.insert("scopes".into(), json!(scopes));
    v.insert("status".into(), json!("active"));
    if let Some(Some(d)) = expires {
        v.insert("expiresOn".into(), json!(d));
    }
    if let Some(c) = body
        .client
        .as_deref()
        .map(str::trim)
        .filter(|c| !c.is_empty())
    {
        v.insert("client".into(), json!(c));
    }
    if let Some(n) = body
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
    {
        v.insert("notes".into(), json!(n));
    }
    Ok(v)
}

/// Makes the key, its record and its stored hash. Answers the record and the raw key (shown once).
async fn issue(
    state: &AppState,
    org: &str,
    mut values: Map<String, Value>,
    actor: &Actor,
) -> ApiResult<(RecordView, String)> {
    let raw = keys::generate();
    values.insert("keyPrefix".into(), json!(keys::prefix(&raw)));
    let record = state
        .records
        .create(org, KEYS, &values, None, actor)
        .await?;
    let stored = hashes(state)
        .insert_one(
            doc! { "_id": keys::hash(&raw), "org": org, "key": &record.id, "at": DateTime::now() },
        )
        .await;
    if let Err(e) = stored {
        // No hash, no key: take the record away again rather than list a key that cannot work.
        let _ = state
            .records
            .set_deleted(org, KEYS, &record.id, true, None, actor)
            .await;
        return Err(ApiError::internal(&e));
    }
    Ok((record, raw))
}

async fn with_refs(state: &AppState, org: &str, record: RecordView) -> ApiResult<Value> {
    let module = state.records.module(KEYS)?;
    let mut list = [record];
    state.records.with_refs(org, module, &mut list).await?;
    Ok(list[0].json())
}

async fn create_key(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Json(body): Json<KeyBody>,
) -> ApiResult<Response> {
    let (user, _) = manager(&state, &headers, &org).await?;
    let values = key_values(&body, &today())?;
    let (record, secret) = issue(&state, &org, values, &Actor::person(&user.email)).await?;
    let key = with_refs(&state, &org, record).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "key": key, "secret": secret })),
    )
        .into_response())
}

/// A live (not deleted), active key of the organization.
async fn active_key(state: &AppState, org: &str, id: &str) -> ApiResult<RecordView> {
    state
        .records
        .get(org, KEYS, id)
        .await?
        .filter(|r| r.deleted_at.is_none())
        .filter(|r| r.values.get("status").and_then(Value::as_str) == Some("active"))
        .ok_or_else(|| ApiError::not_found("API key not found or already revoked"))
}

/// Marks the key revoked (now), optionally naming the key that replaced it, and forgets its hash.
async fn revoke(
    state: &AppState,
    org: &str,
    current: &RecordView,
    replaced_by: Option<&str>,
    actor: &Actor,
) -> ApiResult<RecordView> {
    let mut values = current.values.clone();
    values.insert("status".into(), json!("revoked"));
    values.insert("revokedAt".into(), json!(now()));
    if let Some(id) = replaced_by {
        values.insert("replacedBy".into(), json!(id));
    }
    let updated = match state
        .records
        .update(org, KEYS, &current.id, &values, current.version, actor)
        .await?
    {
        Outcome::Done(r) => r,
        Outcome::NotFound => {
            return Err(ApiError::not_found("API key not found or already revoked"));
        }
        Outcome::Conflict(_) => return Err(changed_under_you()),
    };
    hashes(state)
        .delete_many(doc! { "org": org, "key": &current.id })
        .await?;
    Ok(updated)
}

async fn revoke_key(
    State(state): State<AppState>,
    Path((org, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (user, _) = manager(&state, &headers, &org).await?;
    let current = active_key(&state, &org, &id).await?;
    let revoked = revoke(&state, &org, &current, None, &Actor::person(&user.email)).await?;
    Ok(Json(
        json!({ "key": with_refs(&state, &org, revoked).await? }),
    ))
}

/// A new key with the same name, client, scopes and expiry; the old one is revoked and points at the new one.
async fn rotate_key(
    State(state): State<AppState>,
    Path((org, id)): Path<(String, String)>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (user, _) = manager(&state, &headers, &org).await?;
    let actor = Actor::person(&user.email);
    let current = active_key(&state, &org, &id).await?;
    let mut values = Map::new();
    for k in ["name", "client", "scopes", "expiresOn"] {
        if let Some(v) = current.values.get(k).filter(|v| !v.is_null()) {
            values.insert(k.into(), v.clone());
        }
    }
    values.insert("status".into(), json!("active"));
    let old_prefix = current
        .values
        .get("keyPrefix")
        .and_then(Value::as_str)
        .unwrap_or("");
    values.insert("notes".into(), json!(format!("Rotated from {old_prefix}…")));
    if values
        .get("expiresOn")
        .and_then(Value::as_str)
        .is_some_and(|d| d < today().as_str())
    {
        // An expired key's replacement would be dead on arrival: it gets no expiry until someone sets one.
        values.remove("expiresOn");
    }
    let (fresh, secret) = issue(&state, &org, values, &actor).await?;
    let previous = match revoke(&state, &org, &current, Some(&fresh.id), &actor).await {
        Ok(p) => p,
        Err(e) => {
            // The old key still works: undo the new one so there are never two live keys from one rotation.
            hashes(&state)
                .delete_many(doc! { "org": &org, "key": &fresh.id })
                .await?;
            let _ = state
                .records
                .set_deleted(&org, KEYS, &fresh.id, true, None, &actor)
                .await;
            return Err(e);
        }
    };
    Ok(Json(json!({
        "key": with_refs(&state, &org, fresh).await?,
        "secret": secret,
        "previous": with_refs(&state, &org, previous).await?,
    })))
}

fn as_f64(v: Option<&Bson>) -> Option<f64> {
    match v {
        Some(Bson::Double(d)) => Some(*d),
        Some(Bson::Int32(i)) => Some(f64::from(*i)),
        #[allow(clippy::cast_precision_loss)]
        Some(Bson::Int64(i)) => Some(*i as f64),
        _ => None,
    }
}

/// The day a logged request happened: its `occurredAt`, else when it was stored.
fn day_of(d: &Document) -> String {
    let values = d.get_document("values").ok();
    values
        .and_then(|v| v.get_str("occurredAt").ok())
        .map(|s| s.chars().take(10).collect())
        .or_else(|| {
            d.get_datetime("createdAt")
                .ok()
                .and_then(|t| t.try_to_rfc3339_string().ok())
                .map(|s| s.chars().take(10).collect())
        })
        .unwrap_or_default()
}

async fn request_stats(
    State(state): State<AppState>,
    Path(org): Path<String>,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Json<stats::Stats>> {
    state.org(&headers, &org).await?;
    let days = q
        .get("days")
        .and_then(|d| d.parse::<i64>().ok())
        .unwrap_or(7)
        .clamp(1, 90);
    let today = today();
    let from = portal_engine::calendar::add_days(&today, -days);
    let since = DateTime::parse_rfc3339_str(format!("{from}T00:00:00Z"))
        .unwrap_or_else(|_| DateTime::now());
    let docs: Vec<Document> = state
            .records
            .coll(REQUESTS)
            .find(doc! { "orgId": &org, "deletedAt": Bson::Null, "$or": [
                { "createdAt": { "$gte": since } },
                { "values.occurredAt": { "$gte": format!("{from}T00:00:00Z") } },
            ] })
            .projection(doc! { "values.outcome": 1, "values.durationMs": 1, "values.occurredAt": 1, "createdAt": 1 })
            .limit(STATS_ROWS)
            .await?
            .try_collect()
            .await?;
    let rows: Vec<Row> = docs
        .iter()
        .map(|d| {
            let values = d.get_document("values").ok();
            Row {
                day: day_of(d),
                outcome: values
                    .and_then(|v| v.get_str("outcome").ok())
                    .unwrap_or("success")
                    .to_owned(),
                ms: values.and_then(|v| as_f64(v.get("durationMs"))),
            }
        })
        .collect();
    Ok(Json(stats::summarize(&rows, &today, days)))
}

fn client_ip(headers: &HeaderMap) -> String {
    let header = |n: &str| headers.get(n).and_then(|v| v.to_str().ok());
    header("x-forwarded-for")
        .and_then(|v| v.split(',').next())
        .or_else(|| header("x-real-ip"))
        .map(|s| s.trim().chars().take(64).collect())
        .unwrap_or_default()
}

/// One line in the request log.
struct Logged<'a> {
    org: &'a str,
    key: &'a RecordView,
    path: &'a str,
    status: StatusCode,
    started: Instant,
    error: Option<&'a str>,
    refused: bool,
}

async fn log_request(state: &AppState, headers: &HeaderMap, l: Logged<'_>) {
    let code = l.status.as_u16();
    let prefix = l
        .key
        .values
        .get("keyPrefix")
        .and_then(Value::as_str)
        .unwrap_or("");
    let outcome = if l.refused {
        "refused"
    } else {
        stats::outcome(code)
    };
    #[allow(clippy::cast_precision_loss)]
    let ms = (l.started.elapsed().as_secs_f64() * 1000.0 * 10.0).round() / 10.0;
    let mut v = Map::new();
    v.insert("summary".into(), json!(format!("GET {} {code}", l.path)));
    v.insert("method".into(), json!("get"));
    v.insert("path".into(), json!(l.path));
    v.insert("statusCode".into(), json!(code));
    v.insert("outcome".into(), json!(outcome));
    v.insert("durationMs".into(), json!(ms));
    v.insert("apiKey".into(), json!(l.key.id));
    v.insert("keyPrefix".into(), json!(prefix));
    v.insert("occurredAt".into(), json!(now()));
    let ip = client_ip(headers);
    if !ip.is_empty() {
        v.insert("ip".into(), json!(ip));
    }
    if let Some(ua) = headers.get("user-agent").and_then(|v| v.to_str().ok()) {
        v.insert(
            "userAgent".into(),
            json!(ua.chars().take(500).collect::<String>()),
        );
    }
    if let Some(e) = l.error {
        v.insert("error".into(), json!(e));
    }
    let actor = Actor::person(&format!("api-key:{prefix}"));
    // The log must never fail the call it describes.
    let _ = state
        .records
        .create(l.org, REQUESTS, &v, None, &actor)
        .await;
}

fn refused(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({ "error": message }))).into_response()
}

/// Who a key belongs to: the organization and the key's name and scopes. The way to check a key works.
async fn whoami(State(state): State<AppState>, headers: HeaderMap) -> ApiResult<Response> {
    const PATH: &str = "/api/v1/whoami";
    let started = Instant::now();
    let Some(raw) = keys::from_headers(&headers) else {
        return Ok(refused(
            StatusCode::UNAUTHORIZED,
            "Send your API key in the x-api-key header.",
        ));
    };
    let Some(found) = hashes(&state)
        .find_one(doc! { "_id": keys::hash(&raw) })
        .await?
    else {
        return Ok(refused(
            StatusCode::UNAUTHORIZED,
            "This API key is not valid.",
        ));
    };
    let org = found.get_str("org").unwrap_or_default().to_owned();
    let id = found.get_str("key").unwrap_or_default().to_owned();
    let Some(key) = state
        .records
        .get(&org, KEYS, &id)
        .await?
        .filter(|k| k.deleted_at.is_none())
    else {
        return Ok(refused(
            StatusCode::UNAUTHORIZED,
            "This API key is not valid.",
        ));
    };
    let log = |status: StatusCode, error: Option<&'static str>, refused: bool| Logged {
        org: &org,
        key: &key,
        path: PATH,
        status,
        started,
        error,
        refused,
    };
    if let Some(why) = keys::refusal(&key.values, &today()) {
        log_request(
            &state,
            &headers,
            log(StatusCode::UNAUTHORIZED, Some(why), true),
        )
        .await;
        return Ok(refused(StatusCode::UNAUTHORIZED, why));
    }
    let client = match key.values.get("client").and_then(Value::as_str) {
        Some(c) => state
            .records
            .get(&org, CLIENTS, c)
            .await?
            .filter(|r| r.deleted_at.is_none()),
        None => None,
    };
    if let Some(why) = keys::client_refusal(
        client
            .as_ref()
            .and_then(|c| c.values.get("status"))
            .and_then(Value::as_str),
    ) {
        log_request(
            &state,
            &headers,
            log(StatusCode::FORBIDDEN, Some(why), true),
        )
        .await;
        return Ok(refused(StatusCode::FORBIDDEN, why));
    }
    let per_minute = client
        .as_ref()
        .and_then(|c| c.values.get("rateLimit"))
        .and_then(Value::as_f64)
        .map_or(0, |n| {
            #[allow(clippy::cast_possible_truncation)]
            let n = n as i64;
            n
        });
    if per_minute > 0 {
        let minute_ago = DateTime::from_millis(DateTime::now().timestamp_millis() - 60_000);
        let recent = state
            .records
            .coll(REQUESTS)
            .count_documents(doc! { "orgId": &org, "values.apiKey": &key.id, "createdAt": { "$gte": minute_ago } })
            .await?;
        if keys::over_limit(recent, per_minute) {
            const WHY: &str = "Too many requests for this API client. Wait a minute and try again.";
            log_request(
                &state,
                &headers,
                log(StatusCode::TOO_MANY_REQUESTS, Some(WHY), true),
            )
            .await;
            return Ok(refused(StatusCode::TOO_MANY_REQUESTS, WHY));
        }
    }
    // When the key was last used: written straight onto the record, without a new version or an event per call.
    state
        .records
        .coll(KEYS)
        .update_one(
            doc! { "_id": &key.id, "orgId": &org },
            doc! { "$set": { "values.lastUsedAt": now() } },
        )
        .await?;
    let org_name = state
        .records
        .db
        .collection::<Document>(portal_engine::tenancy::ORGS)
        .find_one(doc! { "_id": &org })
        .await
        .ok()
        .flatten()
        .and_then(|d| d.get_str("name").ok().map(str::to_owned));
    log_request(&state, &headers, log(StatusCode::OK, None, false)).await;
    Ok(Json(json!({
        "organization": { "slug": org, "name": org_name },
        "key": {
            "id": key.id,
            "name": key.values.get("name"),
            "prefix": key.values.get("keyPrefix"),
            "scopes": key.values.get("scopes"),
            "expiresOn": key.values.get("expiresOn"),
            "client": client.as_ref().and_then(|c| c.values.get("name")),
        },
    }))
    .into_response())
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn the_form_becomes_record_values() {
        let body = KeyBody {
            name: " CI ".into(),
            client: Some("c1".into()),
            scopes: Some(vec!["write".into(), "read".into()]),
            expires_on: Some("2027-01-31".into()),
            notes: Some("  ".into()),
        };
        let v = key_values(&body, "2026-12-12").unwrap();
        assert_eq!(v["name"], "CI");
        assert_eq!(v["scopes"], json!(["write", "read"]));
        assert_eq!(v["status"], "active");
        assert_eq!(v["expiresOn"], "2027-01-31");
        assert_eq!(v["client"], "c1");
        assert!(!v.contains_key("notes"));
    }

    #[test]
    fn every_bad_field_is_reported_at_once() {
        let body = KeyBody {
            name: String::new(),
            scopes: Some(vec!["root".into()]),
            expires_on: Some("2020-01-01".into()),
            ..KeyBody::default()
        };
        let err = key_values(&body, "2026-12-12").unwrap_err();
        let fields = &err.extra.unwrap().1;
        assert_eq!(fields["name"], "Key name is required");
        assert_eq!(fields["scopes"], "Unknown scope: root");
        assert_eq!(fields["expiresOn"], "Pick today or a later day.");
    }

    #[test]
    fn the_caller_ip_is_the_first_forwarded_address() {
        let mut h = HeaderMap::new();
        assert_eq!(client_ip(&h), "");
        h.insert("x-real-ip", "10.0.0.9".parse().unwrap());
        assert_eq!(client_ip(&h), "10.0.0.9");
        h.insert("x-forwarded-for", "203.0.113.7, 10.0.0.1".parse().unwrap());
        assert_eq!(client_ip(&h), "203.0.113.7");
    }
}
