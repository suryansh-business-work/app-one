//! The Analytics API (under /api, behind the engine's write guard).
//!
//! `POST /api/analytics/ingest` takes events from an organization's own apps and servers, signed with an ingestion
//! key. Everything else is read by the portal's pages: the product views (computed from stored events and sessions),
//! the business dashboards, ingestion keys, alert checks and the mail schedule.

use crate::alerts;
use crate::boards;
use crate::ingest::{self, PLATFORMS};
use crate::mails::{self, Schedule};
use crate::period::{self, PeriodQuery, Window, day_key, iso};
use crate::product::{self, Ev};
use crate::store::{self, EVENTS, KEYS, Narrow, SESSIONS};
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
use portal_engine::tenancy::OrgAccess;
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

/// The header an ingestion key travels in.
pub const KEY_HEADER: &str = "x-analytics-key";
const KEY_PREFIX: &str = "pak_";

/// Ingestion, called by browsers and apps on the organization's own sites: exempt from the write guard, with CORS
/// (the engine's `Extension::public_routes`), because the key in `x-analytics-key` is what authenticates it.
pub fn public_router() -> Router<AppState> {
    Router::new().route("/analytics/ingest", post(ingest_batch))
}

/// Ingestion limits per client address and per organization (per minute).
const INGEST_LIMIT: portal_engine::ratelimit::Limit =
    portal_engine::ratelimit::Limit::per_minute(120, 3000);

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/analytics/keys", get(keys).post(create_key))
        .route("/o/{org}/analytics/keys/{id}/revoke", post(revoke_key))
        .route("/o/{org}/analytics/product", get(product_overview))
        .route("/o/{org}/analytics/events", get(events))
        .route("/o/{org}/analytics/sessions", get(sessions))
        .route("/o/{org}/analytics/sessions/{id}", get(session))
        .route("/o/{org}/analytics/screens", get(screens))
        .route("/o/{org}/analytics/elements", get(elements))
        .route("/o/{org}/analytics/funnel", post(funnel))
        .route("/o/{org}/analytics/retention", get(retention))
        .route("/o/{org}/analytics/time-spent", get(time_spent))
        .route("/o/{org}/analytics/users", get(users))
        .route("/o/{org}/analytics/users/{actor}", get(user_profile))
        .route("/o/{org}/analytics/board/{area}", get(board))
        .route("/o/{org}/analytics/alerts/state", get(alert_state))
        .route("/o/{org}/analytics/alerts/{id}/check", post(check_alert))
        .route(
            "/o/{org}/analytics/mail-settings",
            get(mail_settings).put(save_mail_settings),
        )
        .route("/o/{org}/analytics/mail-state", get(mail_state))
        .route(
            "/o/{org}/analytics/mail-subscribers/{id}/send",
            post(send_mail),
        )
}

fn can_manage(user: &User, access: &OrgAccess) -> bool {
    user.admin || matches!(access.role.as_str(), "owner" | "admin")
}

async fn manager(state: &AppState, headers: &HeaderMap, org: &str, what: &str) -> ApiResult<User> {
    let (user, access) = state.org(headers, org).await?;
    if !can_manage(&user, &access) {
        return Err(ApiError::forbidden(format!(
            "Only the organization's owners and admins can {what}."
        )));
    }
    Ok(user)
}

pub fn hash_key(key: &str) -> String {
    hex::encode(Sha256::digest(key.as_bytes()))
}

/// A new ingestion key: shown once, stored only as its hash.
pub fn new_key() -> String {
    format!(
        "{KEY_PREFIX}{}{}",
        store::uuid_like(),
        &store::uuid_like()[..8]
    )
}

fn window_json(w: &Window) -> Value {
    json!({ "from": iso(w.from), "to": iso(w.to), "days": w.days, "granularity": w.granularity.name(), "buckets": w.buckets, "offset": w.offset })
}

/// The period and narrowing a page asked for.
fn scope(q: &PeriodQuery) -> ApiResult<(Window, Narrow)> {
    let w = period::resolve(q, store::now()).map_err(ApiError::bad_request)?;
    let platform = q.platform.clone().filter(|p| !p.is_empty() && p != "all");
    if let Some(p) = &platform
        && !PLATFORMS.contains(&p.as_str())
    {
        return Err(ApiError::bad_request(
            "Choose a platform: web, mweb, ios, android, desktop or server.",
        ));
    }
    let app_version = q.app_version.clone().filter(|v| !v.trim().is_empty());
    Ok((
        w,
        Narrow {
            platform,
            app_version,
        },
    ))
}

