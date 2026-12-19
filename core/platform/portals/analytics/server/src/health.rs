//! Whether tracking works: per source and day, what was taken, what was left out and why, and what was refused; which
//! sources went quiet; and the register of every event name seen, with the words people gave it. Counted as batches
//! arrive, in one small document per source and day: nothing about a visitor is kept in it.

use crate::audit;
use crate::ingest::is_event_name;
use crate::period::{DAY_MS, PeriodQuery, day_key, iso};
use crate::routes::{manager, scope, window_json};
use crate::settings;
use crate::store::{self, EVENTS, KEYS, SESSIONS, int, ms, s};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, put};
use axum::{Json, Router};
use futures::TryStreamExt;
use mongodb::Database;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::calendar::add_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::Records;
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

pub const DAYS: &str = "_ingest_days";
pub const NAMES: &str = "_event_names";
/// The days a count is kept: a year and the one it is compared with.
const KEEP_DAYS: i64 = 800;
/// A source that sent before and nothing for this long went quiet.
const QUIET_MS: i64 = DAY_MS;
/// The most names one organization's register holds: a key is public, and its names are made up by whoever uses it.
const MAX_NAMES: u64 = 500;
const MAX_WORDS: usize = 300;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/analytics/tracking-health", get(health))
        .route("/o/{org}/analytics/event-names", get(names))
        .route("/o/{org}/analytics/event-names/{name}", put(describe))
}

/// Why events were answered and not stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Left {
    /// Tracking is stopped.
    Off,
    /// The visitor's browser asks not to be tracked.
    Asked,
    Robot,
    /// The event or its page is on the list of what is left out.
    Excluded,
    /// The visitor is not in the sample.
    Sampled,
    /// Too old, or about nobody.
    Unusable,
}

pub const LEFT: [(Left, &str); 6] = [
    (Left::Off, "off"),
    (Left::Asked, "asked"),
    (Left::Robot, "robot"),
    (Left::Excluded, "excluded"),
    (Left::Sampled, "sampled"),
    (Left::Unusable, "unusable"),
];

/// What became of one batch.
#[derive(Debug, Default)]
pub struct Tally {
    pub accepted: usize,
    pub duplicates: usize,
    pub left: HashMap<Left, usize>,
}

async fn count(db: &Database, org: &str, source: &str, now: i64, inc: Document, last: bool) {
    let day = day_key(now, 0);
    let mut change =
        doc! { "$inc": inc, "$setOnInsert": { "orgId": org, "sourceId": source, "day": &day } };
    if last {
        change.insert("$max", doc! { "lastAt": DateTime::from_millis(now) });
    }
    let saved = store::coll(db, DAYS)
        .update_one(doc! { "_id": format!("{org}|{source}|{day}") }, change)
        .upsert(true)
        .await;
    // A count that fails must not cost the events it counts.
    if let Err(e) = saved {
        tracing::warn!(error = %e, org, "counting a batch failed");
    }
}

pub async fn record(db: &Database, org: &str, source: &str, now: i64, t: &Tally) {
    let mut inc =
        doc! { "batches": 1_i64, "accepted": t.accepted as i64, "duplicates": t.duplicates as i64 };
    for (why, key) in LEFT {
        if let Some(n) = t.left.get(&why).filter(|n| **n > 0) {
            inc.insert(format!("left.{key}"), *n as i64);
        }
    }
    count(db, org, source, now, inc, t.accepted > 0).await;
}

pub async fn refused(db: &Database, org: &str, source: &str, now: i64, why: &str) {
    let mut inc = Document::new();
    inc.insert(format!("refused.{why}"), 1_i64);
    count(db, org, source, now, inc, false).await;
}

