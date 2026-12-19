//! Errors that are the same one, together: how often it happened, first and last, how many people it hit, in which
//! releases, and where it stands. A resolved error that happens again opens by itself; an ignored one stays quiet but
//! keeps counting. "Open a bug" tells the Tests portal by an event.
//!
//! The same store holds DashApp's own errors (`own.rs`), under the scope [`OWN`] that no organization can have.

use crate::find::{self, LOGS, iso, literal, number};
use crate::intake::Kept;
use axum::http::StatusCode;
use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::{Collection, IndexModel};
use portal_engine::calendar::add_days;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::links::token_hash;
use portal_engine::mcp::schemars;
use portal_engine::records::{RecordView, Records};
use portal_engine::values::FieldErrors;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashSet};

const TABLE: &str = "logs_groups";
const PEOPLE: &str = "logs_group_people";
const DAYS: &str = "logs_group_days";
pub const OWN: &str = "@platform";
const OPEN: &str = "open";
const RESOLVED: &str = "resolved";
const STATES: [&str; 3] = [OPEN, RESOLVED, "ignored"];
const SEVERITIES: [&str; 4] = ["low", "medium", "high", "critical"];
/// Releases and environments an error remembers, the newest ones.
const MOST: i64 = 20;
/// Days of the chart.
const CHART: i64 = 30;
const DAY_MS: i64 = 86_400_000;
/// What the newest occurrence says about the error.
const LATEST: [&str; 9] = [
    "errorName",
    "message",
    "level",
    "app",
    "platform",
    "page",
    "component",
    "environment",
    "stack",
];

fn groups(records: &Records) -> Collection<Document> {
    records.db.collection(TABLE)
}

pub async fn ensure_indexes(records: &Records) -> mongodb::error::Result<()> {
    let index = |keys: Document| IndexModel::builder().keys(keys).build();
    let listed = doc! { "scope": 1, "status": 1, "lastSeenAt": -1 };
    groups(records).create_index(index(listed)).await?;
    for table in [PEOPLE, DAYS] {
        let rows = records.db.collection::<Document>(table);
        rows.create_index(index(doc! { "group": 1 })).await?;
    }
    let of = doc! { "orgId": 1, "values.group": 1, "createdAt": -1 };
    records.coll(LOGS).create_index(index(of)).await?;
    Ok(())
}

fn key(scope: &str, print: &str) -> String {
    format!("{scope}|{print}")
}

fn word<'a>(v: &'a Map<String, Value>, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or_default()
}

/// The same failure has the same fingerprint: numbers and ids in its message do not make it another one.
pub fn fingerprint(v: &Map<String, Value>) -> String {
    let mut shape = String::new();
    for part in word(v, "message").split_whitespace().take(40) {
        let varies = part.chars().any(|c| c.is_ascii_digit());
        shape.push_str(if varies { "#" } else { part });
        shape.push(' ');
    }
    let what = format!(
        "{}|{}|{}|{shape}",
        word(v, "app"),
        word(v, "errorName"),
        word(v, "component")
    );
    token_hash(&what)[..32].to_owned()
}

/// Where an error stands after its newest logs were counted.
pub struct Standing {
    pub total: i64,
    pub people: i64,
    pub status: String,
    /// The first time ever.
    pub new: bool,
    /// It was resolved, and happened again.
    pub again: bool,
}