// ---- Ingestion ----

async fn ingest_batch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult<Response> {
    let db = &state.records.db;
    let key = headers
        .get(KEY_HEADER)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .trim();
    if !key.starts_with(KEY_PREFIX) {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "Send an ingestion key in the x-analytics-key header.",
        ));
    }
    let found = store::coll(db, KEYS)
        .find_one(doc! { "hash": hash_key(key), "revokedAt": Bson::Null })
        .await?;
    let Some(found) = found else {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "This ingestion key is not valid, or was revoked.",
        ));
    };
    let (Ok(org), Ok(source)) = (found.get_str("orgId"), found.get_str("sourceId")) else {
        return Err(ApiError::new(
            StatusCode::UNAUTHORIZED,
            "This ingestion key is not valid, or was revoked.",
        ));
    };
    let live = state
        .records
        .get(org, "sources", source)
        .await?
        .filter(|s| s.deleted_at.is_none());
    match live {
        None => return Err(ApiError::forbidden("The source of this key was deleted.")),
        Some(s) if s.values.get("status").and_then(Value::as_str) == Some("paused") => {
            return Err(ApiError::forbidden(
                "This source is paused: its events are not taken.",
            ));
        }
        Some(_) => {}
    }
    state.limiter.check(
        "analytics-ingest",
        portal_engine::ratelimit::client_ip(&headers).as_deref(),
        org,
        INGEST_LIMIT,
    )?;
    let batch = ingest::parse_batch(&body).map_err(ApiError::invalid)?;
    let now = store::now();
    let docs = ingest::documents(&batch, now);
    let fresh = store::store_events(db, org, source, &docs).await?;
    store::roll_up(db, org, source, &ingest::session_deltas(&fresh)).await?;
    store::coll(db, KEYS)
        .update_one(
            doc! { "_id": found.get_str("_id").unwrap_or_default() },
            doc! { "$set": { "lastUsedAt": DateTime::now() } },
        )
        .await?;
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({
            "accepted": fresh.len(),
            "duplicates": docs.len() - fresh.len(),
            "dropped": batch.events.len() - docs.len(),
        })),
    )
        .into_response())
}

fn key_json(d: &Document) -> Value {
    let at = |k: &str| {
        d.get_datetime(k)
            .ok()
            .and_then(|t| t.try_to_rfc3339_string().ok())
    };
    json!({
        "id": d.get_str("_id").unwrap_or_default(),
        "sourceId": d.get_str("sourceId").unwrap_or_default(),
        "prefix": d.get_str("prefix").unwrap_or_default(),
        "createdBy": d.get_str("createdBy").unwrap_or_default(),
        "createdAt": at("createdAt"),
        "lastUsedAt": at("lastUsedAt"),
        "revokedAt": at("revokedAt"),
    })
}

async fn keys(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org, "see ingestion keys").await?;
    let rows: Vec<Document> = store::coll(&state.records.db, KEYS)
        .find(doc! { "orgId": &org })
        .sort(doc! { "createdAt": -1 })
        .await?
        .try_collect()
        .await?;
    Ok(Json(
        json!({ "keys": rows.iter().map(key_json).collect::<Vec<_>>() }),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct KeyBody {
    #[serde(default)]
    source_id: String,
}

async fn create_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<KeyBody>,
) -> ApiResult<Response> {
    let user = manager(&state, &headers, &org, "create ingestion keys").await?;
    let source = body.source_id.trim();
    let live = if source.is_empty() {
        None
    } else {
        state
            .records
            .get(&org, "sources", source)
            .await?
            .filter(|s| s.deleted_at.is_none())
    };
    if live.is_none() {
        let mut e = FieldErrors::new();
        e.insert("sourceId".into(), "Choose a source.".into());
        return Err(ApiError::invalid(e));
    }
    let key = new_key();
    let id = store::uuid_like();
    let d = doc! {
        "_id": &id, "orgId": &org, "sourceId": source, "prefix": &key[..12], "hash": hash_key(&key),
        "createdAt": DateTime::now(), "createdBy": &user.email, "revokedAt": Bson::Null, "lastUsedAt": Bson::Null,
    };
    store::coll(&state.records.db, KEYS).insert_one(&d).await?;
    let mut out = key_json(&d);
    out["key"] = Value::String(key);
    Ok((StatusCode::CREATED, Json(out)).into_response())
}

async fn revoke_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org, "revoke ingestion keys").await?;
    let r = store::coll(&state.records.db, KEYS)
        .update_one(
            doc! { "_id": &id, "orgId": &org, "revokedAt": Bson::Null },
            doc! { "$set": { "revokedAt": DateTime::now() } },
        )
        .await?;
    if r.matched_count == 0 {
        return Err(ApiError::not_found(
            "No such key, or it is already revoked.",
        ));
    }
    Ok(Json(json!({ "revoked": true })))
}

