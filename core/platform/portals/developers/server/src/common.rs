//! What every part of this portal uses: module names, who may manage, times, and quiet rows. A quiet row (a log line, a
//! delivery) is stored like any record, so lists, filters and figures read it, but no event is sent for it: a log of
//! calls must not make more events than the calls it describes.

use axum::http::HeaderMap;
use mongodb::IndexModel;
use mongodb::bson::{Bson, DateTime, Document, doc, to_bson};
use mongodb::options::IndexOptions;
use portal_engine::auth::User;
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::records::{RecordView, Records};
use portal_engine::tenancy::{self, OrgAccess};
use portal_engine::values::normalize;
use serde_json::{Map, Value};
use std::time::Duration;

pub const KEYS: &str = "api-keys";
pub const CLIENTS: &str = "api-clients";
pub const REQUESTS: &str = "api-requests";
pub const HOOKS: &str = "webhooks";
pub const DELIVERIES: &str = "webhook-deliveries";
pub const INCOMING: &str = "incoming-events";
pub const LOGS: &str = "integration-logs";
/// Where key hashes live: `{ _id: hash, org, key: <api-keys record id>, at }`. Never returned by any route.
pub const HASHES: &str = "_api_key_hashes";
/// The event feed: `{ _id: <org>|<event id>, org, type, body, at }`, a week of it.
pub const FEED: &str = "_api_events";
/// Sealed signing secrets: `{ _id: <webhook id>, org, sealed }`. Never returned by any route.
pub const SECRETS: &str = "_webhook_secrets";

/// How long logs and deliveries are kept.
pub const KEEP_LOGS: Duration = Duration::from_secs(180 * 86_400);
/// How long the event feed is kept.
pub const KEEP_FEED: Duration = Duration::from_secs(7 * 86_400);

pub fn now() -> String {
    iso(DateTime::now())
}

pub fn iso(at: DateTime) -> String {
    at.try_to_rfc3339_string().unwrap_or_default()
}

pub fn today() -> String {
    now().chars().take(10).collect()
}

pub fn text<'a>(values: &'a Map<String, Value>, key: &str) -> &'a str {
    values.get(key).and_then(Value::as_str).unwrap_or_default()
}

/// A whole number of a record; 0 when it has none.
pub fn whole(values: &Map<String, Value>, key: &str) -> i64 {
    #[allow(clippy::cast_possible_truncation)]
    let n = values.get(key).and_then(Value::as_f64).unwrap_or_default() as i64;
    n
}

/// The texts of a list field.
pub fn words(values: &Map<String, Value>, key: &str) -> Vec<String> {
    let list = values.get(key).and_then(Value::as_array);
    list.into_iter()
        .flatten()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect()
}

/// At most `max` characters, with an ellipsis when something was cut.
pub fn short(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_owned();
    }
    let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// One line, for text fields that take no line breaks.
pub fn line(s: &str, max: usize) -> String {
    short(&s.split_whitespace().collect::<Vec<_>>().join(" "), max)
}

/// The signed-in person, when they are an owner or admin of the organization.
pub async fn manager(
    state: &AppState,
    headers: &HeaderMap,
    org: &str,
) -> ApiResult<(User, OrgAccess)> {
    let (user, access) = state.org(headers, org).await?;
    if !(user.admin || matches!(access.role.as_str(), "owner" | "admin")) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can manage API keys, clients and webhooks.",
        ));
    }
    Ok((user, access))
}

/// The organization's name, when it exists and is active.
pub async fn active_org(records: &Records, org: &str) -> ApiResult<Option<String>> {
    let active =
        doc! { "_id": org, "$or": [{ "status": "active" }, { "status": { "$exists": false } }] };
    let found = records
        .db
        .collection::<Document>(tenancy::ORGS)
        .find_one(active)
        .await?;
    Ok(found.map(|o| o.get_str("name").unwrap_or(org).to_owned()))
}

