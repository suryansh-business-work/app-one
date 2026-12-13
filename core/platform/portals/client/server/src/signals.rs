//! Event signals for the clients: `ticket.message`, `invoice.updated`, `insights.changed`… Every change this portal
//! makes publishes one, and the web portal and the app pull them with a long poll
//! (`GET /api/o/<org>/client/signals?after=<cursor>`) and refresh what shows. A signal carries only ids, never
//! content, so it reveals nothing the screen would not fetch with the person's own access.

use futures::TryStreamExt;
use mongodb::bson::{Bson, DateTime, Document, doc};
use mongodb::options::{IndexOptions, ReturnDocument};
use mongodb::{Database, IndexModel};
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Notify;

const SIGNALS: &str = "_client_signals";
const COUNTERS: &str = "_client_counters";
/// Signals older than a day are dropped: a client that was away that long reloads its screen anyway.
const KEEP_SECONDS: u64 = 86_400;
/// The most signals one answer carries.
const BATCH: i64 = 100;
/// The longest a long poll waits before answering with no signals.
pub const MAX_WAIT_SECONDS: u64 = 25;

#[derive(Default)]
pub struct Hub {
    notify: Notify,
}

impl Hub {
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }
}

pub async fn ensure_indexes(db: &Database) -> Result<(), mongodb::error::Error> {
    let c = db.collection::<Document>(SIGNALS);
    c.create_index(
        IndexModel::builder()
            .keys(doc! { "org": 1, "seq": 1 })
            .build(),
    )
    .await?;
    c.create_index(
        IndexModel::builder()
            .keys(doc! { "at": 1 })
            .options(
                IndexOptions::builder()
                    .expire_after(Duration::from_secs(KEEP_SECONDS))
                    .build(),
            )
            .build(),
    )
    .await?;
    Ok(())
}

async fn next_seq(db: &Database) -> Result<i64, mongodb::error::Error> {
    let d = db
        .collection::<Document>(COUNTERS)
        .find_one_and_update(doc! { "_id": "signals" }, doc! { "$inc": { "seq": 1_i64 } })
        .upsert(true)
        .return_document(ReturnDocument::After)
        .await?;
    Ok(d.and_then(|d| d.get_i64("seq").ok()).unwrap_or(1))
}

async fn current_seq(db: &Database) -> Result<i64, mongodb::error::Error> {
    let d = db
        .collection::<Document>(COUNTERS)
        .find_one(doc! { "_id": "signals" })
        .await?;
    Ok(d.and_then(|d| d.get_i64("seq").ok()).unwrap_or(0))
}

/// Records a signal for every client of `org` and wakes the waiting long polls. A failure is logged, never
/// returned: the change it reports is already saved, and clients also refresh when they come back.
pub async fn publish(hub: &Hub, db: &Database, org: &str, name: &str, data: Value) {
    let result = async {
        let seq = next_seq(db).await?;
        let data = mongodb::bson::to_bson(&data).unwrap_or(Bson::Null);
        db.collection::<Document>(SIGNALS)
            .insert_one(
                doc! { "seq": seq, "org": org, "name": name, "data": data, "at": DateTime::now() },
            )
            .await?;
        Ok::<(), mongodb::error::Error>(())
    }
    .await;
    if let Err(e) = result {
        tracing::warn!(error = %e, org, name, "could not record a client signal");
    }
    hub.notify.notify_waiters();
}

async fn after(
    db: &Database,
    org: &str,
    cursor: i64,
) -> Result<Vec<Document>, mongodb::error::Error> {
    db.collection::<Document>(SIGNALS)
        .find(doc! { "org": org, "seq": { "$gt": cursor } })
        .sort(doc! { "seq": 1 })
        .limit(BATCH)
        .await?
        .try_collect()
        .await
}

fn batch(cursor: i64, docs: &[Document]) -> Value {
    let last = docs
        .last()
        .and_then(|d| d.get_i64("seq").ok())
        .unwrap_or(cursor);
    let items: Vec<Value> = docs
        .iter()
        .map(|d| {
            let data = d
                .get("data")
                .cloned()
                .map(Bson::into_relaxed_extjson)
                .unwrap_or(Value::Null);
            json!({ "name": d.get_str("name").unwrap_or(""), "data": data })
        })
        .collect();
    json!({ "cursor": last.to_string(), "items": items })
}

/// The long poll. Without a cursor it answers at once with the current one (the client's starting point); with
/// one, it answers as soon as there are newer signals for `org`, or with none after `wait` seconds.
pub async fn poll(
    hub: &Hub,
    db: &Database,
    org: &str,
    cursor: Option<&str>,
    wait: u64,
) -> Result<Value, mongodb::error::Error> {
    let Some(cursor) = cursor.and_then(|c| c.parse::<i64>().ok()) else {
        return Ok(json!({ "cursor": current_seq(db).await?.to_string(), "items": [] }));
    };
    let deadline = tokio::time::Instant::now() + Duration::from_secs(wait.min(MAX_WAIT_SECONDS));
    loop {
        // Listen before reading, so a signal published between the read and the wait still wakes this poll.
        let woken = hub.notify.notified();
        let docs = after(db, org, cursor).await?;
        if !docs.is_empty() {
            return Ok(batch(cursor, &docs));
        }
        if tokio::time::timeout_at(deadline, woken).await.is_err() {
            return Ok(batch(cursor, &[]));
        }
    }
}