/// Counts `logs`, all of the same error, on it.
pub async fn count(
    records: &Records,
    scope: &str,
    print: &str,
    logs: &[&Kept],
) -> ApiResult<Standing> {
    let now = find::now_ms();
    let id = key(scope, print);
    let when: Vec<i64> = logs
        .iter()
        .map(|(_, v)| find::instant(word(v, "occurredAt")).unwrap_or(now))
        .collect();
    let first = when.iter().copied().min().unwrap_or(now);
    let last = when.iter().copied().max().unwrap_or(now);
    let sent = i64::try_from(logs.len()).unwrap_or_default();
    let (log, values) = logs[logs.len() - 1];

    let mut set = doc! { "scope": scope, "print": print, "title": word(values, "summary"), "lastLog": log, "updatedAt": DateTime::from_millis(now) };
    for k in LATEST {
        set.insert(k, word(values, k));
    }
    let all = |k: &str| -> Vec<&str> {
        let set: HashSet<&str> = logs.iter().map(|(_, v)| word(v, k)).collect();
        set.into_iter().filter(|s| !s.is_empty()).collect()
    };
    let (releases, places) = (all("appVersion"), all("environment"));
    let before = groups(records)
        .find_one_and_update(
            doc! { "_id": &id },
            doc! {
                "$set": set,
                "$setOnInsert": { "status": OPEN, "createdAt": DateTime::from_millis(now), "returns": 0_i64 },
                "$inc": { "count": sent },
                "$min": { "firstSeenAt": DateTime::from_millis(first) },
                "$max": { "lastSeenAt": DateTime::from_millis(last) },
                "$addToSet": { "releases": { "$each": &releases }, "environments": { "$each": places } },
            },
        )
        .upsert(true)
        .await?;
    if !releases.is_empty() {
        let newest = doc! { "$push": { "releases": { "$each": [], "$slice": -MOST } } };
        groups(records)
            .update_one(doc! { "_id": &id }, newest)
            .await?;
    }
    by_day(records, &id, &when).await?;
    let people = hit(records, scope, &id, logs).await?;
    let again = opens_again(records, &id, last, now).await?;
    let was = before.as_ref().and_then(|b| b.get_str("status").ok());
    Ok(Standing {
        #[allow(clippy::cast_possible_truncation)]
        total: before.as_ref().map_or(0, |b| number(b, "count") as i64) + sent,
        people,
        status: if again { OPEN } else { was.unwrap_or(OPEN) }.to_owned(),
        new: before.is_none(),
        again,
    })
}

async fn by_day(records: &Records, id: &str, when: &[i64]) -> ApiResult<()> {
    let mut days: BTreeMap<i64, i64> = BTreeMap::new();
    for at in when {
        *days.entry(at.div_euclid(DAY_MS)).or_default() += 1;
    }
    for (day, count) in days {
        let row = doc! { "$inc": { "count": count }, "$setOnInsert": { "group": id, "day": day } };
        records
            .db
            .collection::<Document>(DAYS)
            .update_one(doc! { "_id": format!("{id}|{day}") }, row)
            .upsert(true)
            .await?;
    }
    Ok(())
}

/// How many people the error hit so far. Only a hash of each is kept: it counts them and names nobody.
async fn hit(records: &Records, scope: &str, id: &str, logs: &[&Kept]) -> ApiResult<i64> {
    let table = records.db.collection::<Document>(PEOPLE);
    let people: HashSet<String> = logs
        .iter()
        .filter_map(|(_, v)| {
            let who = ["userEmail", "deviceId", "sessionId"];
            who.iter().map(|k| word(v, k)).find(|s| !s.is_empty())
        })
        .map(|who| format!("{id}|{}", &token_hash(&format!("{scope}|{who}"))[..24]))
        .collect();
    for person in &people {
        let row = doc! { "$setOnInsert": { "group": id } };
        table
            .update_one(doc! { "_id": person }, row)
            .upsert(true)
            .await?;
    }
    let all = table.count_documents(doc! { "group": id }).await?;
    let all = i64::try_from(all).unwrap_or(i64::MAX);
    let set = doc! { "$set": { "people": all } };
    groups(records).update_one(doc! { "_id": id }, set).await?;
    Ok(all)
}

/// Opens a resolved error that happened after it was resolved. One that happened before, and arrives late, does not.
async fn opens_again(records: &Records, id: &str, last: i64, now: i64) -> ApiResult<bool> {
    let done =
        doc! { "_id": id, "status": RESOLVED, "statusAt": { "$lt": DateTime::from_millis(last) } };
    let open = doc! { "$set": { "status": OPEN, "againAt": DateTime::from_millis(now) }, "$inc": { "returns": 1_i64 },
    "$unset": { "bugAt": "", "bugBy": "" } };
    let changed = groups(records).update_one(done, open).await?;
    Ok(changed.modified_count > 0)
}

// ---- Reading ----