// ---- Product ----

async fn product_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let (_, evs, sessions, owners, truncated) =
        boards::product_figures(db, &org, w.from, w.to, &narrow).await?;
    let (before, ..) = boards::product_figures(db, &org, w.prev_from, w.prev_to, &narrow).await?;
    let overview = product::overview(&evs, &sessions, before.clone(), &owners, &w);
    let people: Vec<String> = evs
        .iter()
        .map(|e| product::actor(e, &owners))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let returning = store::seen_before(db, &org, &people, w.from).await?.len();
    Ok(Json(json!({
        "window": window_json(&w),
        "overview": overview,
        "tiles": boards::product_tiles(&overview.now, &before),
        "newUsers": people.len() - returning,
        "returningUsers": returning,
        "truncated": truncated,
    })))
}

#[derive(Deserialize, Default)]
struct NameQuery {
    #[serde(default)]
    name: Option<String>,
}

async fn events(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
    Query(n): Query<NameQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let (evs, truncated) =
        store::events_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    let mut rows: HashMap<&str, (i64, HashSet<String>, i64)> = HashMap::new();
    for e in &evs {
        let r = rows.entry(e.name.as_str()).or_default();
        r.0 += 1;
        r.1.insert(product::actor(e, &owners));
        r.2 = r.2.max(e.at);
    }
    let mut list: Vec<Value> = rows
        .into_iter()
        .map(|(name, (count, people, last))| json!({ "name": name, "count": count, "people": people.len(), "lastAt": iso(last) }))
        .collect();
    list.sort_by(|a, b| {
        b["count"]
            .as_i64()
            .cmp(&a["count"].as_i64())
            .then(a["name"].as_str().cmp(&b["name"].as_str()))
    });
    let selected = n.name.filter(|s| !s.is_empty());
    let series = selected
        .as_ref()
        .map(|name| product::count_series(evs.iter().filter(|e| &e.name == name), &owners, &w));
    let recent: Vec<Value> = selected
        .as_ref()
        .map(|name| {
            evs.iter()
                .rev()
                .filter(|e| &e.name == name)
                .take(50)
                .map(|e| ev_json(e, &owners))
                .collect()
        })
        .unwrap_or_default();
    Ok(Json(
        json!({ "window": window_json(&w), "events": list, "series": series, "recent": recent, "truncated": truncated }),
    ))
}

fn ev_json(e: &Ev, owners: &HashMap<String, String>) -> Value {
    json!({
        "name": e.name, "at": iso(e.at), "actor": product::actor(e, owners), "userId": e.user, "deviceId": e.device,
        "sessionId": e.session, "platform": e.platform, "appVersion": e.app_version, "screenName": e.screen,
        "previousScreen": e.previous, "elementId": e.element_id, "elementName": e.element_name, "elementType": e.element_type,
        "durationMs": e.duration,
    })
}

fn sess_json(s: &product::Sess, owners: &HashMap<String, String>) -> Value {
    let mut v = serde_json::to_value(s).unwrap_or(Value::Null);
    v["startedAt"] = json!(iso(s.started));
    v["endedAt"] = json!(iso(s.ended));
    v["timeMs"] = json!(s.time());
    v["actor"] = json!(product::actor_of(s.user.as_deref(), &s.device, owners));
    v
}

async fn sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let list = store::sessions_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let devices: Vec<String> = list
        .iter()
        .filter(|s| s.user.is_none())
        .map(|s| s.device.clone())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let owners = store::device_owners(db, &org, &devices).await?;
    Ok(Json(json!({
        "window": window_json(&w),
        "total": list.len(),
        "sessions": list.iter().take(200).map(|s| sess_json(s, &owners)).collect::<Vec<_>>(),
    })))
}