/// A record that is not deleted.
pub async fn live(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
) -> ApiResult<Option<RecordView>> {
    let found = records.get(org, module, id).await?;
    Ok(found.filter(|r| r.deleted_at.is_none()))
}

/// Only the fields the module has now: older records may hold fields that are gone.
pub fn known(
    records: &Records,
    module: &str,
    values: &Map<String, Value>,
) -> ApiResult<Map<String, Value>> {
    let module = records.module(module)?;
    Ok(values
        .iter()
        .filter(|(k, _)| module.field(k).is_some())
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect())
}

fn is_duplicate(e: &mongodb::error::Error) -> bool {
    use mongodb::error::{ErrorKind, WriteFailure};
    matches!(&*e.kind, ErrorKind::Write(WriteFailure::WriteError(w)) if w.code == 11000)
}

/// Stores a quiet row with `extra` beside its values. False when a row with this id is there already.
pub async fn put(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    values: &Map<String, Value>,
    by: &str,
    extra: Document,
) -> ApiResult<bool> {
    let values = normalize(records.module(module)?, values).map_err(ApiError::invalid)?;
    let values = to_bson(&values).map_err(|e| ApiError::internal(&e))?;
    let at = DateTime::now();
    let mut row = doc! {
        "_id": id, "orgId": org, "values": values, "createdAt": at, "updatedAt": at, "createdBy": by,
        "updatedBy": by, "version": 1_i64, "deletedAt": Bson::Null, "source": Bson::Null,
    };
    row.extend(extra);
    match records.coll(module).insert_one(row).await {
        Ok(_) => Ok(true),
        Err(e) if is_duplicate(&e) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

/// Sets values of a record without a new version or an event: counters and "last used" times.
pub async fn stamp(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    set: Document,
) -> ApiResult<()> {
    let mut values = Document::new();
    for (key, value) in set {
        values.insert(format!("values.{key}"), value);
    }
    records
        .coll(module)
        .update_one(doc! { "_id": id, "orgId": org }, doc! { "$set": values })
        .await?;
    Ok(())
}

fn index(keys: Document) -> IndexModel {
    IndexModel::builder().keys(keys).build()
}

fn kept(field: &str, long: Duration) -> IndexModel {
    let options = IndexOptions::builder().expire_after(long).build();
    IndexModel::builder()
        .keys(doc! { field: 1 })
        .options(options)
        .build()
}

pub async fn ensure_indexes(records: &Records) -> mongodb::error::Result<()> {
    let table = |name: &str| records.db.collection::<Document>(name);
    table(HASHES)
        .create_index(index(doc! { "org": 1, "key": 1 }))
        .await?;
    table(FEED)
        .create_index(index(doc! { "org": 1, "at": 1, "_id": 1 }))
        .await?;
    table(FEED).create_index(kept("at", KEEP_FEED)).await?;
    for module in [REQUESTS, LOGS, DELIVERIES] {
        records
            .coll(module)
            .create_index(kept("createdAt", KEEP_LOGS))
            .await?;
    }
    for module in [REQUESTS, LOGS] {
        records
            .coll(module)
            .create_index(index(
                doc! { "orgId": 1, "values.kind": 1, "createdAt": -1 },
            ))
            .await?;
    }
    records
        .coll(DELIVERIES)
        .create_index(index(doc! { "due": 1 }))
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn texts_are_cut_and_put_on_one_line() {
        assert_eq!(short("héllo", 5), "héllo");
        assert_eq!(short("héllo!", 5), "héll…");
        assert_eq!(line("a\n  b\tc", 20), "a b c");
    }

    #[test]
    fn values_are_read_with_a_default() {
        let v = json!({ "n": 2.0, "t": "x", "l": ["a", 1, "b"] });
        let v = v.as_object().unwrap();
        assert_eq!((whole(v, "n"), whole(v, "gone")), (2, 0));
        assert_eq!((text(v, "t"), text(v, "n")), ("x", ""));
        assert_eq!(words(v, "l"), ["a", "b"]);
        assert!(words(v, "t").is_empty());
    }
}
