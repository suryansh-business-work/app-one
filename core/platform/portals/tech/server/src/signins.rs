//! Sign-ins of the organization's own apps. An app reports each one with an API key for `sign-ins`; when a check
//! failed (no location, an unknown device) the person may ask for an exception, which someone else decides and which
//! counts for the hours the organization set. The record keeps a shortened address; the whole one and the point on the
//! map are kept apart (`tech_sign_in_details`), for owners and admins only, and every look at them is written down.
//! Old sign-ins go by themselves.

use crate::clock::{
    DAY_MS, HOUR_MS, MINUTE_MS, day_of, day_start, format, now_ms, parse, same_email, text, today,
};
use crate::desk::Answer;
use crate::keys::opened;
use crate::routes::{can_manage, field_error, manager, member};
use crate::traces::literal;
use crate::{settings, store, trail};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use portal_engine::writes::{create, live, save};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::net::IpAddr;

pub const SIGN_INS: &str = "login-verifications";
const DETAILS: &str = "tech_sign_in_details";
/// The access log of the sign-ins.
const LOG: &str = "sign-ins";
/// The same look within this time is one line in the access log.
const ONE_LOOK: i64 = 10 * MINUTE_MS;
const PAGE: u64 = 25;
/// Requests for an exception shown at once.
const REQUESTS: i64 = 300;
const REASON: &str = "Say why, in at most 1000 characters.";

fn details(records: &Records) -> Collection<Document> {
    records.db.collection(DETAILS)
}

pub async fn ensure_indexes(db: &Database) -> mongodb::error::Result<()> {
    for (table, keys) in [
        (SIGN_INS, doc! { "orgId": 1, "values.attemptedAt": -1 }),
        (
            SIGN_INS,
            doc! { "orgId": 1, "values.email": 1, "values.attemptedAt": -1 },
        ),
        (DETAILS, doc! { "orgId": 1, "ip": 1 }),
    ] {
        db.collection::<Document>(table)
            .create_index(IndexModel::builder().keys(keys).build())
            .await?;
    }
    Ok(())
}

async fn rules(records: &Records, org: &str) -> ApiResult<settings::SignIns> {
    let kept = settings::merged(store::settings(&records.db, org).await?.as_ref());
    Ok(settings::sign_ins(&kept))
}

/// Live sign-ins that fit `more`, newest first.
async fn newest(
    records: &Records,
    org: &str,
    more: Document,
    skip: u64,
    limit: i64,
) -> ApiResult<Vec<RecordView>> {
    let mut which = doc! { "orgId": org, "deletedAt": Bson::Null };
    which.extend(more);
    let rows: Vec<Document> = records
        .coll(SIGN_INS)
        .find(which)
        .sort(doc! { "values.attemptedAt": -1, "_id": 1 })
        .skip(skip)
        .limit(limit)
        .await?
        .try_collect()
        .await?;
    Ok(rows.iter().map(RecordView::from_doc).collect())
}

/// An address as everyone may see it: the network it is in, not the machine.
fn shortened(ip: IpAddr) -> String {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            format!("{a}.{b}.*.*")
        }
        IpAddr::V6(v6) => {
            let [a, b, ..] = v6.segments();
            format!("{a:x}:{b:x}:*")
        }
    }
}

// ---- What an app sends ----

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Attempt {
    email: String,
    outcome: String,
    method: Option<String>,
    name: Option<String>,
    app: Option<String>,
    ip: Option<String>,
    location: Option<String>,
    latitude: Option<f64>,
    longitude: Option<f64>,
    /// How far off the point may be, in metres.
    accuracy: Option<f64>,
    device: Option<String>,
    location_error: Option<String>,
    exception_reason: Option<String>,
    attempted_at: Option<String>,
}

fn point(a: &Attempt) -> ApiResult<Option<(f64, f64)>> {
    match (a.latitude, a.longitude) {
        (None, None) => Ok(None),
        (Some(lat), Some(lon)) if lat.abs() <= 90.0 && lon.abs() <= 180.0 => Ok(Some((lat, lon))),
        _ => Err(field_error(
            "latitude",
            "Send a latitude from -90 to 90 with a longitude from -180 to 180.",
        )),
    }
}