fn shown(row: &Document) -> Value {
    let text = |k: &str| row.get_str(k).ok().filter(|s| !s.is_empty());
    let at = |k: &str| {
        let at = row.get_datetime(k).ok()?;
        Some(iso(at.timestamp_millis()))
    };
    let list = |k: &str| -> Vec<&str> {
        let all = row.get_array(k).map(Vec::as_slice).unwrap_or_default();
        all.iter().filter_map(Bson::as_str).collect()
    };
    json!({
        "id": text("print"), "title": text("title"), "errorName": text("errorName"), "message": text("message"), "app": text("app"),
        "platform": text("platform"), "page": text("page"), "component": text("component"), "status": text("status"),
        "note": text("note"), "count": number(row, "count"), "people": number(row, "people"), "returns": number(row, "returns"),
        "releases": list("releases"), "environments": list("environments"), "firstSeenAt": at("firstSeenAt"), "lastSeenAt": at("lastSeenAt"),
        "statusAt": at("statusAt"), "statusBy": text("statusBy"), "againAt": at("againAt"), "bugAt": at("bugAt"), "bugBy": text("bugBy"),
    })
}

/// Which errors to list. Everything left out stands for all of them.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Wanted {
    /// open, resolved or ignored.
    pub status: String,
    /// Words of the error, its message, page or component.
    pub q: String,
    /// One app.
    pub app: String,
    /// production, staging or development.
    pub environment: String,
    /// last (the newest first, when left out), count, people or first (the youngest errors first).
    pub sort: String,
    /// Starts at 1.
    pub page: u64,
}

pub const PAGE: i64 = 25;

fn one_of(value: &str, all: &[&str], what: &str) -> ApiResult<()> {
    if value.is_empty() || all.contains(&value) {
        return Ok(());
    }
    let all = all.join(", ");
    Err(ApiError::bad_request(format!(
        "The {what} is one of {all}."
    )))
}

/// One page of errors, with how many there are in each state and the apps they come from.
pub async fn list(records: &Records, scope: &str, w: &Wanted) -> ApiResult<Value> {
    one_of(&w.status, &STATES, "status")?;
    one_of(&w.sort, &["last", "count", "people", "first"], "order")?;
    let mut found = doc! { "scope": scope };
    for (k, v) in [("app", &w.app), ("environments", &w.environment)] {
        if !v.is_empty() {
            found.insert(k, v);
        }
    }
    if !w.q.trim().is_empty() {
        let like = doc! { "$regex": literal(w.q.trim()), "$options": "i" };
        let keys = ["title", "errorName", "message", "page", "component"];
        let any: Vec<Document> = keys.iter().map(|k| doc! { *k: &like }).collect();
        found.insert("$or", any);
    }
    let states: Vec<Document> = groups(records)
        .aggregate([
            doc! { "$match": &found },
            doc! { "$group": { "_id": "$status", "count": { "$sum": 1 } } },
        ])
        .await?
        .try_collect()
        .await?;
    let mut per: BTreeMap<&str, f64> = STATES.iter().map(|s| (*s, 0.0)).collect();
    for row in &states {
        if let Some(n) = row.get_str("_id").ok().and_then(|s| per.get_mut(s)) {
            *n = number(row, "count");
        }
    }
    if !w.status.is_empty() {
        found.insert("status", &w.status);
    }
    let order = match w.sort.as_str() {
        "count" => "count",
        "people" => "people",
        "first" => "firstSeenAt",
        _ => "lastSeenAt",
    };
    let page = w.page.clamp(1, 10_000);
    let total = groups(records).count_documents(found.clone()).await?;
    let rows: Vec<Document> = groups(records)
        .find(found)
        .sort(doc! { order: -1, "_id": 1 })
        .skip((page - 1) * PAGE.unsigned_abs())
        .limit(PAGE)
        .await?
        .try_collect()
        .await?;
    let apps = groups(records)
        .distinct("app", doc! { "scope": scope })
        .await?;
    let apps: Vec<&str> = apps
        .iter()
        .filter_map(Bson::as_str)
        .filter(|s| !s.is_empty())
        .collect();
    let items: Vec<Value> = rows.iter().map(shown).collect();
    Ok(
        json!({ "items": items, "total": total, "page": page, "pageSize": PAGE, "states": per, "apps": apps }),
    )
}