async fn session(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let db = &state.records.db;
    let found = store::coll(db, SESSIONS)
        .find_one(doc! { "orgId": &org, "sessionId": &id })
        .await?;
    let Some(found) = found else {
        return Err(ApiError::not_found("No such session."));
    };
    let s = store::sess_of(&found);
    let (evs, _) = store::events_between(
        db,
        &org,
        0,
        store::now() + 3_600_000,
        &Narrow::default(),
        doc! { "sessionId": &id },
    )
    .await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    Ok(Json(json!({
        "session": sess_json(&s, &owners),
        "events": evs.iter().take(500).map(|e| ev_json(e, &owners)).collect::<Vec<_>>(),
    })))
}

async fn screens(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
    Query(n): Query<NameQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let (evs, truncated) =
        store::events_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let sessions =
        store::sessions_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    let detail = n
        .name
        .filter(|s| !s.is_empty())
        .map(|name| product::screen_detail(&name, &evs, &owners, &w));
    Ok(Json(json!({
        "window": window_json(&w),
        "screens": product::screen_rows(&evs, &sessions, &owners),
        "detail": detail,
        "truncated": truncated,
    })))
}

async fn elements(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let (evs, truncated) =
        store::events_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    let clicks = evs.iter().filter(|e| e.name == ingest::ELEMENT_CLICK);
    Ok(Json(json!({
        "window": window_json(&w),
        "elements": product::element_rows(&evs, &owners),
        "series": product::count_series(clicks, &owners, &w),
        "truncated": truncated,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FunnelBody {
    #[serde(default)]
    steps: String,
    #[serde(default)]
    window_days: Option<f64>,
}

async fn funnel(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
    Json(body): Json<FunnelBody>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let steps = product::parse_steps(&body.steps);
    if let Err(message) = product::check_steps(&steps) {
        let mut e = FieldErrors::new();
        e.insert("steps".into(), message);
        return Err(ApiError::invalid(e));
    }
    let days = body.window_days.unwrap_or(7.0);
    if !(days > 0.0 && days <= 30.0) {
        let mut e = FieldErrors::new();
        e.insert("windowDays".into(), "Allow 1 to 30 days to finish.".into());
        return Err(ApiError::invalid(e));
    }
    let window_ms = (days * period::DAY_MS as f64) as i64;
    let db = &state.records.db;
    // A journey begun in the period may finish after it.
    let until = (w.to + window_ms).min(store::now());
    let (evs, truncated) =
        store::events_between(db, &org, w.from, until, &narrow, Document::new()).await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    let people = product::times_by_person(&evs, &steps, &owners);
    let result = product::compute_funnel(people.values(), steps.len(), w.from, w.to, window_ms);
    Ok(Json(
        json!({ "window": window_json(&w), "steps": steps, "result": result, "truncated": truncated }),
    ))
}

#[derive(Deserialize, Default)]
struct RetentionQuery {
    #[serde(default)]
    basis: Option<String>,
    #[serde(default)]
    weekly: Option<bool>,
}

async fn retention(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
    Query(r): Query<RetentionQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let now = store::now();
    let weekly = r.weekly.unwrap_or(false);
    let signed_up = r.basis.as_deref() == Some("signed-up");
    // Cohorts start in the period; their return is read up to today.
    let (evs, truncated) =
        store::events_between(db, &org, w.from, now + 1, &narrow, Document::new()).await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    let activity = product::actor_days(&evs, &owners, w.offset);
    let (first, last) = (day_key(w.from, w.offset), day_key(w.to - 1, w.offset));
    let starts: HashMap<String, String> = if signed_up {
        let mut s: HashMap<String, String> = HashMap::new();
        for e in evs
            .iter()
            .filter(|e| e.name == boards::SIGN_UP && e.at < w.to)
        {
            if let Some(u) = &e.user {
                s.entry(u.clone())
                    .or_insert_with(|| day_key(e.at, w.offset));
            }
        }
        s
    } else {
        let seen = product::first_seen(&activity, &first, &last);
        let actors: Vec<String> = seen.keys().cloned().collect();
        let earlier = store::seen_before(db, &org, &actors, w.from).await?;
        seen.into_iter()
            .filter(|(a, _)| !earlier.contains(a))
            .collect()
    };
    let table = product::compute_retention(&starts, &activity, weekly, &day_key(now, w.offset));
    Ok(Json(
        json!({ "window": window_json(&w), "retention": table, "truncated": truncated }),
    ))
}

async fn time_spent(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let sessions =
        store::sessions_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let devices: Vec<String> = sessions
        .iter()
        .filter(|s| s.user.is_none())
        .map(|s| s.device.clone())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let owners = store::device_owners(db, &org, &devices).await?;
    Ok(Json(
        json!({ "window": window_json(&w), "timeSpent": product::time_spent(&sessions, &owners, &w) }),
    ))
}

#[derive(Deserialize, Default)]
struct SearchQuery {
    #[serde(default)]
    q: Option<String>,
}

async fn users(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
    Query(s): Query<SearchQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let (w, narrow) = scope(&q)?;
    let db = &state.records.db;
    let (evs, truncated) =
        store::events_between(db, &org, w.from, w.to, &narrow, Document::new()).await?;
    let owners = store::owners_for(db, &org, &evs).await?;
    let needle = s.q.unwrap_or_default().trim().to_lowercase();
    let mut people: HashMap<String, (i64, HashSet<&str>, i64, i64, &str)> = HashMap::new();
    for e in &evs {
        let a = product::actor(e, &owners);
        if !needle.is_empty() && !a.to_lowercase().contains(&needle) {
            continue;
        }
        let p = people
            .entry(a)
            .or_insert((0, HashSet::new(), i64::MAX, 0, ""));
        p.0 += 1;
        p.1.insert(e.session.as_str());
        p.2 = p.2.min(e.at);
        if e.at >= p.3 {
            p.3 = e.at;
            p.4 = e.platform.as_str();
        }
    }
    let mut list: Vec<Value> = people
        .into_iter()
        .map(|(actor, (events, sessions, first, last, platform))| {
            json!({ "actor": actor, "signedIn": !product::is_visitor(&actor), "events": events, "sessions": sessions.len(),
                "firstSeenAt": iso(first), "lastSeenAt": iso(last), "lastPlatform": platform })
        })
        .collect();
    list.sort_by(|a, b| b["lastSeenAt"].as_str().cmp(&a["lastSeenAt"].as_str()));
    let total = list.len();
    list.truncate(200);
    Ok(Json(
        json!({ "window": window_json(&w), "total": total, "users": list, "truncated": truncated }),
    ))
}

async fn user_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, actor)): Path<(String, String)>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let offset = period::offset_of(&q);
    let db = &state.records.db;
    let now = store::now();
    let who = if product::is_visitor(&actor) {
        doc! { "deviceId": &actor[2..], "userId": Bson::Null }
    } else {
        doc! { "userId": &actor }
    };
    // The calendar the profile reads: a year of months, and every day of the last month.
    let from = now - 400 * period::DAY_MS;
    let list =
        store::sessions_between(db, &org, from, now + 1, &Narrow::default(), who.clone()).await?;
    let rows = product::day_rows(&list, offset);
    let app_time = product::member_app_time(&rows, &day_key(now, offset));
    let mut recent = store::coll(db, EVENTS)
        .find({
            let mut f = doc! { "orgId": &org };
            f.extend(who);
            f
        })
        .sort(doc! { "occurredAt": -1 })
        .limit(100)
        .await?;
    let mut evs = Vec::new();
    while let Some(d) = recent.try_next().await? {
        evs.push(store::ev_of(&d));
    }
    if list.is_empty() && evs.is_empty() {
        return Err(ApiError::not_found("Nobody by that id has been seen."));
    }
    let owners = HashMap::new();
    Ok(Json(json!({
        "actor": actor,
        "signedIn": !product::is_visitor(&actor),
        "appTime": app_time,
        "sessions": list.iter().take(20).map(|s| sess_json(s, &owners)).collect::<Vec<_>>(),
        "events": evs.iter().map(|e| ev_json(e, &owners)).collect::<Vec<_>>(),
    })))
}

// ---- Business dashboards ----

#[derive(Deserialize, Default)]
struct SuiteQuery {
    #[serde(default)]
    suite: Option<String>,
}

async fn board(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, area)): Path<(String, String)>,
    Query(q): Query<PeriodQuery>,
    Query(s): Query<SuiteQuery>,
) -> ApiResult<Json<Value>> {
    let (user, _) = state.org(&headers, &org).await?;
    if area == "testing" && !user.admin {
        return Err(ApiError::forbidden(
            "Test runs are for dashapp's platform team.",
        ));
    }
    let (w, _) = scope(&q)?;
    let db = &state.records.db;
    let now = store::now();
    let suite = s.suite.filter(|x| !x.is_empty() && x != "all");
    if let Some(x) = &suite
        && !["unit", "e2e", "stress"].contains(&x.as_str())
    {
        return Err(ApiError::bad_request(
            "Choose a suite: unit, e2e or stress.",
        ));
    }
    let b = match area.as_str() {
        "testing" => boards::testing(db, &org, &w, suite.as_deref()).await?,
        other => boards::load(db, &org, other, &w, now)
            .await?
            .ok_or_else(|| ApiError::not_found("No such dashboard."))?,
    };
    Ok(Json(json!({ "window": window_json(&w), "board": b })))
}