fn when(a: &Attempt) -> ApiResult<i64> {
    let now = now_ms();
    let Some(said) = a.attempted_at.as_deref() else {
        return Ok(now);
    };
    parse(said)
        .filter(|t| *t <= now + 5 * MINUTE_MS && *t > now - 30 * DAY_MS)
        .ok_or_else(|| {
            field_error(
                "attemptedAt",
                "Use a time of the last 30 days, such as 2026-12-31T08:30:00Z.",
            )
        })
}

fn reason(said: &str) -> ApiResult<&str> {
    let said = said.trim();
    if said.is_empty() || said.chars().count() > 1000 {
        return Err(field_error("exceptionReason", REASON));
    }
    Ok(said)
}

/// What an app is told about a person: whether an exception lets them in, until when, or that it waits.
async fn standing(records: &Records, org: &str, email: &str) -> ApiResult<Value> {
    let asked = doc! { "values.email": email.trim().to_lowercase(), "values.exceptionStatus": { "$ne": "none" } };
    let all = newest(records, org, asked, 0, 20).await?;
    let word = |r: &RecordView, k: &str| text(&r.values, k).unwrap_or_default();
    let now = now_ms();
    let open = all.iter().find(|r| {
        word(r, "exceptionStatus") == "approved"
            && parse(&word(r, "validUntil")).is_some_and(|t| t > now)
    });
    if let Some(r) = open {
        return Ok(
            json!({ "allowed": true, "exception": "approved", "validUntil": r.values["validUntil"], "note": r.values.get("decisionNote") }),
        );
    }
    if all.iter().any(|r| word(r, "exceptionStatus") == "pending") {
        return Ok(json!({ "allowed": false, "exception": "pending" }));
    }
    Ok(match all.first() {
        Some(r) if word(r, "exceptionStatus") == "rejected" => {
            json!({ "allowed": false, "exception": "rejected", "note": r.values.get("decisionNote") })
        }
        _ => json!({ "allowed": false, "exception": "none" }),
    })
}

