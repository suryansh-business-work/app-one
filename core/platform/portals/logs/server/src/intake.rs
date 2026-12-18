//! Logs as they happen, and reading them from outside, each with a key of the organization:
//!
//! - `POST /api/logs/v1/ingest`: an app, a website or a server sends one log or a list (a key that may `write`; it
//!   can sit in a web page, because it opens nothing to read);
//! - `GET /api/logs/v1/logs`: another tool reads them, oldest first, from where it stopped (a key that may `read`;
//!   keep it on a server).
//!
//! Logs are evidence, not a form: a missing page or an unknown platform is filled in, never refused. Values that look
//! like passwords, tokens or card numbers are struck out before anything is stored. Every different error also goes to
//! the Tech portal as one `logs.error-reports.created`, however often it came in one call.

use crate::find::{self, Cond, LOGS, instant, iso, now_ms};
use crate::import::{MAX_PER_CALL, to_values};
use crate::settings;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc, to_bson};
use mongodb::{Collection, IndexModel};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::links::token_hash;
use portal_engine::live::Audience;
use portal_engine::ratelimit::{Limit, client_ip};
use portal_engine::records::{RecordView, Records};
use portal_engine::values::{FieldErrors, normalize};
use portal_engine::{auth, seal, tenancy};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

const TABLE: &str = "logs_keys";
const MAX_KEYS: u64 = 25;
/// Calls a minute: from one address, and for one organization.
const CALLS: Limit = Limit::per_minute(300, 6000);
const STRUCK: &str = "[hidden]";
/// Parts of a name that say its value is a secret.
const SECRET: [&str; 12] = [
    "password",
    "passwd",
    "secret",
    "token",
    "authorization",
    "cookie",
    "apikey",
    "otp",
    "cvv",
    "cardnumber",
    "accountnumber",
    "privatekey",
];

fn keys(records: &Records) -> Collection<Document> {
    records.db.collection(TABLE)
}

pub async fn ensure_indexes(records: &Records) -> mongodb::error::Result<()> {
    let index = |keys: Document| IndexModel::builder().keys(keys).build();
    keys(records).create_index(index(doc! { "org": 1 })).await?;
    records
        .coll(LOGS)
        .create_index(index(doc! { "orgId": 1, "values.logId": 1 }))
        .await?;
    Ok(())
}

// ---- Keys ----

#[derive(Debug, Clone, Deserialize, portal_engine::mcp::schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct NewKey {
    /// What uses it, such as "Web shop".
    pub name: String,
    /// write (send logs) or read (read logs).
    pub may: String,
}

fn shown(row: &Document) -> Value {
    let moment = |k: &str| row.get_datetime(k).ok().map(|d| iso(d.timestamp_millis()));
    json!({
        "id": row.get_str("id").ok(), "name": row.get_str("name").ok(), "may": row.get_str("may").ok(),
        "ends": row.get_str("ends").ok(), "by": row.get_str("by").ok(), "createdAt": moment("at"),
        "usedAt": moment("usedAt"), "revokedAt": moment("revokedAt"), "logs": find::number(row, "logs"),
    })
}

pub async fn list_keys(records: &Records, org: &str) -> ApiResult<Vec<Value>> {
    let rows: Vec<Document> = keys(records)
        .find(doc! { "org": org })
        .sort(doc! { "at": -1 })
        .await?
        .try_collect()
        .await?;
    Ok(rows.iter().map(shown).collect())
}

/// Makes a key. Its text is in this one answer only: the hash of it is the row's id.
pub async fn make_key(records: &Records, org: &str, new: &NewKey, by: &str) -> ApiResult<Value> {
    let mut wrong = FieldErrors::new();
    let name = new.name.trim();
    if !(1..=80).contains(&name.chars().count()) {
        wrong.insert(
            "name".into(),
            "Say what uses it, in 1 to 80 characters.".into(),
        );
    }
    if !["write", "read"].contains(&new.may.as_str()) {
        wrong.insert("may".into(), "Choose write or read.".into());
    }
    let open = doc! { "org": org, "revokedAt": Bson::Null };
    if wrong.is_empty() && keys(records).count_documents(open).await? >= MAX_KEYS {
        let full = format!("An organization has at most {MAX_KEYS} keys. Revoke one first.");
        wrong.insert("name".into(), full);
    }
    if !wrong.is_empty() {
        return Err(ApiError::invalid(wrong));
    }
    let key = format!("dlk_{}", seal::token(30));
    let ends: String = key.chars().skip(key.len() - 4).collect();
    let row = doc! { "_id": token_hash(&key), "id": seal::token(9), "org": org, "name": name, "may": &new.may, "ends": ends,
    "by": by, "at": DateTime::now(), "logs": 0_i64 };
    keys(records).insert_one(&row).await?;
    let mut answer = shown(&row);
    answer["key"] = json!(key);
    Ok(answer)
}