// ---- Alerts ----

fn state_json(d: &Document) -> (String, Value) {
    let at = |k: &str| {
        d.get_datetime(k)
            .ok()
            .and_then(|t| t.try_to_rfc3339_string().ok())
    };
    let num = |k: &str| d.get_f64(k).ok();
    (
        d.get_str("recordId").unwrap_or_default().to_owned(),
        json!({
            "checkedAt": at("checkedAt"), "notifiedAt": at("notifiedAt"), "status": d.get_str("status").ok(),
            "value": num("value"), "change": num("change"), "error": d.get_str("error").ok(),
        }),
    )
}

async fn alert_state(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let rows = alerts::state_of(&state.records.db, &org).await?;
    Ok(Json(Value::Object(rows.iter().map(state_json).collect())))
}

async fn check_alert(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org, "check alerts").await?;
    let alert = state
        .records
        .get(&org, "alerts", &id)
        .await?
        .filter(|a| a.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("No such alert."))?;
    let result = alerts::check(&state.records, &org, &alert, store::now(), true).await;
    Ok(Json(serde_json::to_value(result).unwrap_or(Value::Null)))
}

// ---- Mails ----

async fn mail_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Schedule>> {
    state.org(&headers, &org).await?;
    Ok(Json(mails::schedule_of(&state.records.db, &org).await?))
}