/// Notes the event names of a stored batch: when each was first and last seen.
pub async fn note_names(db: &Database, org: &str, names: &HashSet<&str>, now: i64) {
    let c = store::coll(db, NAMES);
    let at = DateTime::from_millis(now);
    for name in names {
        let id = doc! { "_id": format!("{org}|{name}") };
        let seen = c
            .update_one(
                id.clone(),
                doc! { "$max": { "lastAt": at }, "$min": { "firstAt": at } },
            )
            .await;
        let saved = match seen {
            Ok(r) if r.matched_count > 0 => continue,
            Ok(_) => {
                let full = c
                    .count_documents(doc! { "orgId": org })
                    .limit(MAX_NAMES)
                    .await
                    .is_ok_and(|n| n >= MAX_NAMES);
                if full {
                    return;
                }
                let first = doc! { "orgId": org, "name": name, "description": "", "firstAt": at, "lastAt": at };
                c.update_one(id, doc! { "$setOnInsert": first })
                    .upsert(true)
                    .await
            }
            Err(e) => Err(e),
        };
        if let Err(e) = saved {
            tracing::warn!(error = %e, org, "noting an event name failed");
        }
    }
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    store::coll(db, DAYS)
        .create_index(store::index(doc! { "orgId": 1, "day": 1 }, false))
        .await?;
    store::coll(db, NAMES)
        .create_index(store::index(doc! { "orgId": 1, "name": 1 }, true))
        .await?;
    Ok(())
}

/// Counts older than anybody can ask for go.
pub async fn sweep(db: &Database, org: &str, now: i64) -> Result<(), mongodb::error::Error> {
    let cutoff = add_days(&day_key(now, 0), -KEEP_DAYS);
    store::coll(db, DAYS)
        .delete_many(doc! { "orgId": org, "day": { "$lt": cutoff } })
        .await?;
    Ok(())
}

// ---- The report ----

fn group(d: &Document, k: &str) -> Vec<(String, i64)> {
    d.get_document(k)
        .map(|g| g.keys().map(|why| (why.clone(), int(g, why))).collect())
        .unwrap_or_default()
}

/// What state a source is in, from when its last event was stored.
pub fn state_of(status: &str, last: Option<i64>, now: i64) -> &'static str {
    match last {
        _ if status == "paused" => "paused",
        None => "waiting",
        Some(at) if now - at >= QUIET_MS => "quiet",
        Some(_) => "ok",
    }
}

/// When each source last had an event stored. One that sent only before the counts began is known by its keys.
async fn last_stored(
    db: &Database,
    org: &str,
) -> Result<HashMap<String, i64>, mongodb::error::Error> {
    let mut seen = HashMap::new();
    for (name, field) in [(KEYS, "lastUsedAt"), (DAYS, "lastAt")] {
        let newest = format!("${field}");
        let rows: Vec<Document> = store::coll(db, name)
            .aggregate([
                doc! { "$match": { "orgId": org } },
                doc! { "$group": { "_id": "$sourceId", "last": { "$max": newest } } },
                doc! { "$match": { "last": { "$ne": Bson::Null } } },
            ])
            .await?
            .try_collect()
            .await?;
        seen.extend(rows.iter().map(|r| (s(r, "_id"), ms(r, "last"))));
    }
    Ok(seen)
}

async fn versions_of(
    db: &Database,
    org: &str,
    (from, to): (i64, i64),
) -> Result<HashMap<String, Vec<Value>>, mongodb::error::Error> {
    let rows: Vec<Document> = store::coll(db, SESSIONS)
        .aggregate([
            doc! { "$match": { "orgId": org, "startedAt": { "$gte": DateTime::from_millis(from), "$lt": DateTime::from_millis(to) }, "appVersion": { "$gt": "" } } },
            doc! { "$group": { "_id": { "s": "$sourceId", "v": "$appVersion" }, "sessions": { "$sum": 1 }, "events": { "$sum": "$events" }, "errors": { "$sum": "$errorCount" }, "last": { "$max": "$endedAt" } } },
            doc! { "$sort": { "last": -1, "_id.v": -1 } },
            doc! { "$limit": 500 },
        ])
        .await?
        .try_collect()
        .await?;
    let mut out: HashMap<String, Vec<Value>> = HashMap::new();
    for r in &rows {
        let Ok(id) = r.get_document("_id") else {
            continue;
        };
        let list = out.entry(s(id, "s")).or_default();
        if list.len() < 10 {
            list.push(json!({ "version": s(id, "v"), "sessions": int(r, "sessions"), "events": int(r, "events"), "errors": int(r, "errors"), "lastAt": iso(ms(r, "last")) }));
        }
    }
    Ok(out)
}

#[derive(Default)]
struct Sums {
    accepted: i64,
    duplicates: i64,
    left: HashMap<String, i64>,
    refused: HashMap<String, i64>,
}