pub async fn revoke_key(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<Value> {
    let end = doc! { "$set": { "revokedAt": DateTime::now(), "revokedBy": by } };
    let row = keys(records)
        .find_one_and_update(doc! { "org": org, "id": id, "revokedAt": Bson::Null }, end)
        .await?;
    match row {
        Some(_) => Ok(json!({ "revoked": id })),
        None => Err(ApiError::not_found("There is no working key like that.")),
    }
}

/// The key of a call: its row, when it works, may do this and its organization is active.
async fn caller(state: &AppState, headers: &HeaderMap, may: &str) -> ApiResult<Document> {
    let refuse = || {
        let say = format!(
            "This needs a working key that may {may} logs, as \"Authorization: Bearer dlk_…\"."
        );
        ApiError::new(StatusCode::UNAUTHORIZED, say)
    };
    let ip = client_ip(headers);
    let given = headers.get("x-api-key").and_then(|v| v.to_str().ok());
    let Some(key) = given.or_else(|| auth::bearer(headers)) else {
        return Err(refuse());
    };
    let row = keys(&state.records)
        .find_one(doc! { "_id": token_hash(key.trim()), "may": may, "revokedAt": Bson::Null })
        .await?;
    let org = row.as_ref().and_then(|r| r.get_str("org").ok());
    // A wrong key counts against its address too, so trying keys is slow.
    state
        .limiter
        .check("logs-v1", ip.as_deref(), org.unwrap_or("-"), CALLS)?;
    let (Some(row), Some(org)) = (&row, org) else {
        return Err(refuse());
    };
    let active =
        doc! { "_id": org, "$or": [{ "status": "active" }, { "status": { "$exists": false } }] };
    let orgs = state.records.db.collection::<Document>(tenancy::ORGS);
    match orgs.find_one(active).await? {
        Some(_) => Ok(row.clone()),
        None => Err(refuse()),
    }
}

async fn used(records: &Records, row: &Document, logs: i64) -> ApiResult<()> {
    let seen = doc! { "$set": { "usedAt": DateTime::now() }, "$inc": { "logs": logs } };
    let id = row.get_str("_id").unwrap_or_default();
    keys(records).update_one(doc! { "_id": id }, seen).await?;
    Ok(())
}

// ---- Sending ----

/// Is the value under this name a secret? `apiKey`, `api_key` and `API-KEY` are the same name.
fn secret(name: &str) -> bool {
    let plain: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_lowercase();
    SECRET.iter().any(|s| plain.contains(s))
}

/// Strikes out secrets, however deep they sit.
fn strike(v: &mut Value) {
    match v {
        Value::Object(map) => {
            for (name, inner) in map.iter_mut() {
                if secret(name) && !inner.is_null() {
                    *inner = json!(STRUCK);
                } else {
                    strike(inner);
                }
            }
        }
        Value::Array(list) => list.iter_mut().for_each(strike),
        _ => {}
    }
}

/// An address without the secrets in its query.
fn clean_url(url: &str) -> String {
    let Some((page, query)) = url.split_once('?') else {
        return url.to_owned();
    };
    let parts: Vec<String> = query
        .split('&')
        .map(|p| match p.split_once('=') {
            Some((name, _)) if secret(name) => format!("{name}={STRUCK}"),
            _ => p.to_owned(),
        })
        .collect();
    format!("{page}?{}", parts.join("&"))
}

/// The level an app's own word stands for; other words are refused.
fn level(word: &str) -> Option<&'static str> {
    Some(match word.trim().to_lowercase().as_str() {
        "error" | "err" | "fatal" | "critical" | "severe" => "error",
        "warn" | "warning" => "warn",
        "info" | "log" | "notice" | "success" => "info",
        "debug" | "trace" | "verbose" => "debug",
        _ => return None,
    })
}

/// What the call itself says about its logs.
struct Sender<'a> {
    app: &'a str,
    ip: Option<String>,
    agent: Option<&'a str>,
    now: i64,
}

