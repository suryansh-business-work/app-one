//! Short locks and document numbers. A lock lets one request at a time do a step that reads and then writes several
//! records (give the next number, share a payment out over invoices), on every replica of the portal. A number is
//! taken under its series' lock and only counts once a record carries it, so a series has no gaps and no repeats.

use mongodb::Collection;
use mongodb::bson::{DateTime, Document, doc};
use mongodb::error::{Error, ErrorKind, WriteFailure};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::{RecordView, Records};
use portal_engine::seal::token;
use std::future::Future;
use std::time::Duration;

const LOCKS: &str = "_locks";
const SERIES: &str = "_doc_series";
/// A lock left by a server that stopped is free again after this.
const LEASE_MS: i64 = 30_000;
const TRIES: u32 = 500;

pub fn is_duplicate(e: &Error) -> bool {
    matches!(&*e.kind, ErrorKind::Write(WriteFailure::WriteError(w)) if w.code == 11000)
        || matches!(&*e.kind, ErrorKind::Command(c) if c.code == 11000)
}

/// Runs `work` while holding the organization's lock `name`.
pub async fn hold<T, F>(records: &Records, org: &str, name: &str, work: F) -> ApiResult<T>
where
    F: Future<Output = ApiResult<T>>,
{
    let coll: Collection<Document> = records.db.collection(LOCKS);
    let id = format!("{org}|{name}");
    let mine = token(12);
    let mut tries = 0;
    loop {
        let now = DateTime::now().timestamp_millis();
        let got = coll
            .update_one(
                doc! { "_id": &id, "until": { "$lt": DateTime::from_millis(now) } },
                doc! { "$set": { "owner": &mine, "until": DateTime::from_millis(now + LEASE_MS) } },
            )
            .upsert(true)
            .await;
        match got {
            Ok(_) => break,
            Err(e) if is_duplicate(&e) && tries < TRIES => {
                tries += 1;
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            Err(e) if is_duplicate(&e) => {
                return Err(ApiError::new(
                    axum::http::StatusCode::CONFLICT,
                    "Someone else is doing this right now. Try again in a moment.",
                ));
            }
            Err(e) => return Err(e.into()),
        }
    }
    let done = work.await;
    coll.delete_one(doc! { "_id": &id, "owner": &mine }).await?;
    done
}

/// Saves a record under the next number of `series`: `format` writes the number, `save` stores the record with it in
/// `field` of `module`. A number whose record was never saved is given to the next one.
pub async fn numbered<F, Fut>(
    records: &Records,
    org: &str,
    series: &str,
    (module, field): (&str, &str),
    format: impl Fn(i64) -> String + Send + Sync,
    save: F,
) -> ApiResult<RecordView>
where
    F: FnOnce(String) -> Fut,
    Fut: Future<Output = ApiResult<RecordView>>,
{
    hold(records, org, &format!("series:{series}"), async {
        let coll: Collection<Document> = records.db.collection(SERIES);
        let id = format!("{org}|{series}");
        let mut seq = coll
            .find_one(doc! { "_id": &id })
            .await?
            .and_then(|d| d.get_i64("last").ok())
            .unwrap_or(0)
            .max(1);
        // The last number is free again when its record never got it; numbers typed by hand are passed over.
        while records
            .coll(module)
            .count_documents(doc! { "orgId": org, format!("values.{field}"): format(seq) })
            .await?
            > 0
        {
            seq += 1;
        }
        coll.update_one(
            doc! { "_id": &id },
            doc! { "$set": { "orgId": org, "last": seq } },
        )
        .upsert(true)
        .await?;
        save(format(seq)).await
    })
    .await
}
