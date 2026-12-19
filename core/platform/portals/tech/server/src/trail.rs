//! What happened to a thing, line by line (`tech_trail`): the steps of an account deletion and of a report, and who
//! opened the sign-in log. Records keep no history of their own, so what people must be able to look up is here.

use crate::clock::format;
use crate::monitors::whole;
use futures::TryStreamExt;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::{Collection, Database, IndexModel};
use portal_engine::error::ApiResult;
use portal_engine::records::Records;
use serde_json::{Value, json};

const TRAIL: &str = "tech_trail";
/// Lines shown of one thing.
const SHOWN: i64 = 200;

fn table(records: &Records) -> Collection<Document> {
    records.db.collection(TRAIL)
}

pub async fn ensure_indexes(db: &Database) -> mongodb::error::Result<()> {
    let keys = doc! { "orgId": 1, "thing": 1, "at": -1 };
    db.collection::<Document>(TRAIL)
        .create_index(IndexModel::builder().keys(keys).build())
        .await?;
    Ok(())
}

pub async fn note(
    records: &Records,
    org: &str,
    thing: &str,
    what: &str,
    by: &str,
) -> ApiResult<()> {
    table(records)
        .insert_one(doc! {
            "_id": portal_engine::seal::token(12), "orgId": org, "thing": thing, "what": what, "by": by, "at": DateTime::now(),
        })
        .await?;
    Ok(())
}

/// The lines of a thing, newest first.
pub async fn of(records: &Records, org: &str, thing: &str) -> ApiResult<Vec<Value>> {
    lines(records, doc! { "orgId": org, "thing": thing }).await
}

/// The lines of every thing that starts with `prefix`, newest first.
pub async fn under(records: &Records, org: &str, prefix: &str) -> ApiResult<Vec<Value>> {
    lines(records, doc! { "orgId": org, "thing": starts(prefix) }).await
}

fn starts(prefix: &str) -> Document {
    doc! { "$regex": format!("^{}", crate::traces::literal(prefix)) }
}

async fn lines(records: &Records, which: Document) -> ApiResult<Vec<Value>> {
    let rows: Vec<Document> = table(records)
        .find(which)
        .sort(doc! { "at": -1 })
        .limit(SHOWN)
        .await?
        .try_collect()
        .await?;
    let word = |d: &Document, k: &str| d.get_str(k).unwrap_or_default().to_owned();
    Ok(rows
        .iter()
        .map(|d| json!({ "id": word(d, "_id"), "what": word(d, "what"), "by": word(d, "by"), "at": format(whole(d, "at")) }))
        .collect())
}

/// Whether a thing has this line since `since` (epoch milliseconds), by this person or by anyone.
pub async fn said(
    records: &Records,
    org: &str,
    thing: &str,
    what: &str,
    by: Option<&str>,
    since: i64,
) -> ApiResult<bool> {
    let mut like = doc! { "orgId": org, "thing": thing, "what": what, "at": { "$gte": DateTime::from_millis(since) } };
    if let Some(by) = by {
        like.insert("by", by);
    }
    Ok(table(records).find_one(like).await?.is_some())
}

/// Drops the lines of the things that start with `prefix` from before `until`.
pub async fn forget(records: &Records, org: &str, prefix: &str, until: i64) -> ApiResult<()> {
    let old = doc! { "orgId": org, "thing": starts(prefix), "at": { "$lt": DateTime::from_millis(until) } };
    table(records).delete_many(old).await?;
    Ok(())
}