/// One log as it came, ready to store: names filled in, secrets struck out. None when it cannot be read as a log.
fn receive(raw: &Value, from: &Sender<'_>) -> Option<Map<String, Value>> {
    let mut raw = raw.as_object()?.clone();
    let said = |raw: &Map<String, Value>, k: &str| {
        raw.get(k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    let failed = said(&raw, "errorName").is_some() || said(&raw, "stack").is_some();
    let level = match said(&raw, "level") {
        Some(word) => level(&word)?,
        None if failed => "error",
        None => "info",
    };
    raw.insert("level".into(), json!(level));
    if said(&raw, "app").is_none() {
        raw.insert("app".into(), json!(from.app));
    }
    let page = said(&raw, "page");
    let what = said(&raw, "summary").or_else(|| said(&raw, "message"));
    if what.is_none() && page.is_none() && said(&raw, "errorName").is_none() {
        return None; // nothing to read later
    }
    if said(&raw, "summary").is_none() && (what.is_some() || page.is_none()) {
        let parts = [said(&raw, "errorName"), what];
        let line = parts.into_iter().flatten().collect::<Vec<_>>().join(": ");
        let line: String = line.chars().take(160).collect();
        raw.insert("summary".into(), json!(line));
    }
    if let (None, None, Some(page)) = (said(&raw, "summary"), said(&raw, "component"), page) {
        raw.insert("summary".into(), json!(page));
    }
    // Structured data may come as an object or as its text.
    if let Some(data) = raw.remove("data").filter(|d| !d.is_null()) {
        let read = data
            .as_str()
            .and_then(|s| serde_json::from_str::<Value>(s).ok());
        let mut data = read.unwrap_or(data);
        strike(&mut data);
        let text = data
            .as_str()
            .map_or_else(|| data.to_string(), str::to_owned);
        raw.insert("data".into(), json!(text));
    }
    if let Some(url) = said(&raw, "url") {
        raw.insert("url".into(), json!(clean_url(&url)));
    }
    for (key, value) in [("ip", from.ip.as_deref()), ("userAgent", from.agent)] {
        if let (None, Some(v)) = (said(&raw, key), value) {
            raw.insert(key.into(), json!(v));
        }
    }
    // A clock that runs ahead does not put a log in the future.
    let at = said(&raw, "occurredAt")
        .and_then(|s| instant(&s))
        .unwrap_or(from.now);
    raw.insert("occurredAt".into(), json!(iso(at.min(from.now))));
    raw.remove("id");
    to_values(&raw).ok()
}

/// A call with its logs: `{ "logs": [...] }` or one log.
fn listed(body: Value) -> ApiResult<Vec<Value>> {
    let logs = match body {
        Value::Object(mut o) if o.contains_key("logs") => match o.remove("logs") {
            Some(Value::Array(list)) => list,
            _ => return Err(ApiError::bad_request("\"logs\" is a list of logs.")),
        },
        one @ Value::Object(_) => vec![one],
        _ => {
            return Err(ApiError::bad_request(
                "Send one log, or { \"logs\": [...] }.",
            ));
        }
    };
    if logs.is_empty() || logs.len() > MAX_PER_CALL {
        return Err(ApiError::bad_request(format!(
            "Send 1 to {MAX_PER_CALL} logs in a call."
        )));
    }
    Ok(logs)
}

async fn ingest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let key = caller(&state, &headers, "write").await?;
    let org = key.get_str("org").unwrap_or_default();
    let raw = listed(body)?;
    let records = &state.records;
    let module = records.module(LOGS)?;
    let keeps = settings::read(records, org).await?;
    let from = Sender {
        app: key.get_str("name").unwrap_or_default(),
        ip: client_ip(&headers),
        agent: headers.get("user-agent").and_then(|v| v.to_str().ok()),
        now: now_ms(),
    };
    let sent = raw.len();
    let read: Vec<Map<String, Value>> = raw
        .iter()
        .filter_map(|r| receive(r, &from))
        .filter_map(|v| normalize(module, &v).ok())
        .collect();
    let refused = sent - read.len();
    let word = |v: &Map<String, Value>, k: &str| {
        v.get(k)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    let ids: Vec<String> = read
        .iter()
        .map(|v| word(v, "logId"))
        .filter(|id| !id.is_empty())
        .collect();
    let mut seen: HashSet<String> = records
        .coll(LOGS)
        .distinct(
            "values.logId",
            doc! { "orgId": org, "values.logId": { "$in": ids } },
        )
        .await?
        .iter()
        .filter_map(|b| b.as_str().map(str::to_owned))
        .collect();
    let by = format!("key:{}", from.app);
    let mut rows = Vec::new();
    let mut kept = Vec::new();
    for values in read {
        let id = word(&values, "logId");
        if !keeps.keeps(&word(&values, "level")) || (!id.is_empty() && !seen.insert(id)) {
            continue;
        }
        let row = seal::token(18);
        let at = DateTime::from_millis(from.now);
        rows.push(doc! { "_id": &row, "orgId": org, "values": to_bson(&values).map_err(|e| ApiError::internal(&e))?,
            "createdAt": at, "updatedAt": at, "createdBy": &by, "updatedBy": &by, "version": 1_i64, "deletedAt": Bson::Null,
            "source": Bson::Null });
        kept.push((row, values));
    }
    let saved = rows.len();
    if saved > 0 {
        records.coll(LOGS).insert_many(rows).await?;
        report_errors(records, org, &kept, &by).await?;
        let news = json!({ "saved": saved });
        records
            .live()
            .publish(org, "arrived", news, Audience::everyone())
            .await;
    }
    used(records, &key, i64::try_from(saved).unwrap_or_default()).await?;
    let skipped = sent - refused - saved;
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({ "saved": saved, "skipped": skipped, "refused": refused })),
    ))
}