async fn save_mail_settings(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(body): Json<Schedule>,
) -> ApiResult<Json<Schedule>> {
    manager(&state, &headers, &org, "change the mail schedule").await?;
    mails::save_schedule(&state.records.db, &org, &body).await?;
    Ok(Json(body))
}

async fn mail_state(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    let rows = mails::last_sent(&state.records.db, &org).await?;
    Ok(Json(Value::Object(
        rows.iter()
            .map(|d| {
                let at = d
                    .get_datetime("lastSentAt")
                    .ok()
                    .and_then(|t| t.try_to_rfc3339_string().ok());
                (
                    d.get_str("recordId").unwrap_or_default().to_owned(),
                    json!({ "lastSentAt": at }),
                )
            })
            .collect(),
    )))
}

pub fn portal_link(state: &AppState, org: &str) -> String {
    format!("{}/o/{org}", state.cfg.public_origin.trim_end_matches('/'))
}

async fn send_mail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Response> {
    manager(&state, &headers, &org, "send analytics mails").await?;
    let sub = state
        .records
        .get(&org, "mail-subscribers", &id)
        .await?
        .filter(|s| s.deleted_at.is_none())
        .ok_or_else(|| ApiError::not_found("No such subscriber."))?;
    let delivery = mails::send(
        &state.records,
        &org,
        &sub,
        store::now(),
        &portal_link(&state, &org),
    )
    .await?;
    Ok((StatusCode::CREATED, Json(json!({ "delivery": delivery }))).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_long_random_and_stored_as_a_hash() {
        let (a, b) = (new_key(), new_key());
        assert!(a.starts_with(KEY_PREFIX));
        assert_eq!(a.len(), KEY_PREFIX.len() + 40);
        assert_ne!(a, b);
        assert_eq!(hash_key(&a).len(), 64);
        assert_eq!(hash_key("pak_x"), hash_key("pak_x"));
        assert_ne!(hash_key(&a), hash_key(&b));
    }

    #[test]
    fn reads_a_scope() {
        let q = PeriodQuery {
            days: Some(7),
            platform: Some("ios".into()),
            ..PeriodQuery::default()
        };
        let (w, n) = scope(&q).unwrap();
        assert_eq!((w.days, n.platform.as_deref()), (7, Some("ios")));
        let all = PeriodQuery {
            platform: Some("all".into()),
            ..PeriodQuery::default()
        };
        assert_eq!(scope(&all).unwrap().1.platform, None);
        let bad = PeriodQuery {
            platform: Some("tv".into()),
            ..PeriodQuery::default()
        };
        assert!(scope(&bad).is_err());
    }
}