impl Sums {
    fn add(&mut self, d: &Document) {
        self.accepted += int(d, "accepted");
        self.duplicates += int(d, "duplicates");
        for (into, k) in [(&mut self.left, "left"), (&mut self.refused, "refused")] {
            for (why, n) in group(d, k) {
                *into.entry(why).or_default() += n;
            }
        }
    }

    fn json(&self) -> Value {
        json!({ "accepted": self.accepted, "duplicates": self.duplicates, "left": self.left, "refused": self.refused })
    }
}

/// Every source with its state, and what became of its batches in the period (its days are UTC days).
pub async fn report(records: &Records, org: &str, q: &PeriodQuery) -> ApiResult<Value> {
    let db = &records.db;
    let (w, _) = scope(db, org, q).await?;
    let now = store::now();
    let (first, last) = (day_key(w.from, 0), day_key(w.to - 1, 0));
    let rows: Vec<Document> = store::coll(db, DAYS)
        .find(doc! { "orgId": org, "day": { "$gte": &first, "$lte": &last } })
        .await?
        .try_collect()
        .await?;
    let seen = last_stored(db, org).await?;
    let mut sums: HashMap<String, Sums> = HashMap::new();
    let mut all = Sums::default();
    let mut days: HashMap<String, (i64, i64, i64)> = HashMap::new();
    for d in &rows {
        sums.entry(s(d, "sourceId")).or_default().add(d);
        all.add(d);
        let day = days.entry(s(d, "day")).or_default();
        day.0 += int(d, "accepted");
        day.1 += group(d, "left").iter().map(|g| g.1).sum::<i64>();
        day.2 += group(d, "refused").iter().map(|g| g.1).sum::<i64>();
    }
    let versions = versions_of(db, org, (w.from, w.to)).await?;
    let sources: Vec<Document> = records
        .coll("sources")
        .find(doc! { "orgId": org, "deletedAt": Bson::Null })
        .sort(doc! { "values.name": 1 })
        .await?
        .try_collect()
        .await?;
    let none = Document::new();
    let sources: Vec<Value> = sources
        .iter()
        .map(|d| {
            let id = s(d, "_id");
            let v = d.get_document("values").unwrap_or(&none);
            let last = seen.get(&id).copied();
            let mut out = sums
                .get(&id)
                .map_or_else(|| Sums::default().json(), Sums::json);
            out["id"] = json!(id);
            out["name"] = json!(s(v, "name"));
            out["kind"] = json!(s(v, "kind"));
            out["state"] = json!(state_of(&s(v, "status"), last, now));
            out["lastAt"] = json!(last.map(iso));
            out["versions"] = json!(versions.get(&id).cloned().unwrap_or_default());
            out
        })
        .collect();
    let mut list = Vec::new();
    let mut day = first;
    while day <= last {
        list.push(day.clone());
        day = add_days(&day, 1);
    }
    let line = |f: fn(&(i64, i64, i64)) -> i64| -> Vec<i64> {
        list.iter().map(|d| days.get(d).map_or(0, f)).collect()
    };
    Ok(json!({
        "window": window_json(&w),
        "collecting": settings::load(db, org).await?.collecting,
        "total": all.json(),
        // False before the first batch was counted: the figures are unknown then, not zero.
        "measured": !rows.is_empty(),
        "days": list,
        "accepted": line(|d| d.0), "left": line(|d| d.1), "refused": line(|d| d.2),
        "sources": sources,
    }))
}

async fn health(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Query(q): Query<PeriodQuery>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    Ok(Json(report(&state.records, &org, &q).await?))
}

// ---- The register of event names ----