/// The same failure has the same fingerprint: numbers and ids in its message do not make it another one.
fn fingerprint(v: &Map<String, Value>) -> String {
    let word = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or_default();
    let mut shape = String::new();
    for part in word("message").split_whitespace().take(40) {
        let varies = part.chars().any(|c| c.is_ascii_digit());
        shape.push_str(if varies { "#" } else { part });
        shape.push(' ');
    }
    let what = format!(
        "{}|{}|{}|{shape}",
        word("app"),
        word("errorName"),
        word("component")
    );
    token_hash(&what)[..32].to_owned()
}

/// A saved log: its id and its values.
type Kept = (String, Map<String, Value>);

/// Tells the Tech portal which errors came, the same ones together.
async fn report_errors(records: &Records, org: &str, kept: &[Kept], by: &str) -> ApiResult<()> {
    let mut groups: BTreeMap<String, Vec<&Kept>> = BTreeMap::new();
    for log in kept.iter().filter(|(_, v)| v["level"] == "error") {
        groups.entry(fingerprint(&log.1)).or_default().push(log);
    }
    for (fingerprint, logs) in groups {
        let mut when: Vec<&str> = logs
            .iter()
            .filter_map(|(_, v)| v["occurredAt"].as_str())
            .collect();
        when.sort_unstable();
        let (id, last) = logs[logs.len() - 1];
        let mut values = json!({ "fingerprint": fingerprint, "count": logs.len(), "logId": id, "release": last["appVersion"],
            "firstSeenAt": when.first(), "lastSeenAt": when.last() });
        for k in [
            "errorName",
            "message",
            "level",
            "app",
            "platform",
            "page",
            "component",
            "environment",
            "stack",
        ] {
            values[k] = last[k].clone();
        }
        let title = last["summary"].as_str().unwrap_or_default();
        find::publish(records, org, "error-reports", title, values, by).await?;
    }
    Ok(())
}

// ---- Reading ----

#[derive(Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct Feed {
    q: String,
    level: String,
    environment: String,
    app: String,
    since: String,
    until: String,
    limit: i64,
    after: String,
}

/// Logs oldest first. `next` goes into `after` to go on from there, now or tomorrow.
async fn feed(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(f): Query<Feed>,
) -> ApiResult<Json<Value>> {
    let key = caller(&state, &headers, "read").await?;
    let org = key.get_str("org").unwrap_or_default();
    let mut filters = Vec::new();
    for (field, op, value) in [
        ("level", "eq", &f.level),
        ("environment", "eq", &f.environment),
        ("app", "eq", &f.app),
        ("occurredAt", "gte", &f.since),
        ("occurredAt", "lte", &f.until),
    ] {
        if !value.is_empty() {
            let op = op.to_owned();
            filters.push(Cond {
                op,
                ..Cond::eq(field, value)
            });
        }
    }
    let records = &state.records;
    let mut found = find::query(records.module(LOGS)?, org, &f.q, &filters)?;
    if !f.after.is_empty() {
        let place = f.after.split_once('.');
        let place = place.and_then(|(ms, id)| Some((ms.parse::<i64>().ok()?, id)));
        let (ms, id) = place.ok_or_else(|| {
            ApiError::bad_request("\"after\" is the \"next\" of the answer before.")
        })?;
        let at = DateTime::from_millis(ms);
        found.insert(
            "$or",
            vec![
                doc! { "createdAt": { "$gt": at } },
                doc! { "createdAt": at, "_id": { "$gt": id } },
            ],
        );
    }
    let limit = if f.limit == 0 {
        100
    } else {
        f.limit.clamp(1, 500)
    };
    let rows: Vec<Document> = records
        .coll(LOGS)
        .find(found)
        .sort(doc! { "createdAt": 1, "_id": 1 })
        .limit(limit)
        .await?
        .try_collect()
        .await?;
    let logs: Vec<Value> = rows
        .iter()
        .map(|d| {
            let r = RecordView::from_doc(d);
            let mut log = r.values;
            log.retain(|_, v| !v.is_null());
            log.insert("id".into(), json!(r.id));
            log.insert("storedAt".into(), json!(r.created_at));
            Value::Object(log)
        })
        .collect();
    let next = rows.last().map(|d| {
        let at = d
            .get_datetime("createdAt")
            .map_or(0, |t| t.timestamp_millis());
        format!("{at}.{}", d.get_str("_id").unwrap_or_default())
    });
    used(records, &key, 0).await?;
    let next = next.or_else(|| Some(f.after).filter(|a| !a.is_empty()));
    Ok(Json(json!({ "logs": logs, "next": next })))
}