async fn report(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(a): Json<Attempt>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let (org, key) = opened(&s, &headers, "sign-ins").await?;
    let records = &s.records;
    let (at, point) = (when(&a)?, point(&a)?);
    let ip = a.ip.as_deref().map(str::trim).filter(|t| !t.is_empty());
    let ip: Option<IpAddr> = ip
        .map(|t| {
            t.parse()
                .map_err(|_| field_error("ip", "Send an address such as 203.0.113.7."))
        })
        .transpose()?;
    let email = a.email.trim().to_lowercase();
    let asked = a.exception_reason.as_deref().map(reason).transpose()?;
    // One request at a time: a second one only logs the attempt.
    let waits = standing(records, &org, &email).await?["exception"] == "pending";
    let asks = asked.filter(|_| a.outcome == "failed" && !waits);
    let values = json!({
        "email": email, "name": a.name, "app": a.app, "method": a.method.as_deref().unwrap_or("password"),
        "outcome": a.outcome, "ip": ip.map(shortened), "location": a.location, "device": a.device,
        "attemptedAt": format(at), "locationError": a.location_error, "exceptionReason": asks,
        "exceptionStatus": if asks.is_some() { "pending" } else { "none" },
    });
    let values = values.as_object().cloned().unwrap_or_default();
    let made = create(records, &org, SIGN_INS, values, &format!("key:{key}")).await?;
    let some = |n: Option<f64>| n.map_or(Bson::Null, Bson::Double);
    details(records)
        .insert_one(doc! {
            "_id": &made.id, "orgId": &org, "ip": ip.map_or(Bson::Null, |i| Bson::String(i.to_string())),
            "latitude": some(point.map(|p| p.0)), "longitude": some(point.map(|p| p.1)),
            "accuracy": some(a.accuracy.filter(|m| m.is_finite() && *m >= 0.0)),
        })
        .await?;
    let mut out = standing(records, &org, &email).await?;
    out["id"] = json!(made.id);
    Ok((StatusCode::CREATED, Json(out)))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Who {
    email: String,
}

async fn check(State(s): State<AppState>, headers: HeaderMap, Json(who): Json<Who>) -> Answer {
    let (org, _) = opened(&s, &headers, "sign-ins").await?;
    standing(&s.records, &org, &who.email).await.map(Json)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Why {
    reason: String,
}

/// The person asks for an exception after a check failed.
async fn appeal(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(why): Json<Why>,
) -> Answer {
    let (org, key) = opened(&s, &headers, "sign-ins").await?;
    let why = reason(&why.reason)?;
    let r = live(&s.records, &org, SIGN_INS, &id).await?;
    let is = |k: &str, v: &str| text(&r.values, k).as_deref() == Some(v);
    if !is("outcome", "failed") || !is("exceptionStatus", "none") {
        return Err(conflict(
            "Only a failed sign-in nobody asked about yet can be asked about.",
        ));
    }
    let email = text(&r.values, "email").unwrap_or_default();
    if standing(&s.records, &org, &email).await?["exception"] == "pending" {
        return Err(conflict("This person has a request waiting already."));
    }
    let mut changes = Map::new();
    changes.insert("exceptionReason".into(), json!(why));
    changes.insert("exceptionStatus".into(), json!("pending"));
    let by = format!("key:{key}");
    save(&s.records, &org, SIGN_INS, &r, changes, &by).await?;
    standing(&s.records, &org, &email).await.map(Json)
}

fn conflict(message: &str) -> ApiError {
    ApiError::new(StatusCode::CONFLICT, message)
}

pub fn public_router() -> Router<AppState> {
    Router::new()
        .route("/tech/v1/sign-ins", post(report))
        .route("/tech/v1/sign-ins/check", post(check))
        .route("/tech/v1/sign-ins/{id}/exception", post(appeal))
}

// ---- Exceptions ----

/// The requests for an exception, waiting first, then the newest. With `only`, just that person's.
pub async fn requests(records: &Records, org: &str, only: Option<&str>) -> ApiResult<Vec<Value>> {
    let mut asked = doc! { "values.exceptionStatus": { "$ne": "none" } };
    if let Some(email) = only {
        asked.insert("values.email", email.to_lowercase());
    }
    let mut all = newest(records, org, asked, 0, REQUESTS).await?;
    let waits = |r: &RecordView| text(&r.values, "exceptionStatus").as_deref() == Some("pending");
    all.sort_by_key(|r| !waits(r));
    let now = now_ms();
    Ok(all
        .iter()
        .map(|r| {
            let until = text(&r.values, "validUntil").as_deref().and_then(parse);
            let mut v = json!(r);
            v["over"] = json!(until.is_some_and(|t| t <= now));
            v
        })
        .collect())
}

/// Why `email` may not decide the request in `values`: it is closed, or it is their own.
fn decide_problem(values: &Map<String, Value>, email: &str) -> Option<(StatusCode, &'static str)> {
    if text(values, "exceptionStatus").as_deref() != Some("pending") {
        return Some((StatusCode::CONFLICT, "This request was already decided."));
    }
    if text(values, "email").is_some_and(|e| same_email(&e, email)) {
        return Some((StatusCode::FORBIDDEN, "You cannot decide your own request."));
    }
    None
}

#[derive(Debug, Deserialize)]
pub struct Decision {
    pub approve: bool,
    pub note: Option<String>,
}

pub async fn decide(
    records: &Records,
    org: &str,
    id: &str,
    d: &Decision,
    by: &str,
) -> ApiResult<Value> {
    let note = d.note.as_deref().map(str::trim).unwrap_or("");
    if note.chars().count() > 300 {
        return Err(field_error("note", "Use at most 300 characters."));
    }
    let r = live(records, org, SIGN_INS, id).await?;
    if let Some((status, message)) = decide_problem(&r.values, by) {
        return Err(ApiError::new(status, message));
    }
    let now = now_ms();
    let until = now + rules(records, org).await?.exception_hours * HOUR_MS;
    let values = json!({
        "exceptionStatus": if d.approve { "approved" } else { "rejected" }, "decidedBy": by, "decidedAt": format(now),
        "decisionNote": Some(note).filter(|n| !n.is_empty()), "validUntil": d.approve.then(|| format(until)),
    });
    let changes = values.as_object().cloned().unwrap_or_default();
    let saved = save(records, org, SIGN_INS, &r, changes, by).await?;
    Ok(json!({ "request": saved }))
}

// ---- The log ----

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Search {
    /// An email, name, app, place or device, or a whole IP address.
    pub q: String,
    pub outcome: String,
    pub method: String,
    /// The first and the last day (`YYYY-MM-DD`).
    pub from: String,
    pub to: String,
    pub page: u64,
}

async fn fitting(records: &Records, org: &str, s: &Search) -> ApiResult<Document> {
    let mut which = Document::new();
    let q = s.q.trim();
    if let Ok(ip) = q.parse::<IpAddr>() {
        let rows: Vec<Document> = details(records)
            .find(doc! { "orgId": org, "ip": ip.to_string() })
            .projection(doc! { "_id": 1 })
            .limit(2000)
            .await?
            .try_collect()
            .await?;
        let ids: Vec<&str> = rows.iter().filter_map(|d| d.get_str("_id").ok()).collect();
        which.insert("_id", doc! { "$in": ids });
    } else if !q.is_empty() {
        let short: String = q.chars().take(100).collect();
        let like = doc! { "$regex": literal(&short), "$options": "i" };
        let fields = ["email", "name", "app", "location", "device"];
        let any: Vec<Document> = fields
            .iter()
            .map(|f| doc! { format!("values.{f}"): like.clone() })
            .collect();
        which.insert("$or", any);
    }
    for (field, value) in [("outcome", &s.outcome), ("method", &s.method)] {
        if !value.is_empty() {
            which.insert(format!("values.{field}"), value);
        }
    }
    let mut between = Document::new();
    if let Some(from) = day_start(&s.from) {
        between.insert("$gte", day_of(from));
    }
    if let Some(to) = day_start(&s.to) {
        between.insert("$lt", day_of(to + DAY_MS));
    }
    if !between.is_empty() {
        which.insert("values.attemptedAt", between);
    }
    Ok(which)
}

async fn looked(records: &Records, org: &str, thing: &str, what: &str, by: &str) -> ApiResult<()> {
    let lately = now_ms() - ONE_LOOK;
    if !trail::said(records, org, thing, what, Some(by), lately).await? {
        trail::note(records, org, thing, what, by).await?;
    }
    Ok(())
}

/// A page of the log with its figures. Opening it is written down.
pub async fn log(records: &Records, org: &str, s: &Search, by: &str) -> ApiResult<Value> {
    let which = fitting(records, org, s).await?;
    let coll = records.coll(SIGN_INS);
    let count = |more: Document| {
        let mut w = doc! { "orgId": org, "deletedAt": Bson::Null };
        w.extend(more);
        coll.count_documents(w).into_future()
    };
    let page = s.page.clamp(1, 10_000);
    let size = i64::try_from(PAGE).unwrap_or(i64::MAX);
    let items = newest(records, org, which.clone(), (page - 1) * PAGE, size).await?;
    let since = doc! { "$gte": today() };
    let week = doc! { "orgId": org, "deletedAt": Bson::Null, "values.attemptedAt": { "$gte": day_of(now_ms() - 6 * DAY_MS) } };
    let people = coll.distinct("values.email", week).await?.len();
    let stats = json!({
        "today": count(doc! { "values.attemptedAt": since.clone() }).await?,
        "failedToday": count(doc! { "values.attemptedAt": since, "values.outcome": "failed" }).await?,
        "people": people,
        "waiting": count(doc! { "values.exceptionStatus": "pending" }).await?,
    });
    looked(records, org, LOG, "Opened the list", by).await?;
    Ok(
        json!({ "items": items, "total": count(which).await?, "page": page, "pageSize": PAGE, "stats": stats,
        "keepDays": rules(records, org).await?.keep_days }),
    )
}

/// One sign-in with the whole address, the point on the map, the person's other sign-ins and who looked at it.
pub async fn detail(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<Value> {
    let r = live(records, org, SIGN_INS, id).await?;
    let more = details(records)
        .find_one(doc! { "_id": id, "orgId": org })
        .await?
        .unwrap_or_default();
    let email = text(&r.values, "email").unwrap_or_default();
    let others = doc! { "values.email": &email, "_id": { "$ne": id } };
    let thing = format!("{LOG}:{id}");
    looked(records, org, &thing, "Looked at one sign-in", by).await?;
    let place = |k: &str| more.get_f64(k).ok();
    Ok(json!({
        "signIn": r, "ip": more.get_str("ip").ok(), "latitude": place("latitude"), "longitude": place("longitude"),
        "accuracy": place("accuracy"), "others": newest(records, org, others, 0, 10).await?,
        "seen": trail::of(records, org, &thing).await?,
    }))
}

// ---- Cleaning up ----

/// Removes the sign-ins that fit, with everything kept about them, a thousand at a time.
pub async fn drop_where(records: &Records, org: &str, which: Document) -> ApiResult<u64> {
    let mut gone = 0;
    loop {
        let rows: Vec<Document> = records
            .coll(SIGN_INS)
            .find(which.clone())
            .projection(doc! { "_id": 1 })
            .limit(1000)
            .await?
            .try_collect()
            .await?;
        if rows.is_empty() {
            return Ok(gone);
        }
        let ids: Vec<&str> = rows.iter().filter_map(|d| d.get_str("_id").ok()).collect();
        let these = doc! { "orgId": org, "_id": { "$in": &ids } };
        details(records).delete_many(these.clone()).await?;
        gone += records
            .coll(SIGN_INS)
            .delete_many(these)
            .await?
            .deleted_count;
    }
}

/// Once a day: sign-ins and looks older than the organization keeps them go.
pub async fn sweep(records: &Records) -> Result<(), String> {
    for org in portal_engine::schedule::orgs(records).await? {
        clean(records, &org).await.map_err(|e| e.message)?;
    }
    Ok(())
}

async fn clean(records: &Records, org: &str) -> ApiResult<()> {
    let keep = rules(records, org).await?;
    let before = now_ms() - keep.keep_days * DAY_MS;
    let old = doc! { "orgId": org, "$or": [
        { "values.attemptedAt": { "$lt": day_of(before) } },
        { "values.attemptedAt": Bson::Null, "createdAt": { "$lt": DateTime::from_millis(before) } },
    ] };
    drop_where(records, org, old).await?;
    trail::forget(records, org, LOG, now_ms() - keep.log_days * DAY_MS).await
}

// ---- The pages ----

pub fn router() -> Router<AppState> {
    let t = "/o/{org}/tech";
    Router::new()
        .route(&format!("{t}/verifications"), get(list_requests))
        .route(&format!("{t}/verifications/{{id}}/decide"), post(decided))
        .route(&format!("{t}/sign-ins"), get(open_log))
        .route(&format!("{t}/sign-ins/seen"), get(who_looked))
        .route(&format!("{t}/sign-ins/{{id}}"), get(open_one))
}

/// Members see their own requests; owners and admins see all of them.
async fn list_requests(State(s): State<AppState>, h: HeaderMap, Path(org): Path<String>) -> Answer {
    let (user, access) = member(&s, &h, &org).await?;
    let all = can_manage(&user, &access);
    let only = (!all).then_some(user.email.as_str());
    let items = requests(&s.records, &org, only).await?;
    Ok(Json(
        json!({ "items": items, "canManage": all, "me": user.email }),
    ))
}

async fn decided(
    State(s): State<AppState>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
    Json(d): Json<Decision>,
) -> Answer {
    let by = manager(&s, &h, &org).await?.email;
    decide(&s.records, &org, &id, &d, &by).await.map(Json)
}

async fn open_log(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<Search>,
) -> Answer {
    let by = manager(&s, &h, &org).await?.email;
    log(&s.records, &org, &q, &by).await.map(Json)
}

async fn open_one(
    State(s): State<AppState>,
    h: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> Answer {
    let by = manager(&s, &h, &org).await?.email;
    detail(&s.records, &org, &id, &by).await.map(Json)
}

async fn who_looked(State(s): State<AppState>, h: HeaderMap, Path(org): Path<String>) -> Answer {
    manager(&s, &h, &org).await?;
    let items = trail::under(&s.records, &org, LOG).await?;
    Ok(Json(json!({ "items": items })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_is_decided_once_and_never_by_its_owner() {
        let of = |status: &str| {
            let v = json!({ "email": "ana@example.com", "exceptionStatus": status });
            v.as_object().cloned().unwrap()
        };
        assert_eq!(decide_problem(&of("pending"), "lead@example.com"), None);
        let why = |status: &str, by: &str| decide_problem(&of(status), by).unwrap().0;
        assert_eq!(why("pending", "ANA@example.com"), StatusCode::FORBIDDEN);
        assert_eq!(why("approved", "lead@example.com"), StatusCode::CONFLICT);
    }

    #[test]
    fn addresses_are_shortened() {
        assert_eq!(shortened("203.0.113.7".parse().unwrap()), "203.0.*.*");
        assert_eq!(shortened("2001:db8::7".parse().unwrap()), "2001:db8:*");
    }
}