async fn one(records: &Records, scope: &str, print: &str) -> ApiResult<Document> {
    groups(records)
        .find_one(doc! { "_id": key(scope, print) })
        .await?
        .ok_or_else(|| ApiError::not_found("There is no error like that any more."))
}

/// One error with its stack, how often it happened on each of the last days, and its newest logs.
pub async fn detail(records: &Records, scope: &str, print: &str) -> ApiResult<Value> {
    let row = one(records, scope, print).await?;
    let mut out = shown(&row);
    out["stack"] = json!(row.get_str("stack").ok().filter(|s| !s.is_empty()));
    let today = find::now_ms().div_euclid(DAY_MS);
    let days: Vec<Document> = records
        .db
        .collection::<Document>(DAYS)
        .find(doc! { "group": key(scope, print), "day": { "$gt": today - CHART } })
        .await?
        .try_collect()
        .await?;
    let counted = |day: i64| {
        let of = days.iter().find(|d| d.get_i64("day") == Ok(day));
        of.map_or(0.0, |d| number(d, "count"))
    };
    let chart: Vec<Value> = (today - CHART + 1..=today)
        .map(|day| json!({ "day": add_days("1970-01-01", day), "count": counted(day) }))
        .collect();
    out["days"] = json!(chart);
    let logs: Vec<Document> = records
        .coll(LOGS)
        .find(doc! { "orgId": scope, "deletedAt": Bson::Null, "values.group": print })
        .sort(doc! { "createdAt": -1 })
        .limit(10)
        .await?
        .try_collect()
        .await?;
    let logs: Vec<Value> = logs
        .iter()
        .map(|d| {
            let r = RecordView::from_doc(d);
            let of = |k: &str| r.values.get(k).cloned().unwrap_or_default();
            let at = r.values.get("occurredAt").filter(|v| !v.is_null());
            json!({ "id": r.id, "at": at.cloned().unwrap_or_else(|| json!(r.created_at)), "page": of("page"),
                "environment": of("environment"), "release": of("appVersion") })
        })
        .collect();
    out["logs"] = json!(logs);
    Ok(out)
}

// ---- Deciding ----

/// What somebody decided about an error.
#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(deny_unknown_fields)]
pub struct Decision {
    /// open, resolved (opens again by itself when it happens again) or ignored (stays quiet).
    pub status: String,
    /// Why, or what fixed it; at most 500 characters.
    #[serde(default)]
    pub note: String,
}

/// Sets where an error stands.
pub async fn decide(
    records: &Records,
    scope: &str,
    print: &str,
    d: &Decision,
    by: &str,
) -> ApiResult<Value> {
    let mut wrong = FieldErrors::new();
    if !STATES.contains(&d.status.as_str()) {
        wrong.insert("status".into(), "Choose open, resolved or ignored.".into());
    }
    let note = crate::mask::text(d.note.trim());
    if note.chars().count() > 500 {
        wrong.insert("note".into(), "Use at most 500 characters.".into());
    }
    if !wrong.is_empty() {
        return Err(ApiError::invalid(wrong));
    }
    one(records, scope, print).await?;
    let set = doc! { "$set": { "status": &d.status, "note": note, "statusAt": DateTime::now(), "statusBy": by } };
    groups(records)
        .update_one(doc! { "_id": key(scope, print) }, set)
        .await?;
    let out = one(records, scope, print).await?;
    if scope != OWN {
        let title = out.get_str("title").unwrap_or_default();
        let values =
            json!({ "fingerprint": print, "status": d.status, "app": out.get_str("app").ok() });
        find::publish(records, scope, "error-decisions", title, values, by).await?;
    }
    Ok(shown(&out))
}

/// A bug to raise for an error.
#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
#[schemars(crate = "portal_engine::mcp::schemars")]
#[serde(default, deny_unknown_fields)]
pub struct BugAsk {
    /// What the bug is called; the error's own line when left out.
    pub title: String,
    /// low, medium (when left out), high or critical.
    pub severity: String,
    /// What somebody should know.
    pub description: String,
}