pub fn public_router() -> Router<AppState> {
    Router::new()
        .route("/logs/v1/ingest", post(ingest))
        .route("/logs/v1/logs", get(feed))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn from() -> Sender<'static> {
        Sender {
            app: "Web shop",
            ip: Some("203.0.113.9".into()),
            agent: Some("Test/1"),
            now: instant("2026-12-12T10:00:00Z").unwrap(),
        }
    }

    #[test]
    fn secrets_are_struck_out_wherever_they_sit() {
        let mut v = json!({ "user": { "API_Key": "k", "name": "Asha" }, "list": [{ "accessToken": 5 }], "password": null });
        strike(&mut v);
        let hidden = json!({ "user": { "API_Key": STRUCK, "name": "Asha" }, "list": [{ "accessToken": STRUCK }], "password": null });
        assert_eq!(v, hidden);
        assert_eq!(
            clean_url("https://a.co/x?token=1&page=2&flag"),
            "https://a.co/x?token=[hidden]&page=2&flag"
        );
        assert_eq!(clean_url("https://a.co/x"), "https://a.co/x");
    }

    #[test]
    fn a_bare_log_is_filled_in() {
        let v = receive(&json!({ "errorName": "TypeError", "message": "x is undefined", "data": "{\"otp\":\"123456\"}" }), &from()).unwrap();
        assert_eq!(v["level"], "error");
        assert_eq!(v["app"], "Web shop");
        assert_eq!(v["summary"], "TypeError: x is undefined");
        assert_eq!(v["data"], "{\"otp\":\"[hidden]\"}");
        assert_eq!(v["ip"], "203.0.113.9");
        assert_eq!(v["occurredAt"], "2026-12-12T10:00:00Z");
        let v = receive(&json!({ "level": "trace", "page": "/home", "component": "Nav", "occurredAt": "2030-01-01T00:00:00Z", "ip": "10.0.0.1", "data": "plain" }), &from()).unwrap();
        assert_eq!(
            (v["level"].as_str(), v["summary"].as_str()),
            (Some("debug"), Some("/home / Nav"))
        );
        assert_eq!(v["occurredAt"], "2026-12-12T10:00:00Z", "not in the future");
        assert_eq!(
            (v["ip"].as_str(), v["data"].as_str()),
            (Some("10.0.0.1"), Some("plain"))
        );
        let v = receive(&json!({ "message": "Hello" }), &from()).unwrap();
        assert_eq!(
            (v["level"].as_str(), v["summary"].as_str()),
            (Some("info"), Some("Hello"))
        );
    }

    #[test]
    fn what_is_not_a_log_is_refused() {
        for bad in [
            json!("text"),
            json!({}),
            json!({ "level": "loud", "message": "x" }),
        ] {
            assert!(receive(&bad, &from()).is_none(), "{bad}");
        }
        assert!(listed(json!([])).is_err());
        assert!(listed(json!({ "logs": 1 })).is_err());
        assert!(listed(json!({ "logs": [] })).is_err());
        assert_eq!(listed(json!({ "message": "x" })).unwrap().len(), 1);
    }

    #[test]
    fn numbers_do_not_make_another_error() {
        let print = |message: &str, app: &str| {
            let v = json!({ "message": message, "app": app, "errorName": "E" });
            fingerprint(v.as_object().unwrap())
        };
        assert_eq!(print("Order 17 failed", "a"), print("Order 9 failed", "a"));
        assert_ne!(print("Order 17 failed", "a"), print("Order 17 failed", "b"));
    }
}