/// Every event name with its description, when it was first and last seen and how often in the last 30 days.
pub async fn names_of(db: &Database, org: &str) -> ApiResult<Value> {
    let now = store::now();
    let rules = settings::load(db, org).await?;
    let known: Vec<Document> = store::coll(db, NAMES)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await?;
    let recent: Vec<Document> = store::coll(db, EVENTS)
        .aggregate([
            doc! { "$match": { "orgId": org, "occurredAt": { "$gte": DateTime::from_millis(now - 30 * DAY_MS) } } },
            doc! { "$group": { "_id": "$eventName", "count": { "$sum": 1 }, "first": { "$min": "$occurredAt" }, "last": { "$max": "$occurredAt" } } },
            doc! { "$sort": { "count": -1 } },
            doc! { "$limit": MAX_NAMES as i64 },
        ])
        .await?
        .try_collect()
        .await?;
    // (description, first, last, count): events stored before the register began are known by their events only.
    let mut all: HashMap<String, (String, i64, i64, i64)> = known
        .iter()
        .map(|d| {
            let at = (s(d, "description"), ms(d, "firstAt"), ms(d, "lastAt"), 0);
            (s(d, "name"), at)
        })
        .collect();
    for d in &recent {
        let (first, last) = (ms(d, "first"), ms(d, "last"));
        let e = all
            .entry(s(d, "_id"))
            .or_insert((String::new(), first, last, 0));
        (e.1, e.2, e.3) = (e.1.min(first), e.2.max(last), int(d, "count"));
    }
    let mut list: Vec<(String, (String, i64, i64, i64))> = all.into_iter().collect();
    list.sort_by(|a, b| a.0.cmp(&b.0));
    let names: Vec<Value> = list
        .iter()
        .map(|(name, (words, first, last, count))| {
            json!({
                "name": name, "description": words, "firstAt": iso(*first), "lastAt": iso(*last), "count": count,
                "goal": rules.goal_events.contains(name), "excluded": rules.excluded_events.contains(name),
            })
        })
        .collect();
    Ok(json!({ "names": names }))
}

async fn names(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    state.org(&headers, &org).await?;
    Ok(Json(names_of(&state.records.db, &org).await?))
}

/// Says what an event means; only one that was seen can be described.
pub async fn describe_name(
    records: &Records,
    org: &str,
    by: &str,
    name: &str,
    words: &str,
) -> ApiResult<Value> {
    let words = words.trim();
    let mut e = FieldErrors::new();
    if !is_event_name(name) {
        e.insert(
            "name".into(),
            "Use an event name in snake_case, like sign_up.".into(),
        );
    }
    if words.chars().count() > MAX_WORDS {
        e.insert(
            "description".into(),
            format!("Use at most {MAX_WORDS} characters."),
        );
    }
    if !e.is_empty() {
        return Err(ApiError::invalid(e));
    }
    let db = &records.db;
    let c = store::coll(db, NAMES);
    let id = format!("{org}|{name}");
    if c.find_one(doc! { "_id": &id }).await?.is_none() {
        if c.count_documents(doc! { "orgId": org }).await? >= MAX_NAMES {
            return Err(ApiError::bad_request(format!(
                "The register is full: it holds {MAX_NAMES} event names."
            )));
        }
        let first = store::coll(db, EVENTS)
            .find_one(doc! { "orgId": org, "eventName": name })
            .sort(doc! { "occurredAt": 1 })
            .await?;
        if first.is_none() {
            return Err(ApiError::not_found("No event by that name has been seen."));
        }
        let at = first.as_ref().map_or(0, |d| ms(d, "occurredAt"));
        let at = DateTime::from_millis(at);
        c.update_one(
            doc! { "_id": &id },
            doc! { "$setOnInsert": { "orgId": org, "name": name, "firstAt": at, "lastAt": at } },
        )
        .upsert(true)
        .await?;
    }
    c.update_one(
        doc! { "_id": &id },
        doc! { "$set": { "description": words, "updatedBy": by, "updatedAt": DateTime::now() } },
    )
    .await?;
    let told = json!({ "description": words });
    audit::publish(records, org, by, "event-names.updated", (name, name), told).await;
    Ok(json!({ "name": name, "description": words }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Words {
    #[serde(default)]
    description: String,
}

async fn describe(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, name)): Path<(String, String)>,
    Json(body): Json<Words>,
) -> ApiResult<Json<Value>> {
    let user = manager(&state, &headers, &org, "describe events").await?;
    let said = &body.description;
    Ok(Json(
        describe_name(&state.records, &org, &user.email, &name, said).await?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_a_quiet_source_from_one_that_never_sent() {
        let now = 10 * DAY_MS;
        assert_eq!(state_of("active", None, now), "waiting");
        assert_eq!(state_of("active", Some(now - 1000), now), "ok");
        assert_eq!(state_of("active", Some(now - DAY_MS), now), "quiet");
        assert_eq!(state_of("paused", Some(now), now), "paused");
    }
}