/// Asks the Tests portal of `org` for a bug of this error, once until it is resolved and happens again.
pub async fn ask_for_bug(
    records: &Records,
    (scope, org): (&str, &str),
    print: &str,
    ask: &BugAsk,
    by: &str,
) -> ApiResult<Value> {
    let mut wrong = FieldErrors::new();
    if !ask.severity.is_empty() && !SEVERITIES.contains(&ask.severity.as_str()) {
        let say = "Choose low, medium, high or critical.";
        wrong.insert("severity".into(), say.into());
    }
    if ask.title.chars().count() > 180 {
        wrong.insert("title".into(), "Use at most 180 characters.".into());
    }
    if ask.description.chars().count() > 2000 {
        let say = "Use at most 2,000 characters.";
        wrong.insert("description".into(), say.into());
    }
    if !wrong.is_empty() {
        return Err(ApiError::invalid(wrong));
    }
    let row = one(records, scope, print).await?;
    let mine = doc! { "_id": key(scope, print), "bugAt": { "$exists": false } };
    let set = doc! { "$set": { "bugAt": DateTime::now(), "bugBy": by } };
    if groups(records).update_one(mine, set).await?.modified_count == 0 {
        let say = "Somebody already opened a bug for this error. It is in the Tests portal.";
        return Err(ApiError::new(StatusCode::CONFLICT, say));
    }
    let of = |k: &str| row.get_str(k).unwrap_or_default();
    let title = if ask.title.trim().is_empty() {
        of("title")
    } else {
        ask.title.trim()
    };
    let severity = if ask.severity.is_empty() {
        "medium"
    } else {
        &ask.severity
    };
    let release = row.get_array("releases").ok().and_then(|r| r.last());
    let values = json!({
        "title": title, "description": ask.description.trim(), "severity": severity, "reportedBy": by, "app": of("app"), "page": of("page"),
        "component": of("component"), "environment": of("environment"), "release": release.and_then(Bson::as_str), "fingerprint": print,
        "error": format!("{}\n{}", of("message"), of("stack")).trim(), "count": number(&row, "count"), "people": number(&row, "people"),
    });
    find::publish(records, org, "bug-requests", title, values, by).await?;
    Ok(shown(&one(records, scope, print).await?))
}

/// Forgets errors not seen for `days`, with their days and people.
pub async fn forget(records: &Records, scope: &str, days: i64) -> ApiResult<()> {
    if days <= 0 {
        return Ok(());
    }
    let since = DateTime::from_millis(find::now_ms() - days * DAY_MS);
    let old = groups(records)
        .distinct(
            "_id",
            doc! { "scope": scope, "lastSeenAt": { "$lt": since } },
        )
        .await?;
    for table in [PEOPLE, DAYS] {
        let of = doc! { "group": { "$in": &old } };
        let rows = records.db.collection::<Document>(table);
        rows.delete_many(of).await?;
    }
    groups(records)
        .delete_many(doc! { "_id": { "$in": old } })
        .await?;
    Ok(())
}

// ---- For the alert rules ----

/// Errors seen for the first time, or again after they were resolved, from `from` until `to`; ignored ones do not count.
pub async fn fresh(
    records: &Records,
    org: &str,
    (app, environment): (&str, &str),
    from: i64,
    to: i64,
) -> ApiResult<u64> {
    let span = doc! { "$gt": DateTime::from_millis(from), "$lte": DateTime::from_millis(to) };
    let mut found = doc! { "scope": org, "status": OPEN, "$or": [{ "createdAt": &span }, { "againAt": &span }] };
    for (k, v) in [("app", app), ("environments", environment)] {
        if !v.is_empty() {
            found.insert(k, v);
        }
    }
    Ok(groups(records).count_documents(found).await?)
}

/// The ignored errors: no rule counts them.
pub async fn ignored(records: &Records, org: &str) -> ApiResult<Vec<Bson>> {
    let of = doc! { "scope": org, "status": "ignored" };
    Ok(groups(records).distinct("print", of).await?)
}

/// What an error is called.
pub async fn title(records: &Records, org: &str, print: &str) -> String {
    let row = one(records, org, print).await.ok();
    row.and_then(|r| r.get_str("title").ok().map(str::to_owned))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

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
