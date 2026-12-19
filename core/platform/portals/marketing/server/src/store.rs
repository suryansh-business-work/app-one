//! Typed documents of the portal's own collections, for what is not a record: competitors, website campaigns, seasonal
//! looks. Every read and write names the organization, and a change needs the revision it started from.

use crate::common::conflict;
use crate::util::{instant, now_ms};
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub trait Kept: Serialize + DeserializeOwned + Clone + Send + Sync + Unpin {
    const COLL: &'static str;
    /// The answer to an id that is not there.
    const GONE: &'static str;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(bound(deserialize = "T: DeserializeOwned"))]
pub struct Row<T> {
    #[serde(rename = "_id")]
    pub id: String,
    #[serde(rename = "orgId")]
    pub org: String,
    /// Goes up by one with every change.
    pub rev: i64,
    pub by: String,
    /// When it was made and last changed.
    pub at: i64,
    pub updated: i64,
    pub data: T,
}

impl<T: Kept> Row<T> {
    /// The document with its id, revision and times beside its own values.
    pub fn json(&self) -> Value {
        let mut v = json!(self.data);
        v["id"] = json!(self.id);
        v["rev"] = json!(self.rev);
        v["by"] = json!(self.by);
        v["createdAt"] = json!(instant(self.at));
        v["updatedAt"] = json!(instant(self.updated));
        v
    }
}

fn coll<T: Kept>(records: &Records) -> Collection<Row<T>> {
    records.db.collection(T::COLL)
}

/// The documents of an organization that match, newest first.
pub async fn find<T: Kept>(
    records: &Records,
    org: &str,
    filter: Document,
) -> ApiResult<Vec<Row<T>>> {
    let mut f = filter;
    f.insert("orgId", org);
    Ok(coll::<T>(records)
        .find(f)
        .sort(doc! { "at": -1, "_id": 1 })
        .await?
        .try_collect()
        .await?)
}

/// One document, or 404.
pub async fn get<T: Kept>(records: &Records, org: &str, id: &str) -> ApiResult<Row<T>> {
    coll::<T>(records)
        .find_one(doc! { "_id": id, "orgId": org })
        .await?
        .ok_or_else(|| ApiError::not_found(T::GONE))
}

pub async fn add<T: Kept>(records: &Records, org: &str, data: T, by: &str) -> ApiResult<Row<T>> {
    let now = now_ms();
    let row = Row {
        id: uuid::Uuid::new_v4().simple().to_string(),
        org: org.to_owned(),
        rev: 1,
        by: by.to_owned(),
        at: now,
        updated: now,
        data,
    };
    coll::<T>(records).insert_one(&row).await?;
    Ok(row)
}

/// Writes a row back; 409 when someone else changed it since it was read.
pub async fn put<T: Kept>(records: &Records, row: &Row<T>) -> ApiResult<Row<T>> {
    let next = Row {
        rev: row.rev + 1,
        updated: now_ms(),
        ..row.clone()
    };
    let done = coll::<T>(records)
        .replace_one(
            doc! { "_id": &row.id, "orgId": &row.org, "rev": row.rev },
            &next,
        )
        .await?;
    if done.matched_count == 0 {
        return Err(conflict(
            "This was changed a moment ago. Reload it and try again.",
        ));
    }
    Ok(next)
}

/// Refuses a change that started from an older revision (none given: the caller did not look).
pub fn fresh<T>(row: &Row<T>, rev: Option<i64>) -> ApiResult<()> {
    match rev {
        Some(r) if r != row.rev => Err(conflict(
            "This was changed a moment ago. Reload it and try again.",
        )),
        _ => Ok(()),
    }
}

/// Deletes the documents of an organization that match; returns how many.
pub async fn remove(
    records: &Records,
    org: &str,
    collection: &str,
    filter: Document,
) -> ApiResult<u64> {
    let mut f = filter;
    f.insert("orgId", org);
    Ok(records
        .db
        .collection::<Document>(collection)
        .delete_many(f)
        .await?
        .deleted_count)
}
