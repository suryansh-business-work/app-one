//! Bank account numbers of records, sealed at rest ([`crate::seal`]) in `_bank_vault` and bound to the organization,
//! module and record. The record itself keeps only the masked tail (`•••• 9012`), so its events, the audit log and
//! every list hold nothing to leak. Whoever is shown a full number is written to `_bank_reveals`. HR and Finance use
//! it, each with its own key.

use crate::error::{ApiError, ApiResult};
use crate::seal::Sealer;
use mongodb::Database;
use mongodb::bson::spec::BinarySubtype;
use mongodb::bson::{Binary, Bson, DateTime, Document, doc};
use serde_json::{Map, Value, json};

pub const VAULT: &str = "_bank_vault";
pub const REVEALS: &str = "_bank_reveals";
const KEY: &str = "accountNumber";

fn place(org: &str, module: &str, id: &str) -> String {
    format!("{org}|{module}|{id}")
}

fn failed(e: &str) -> ApiError {
    ApiError::internal(&format!("bank details: {e}"))
}

/// Seals `number` for the record `id` of `module`, replacing what was sealed before.
pub async fn put(
    db: &Database,
    sealer: &Sealer,
    org: &str,
    module: &str,
    id: &str,
    number: &str,
) -> ApiResult<()> {
    let key = place(org, module, id);
    let mut secret = Map::new();
    secret.insert(KEY.into(), json!(number));
    let sealed = sealer.seal(&secret, &key).map_err(|e| failed(&e))?;
    db.collection::<Document>(VAULT)
        .update_one(
            doc! { "_id": &key },
            doc! { "$set": {
                "orgId": org, "module": module, "record": id, "updatedAt": DateTime::now(),
                "sealed": Bson::Binary(Binary { subtype: BinarySubtype::Generic, bytes: sealed }),
            } },
        )
        .upsert(true)
        .await?;
    Ok(())
}

/// The full account number sealed for the record, if any.
pub async fn number(
    db: &Database,
    sealer: &Sealer,
    org: &str,
    module: &str,
    id: &str,
) -> ApiResult<Option<String>> {
    let key = place(org, module, id);
    let Some(d) = db
        .collection::<Document>(VAULT)
        .find_one(doc! { "_id": &key })
        .await?
    else {
        return Ok(None);
    };
    let Some(Bson::Binary(b)) = d.get("sealed") else {
        return Err(failed("the sealed value is missing"));
    };
    let open = sealer.open(&b.bytes, &key).map_err(|e| failed(&e))?;
    Ok(open.get(KEY).and_then(Value::as_str).map(str::to_owned))
}

/// Writes down who was shown the full number of a record.
pub async fn revealed(db: &Database, org: &str, module: &str, id: &str, by: &str) -> ApiResult<()> {
    db.collection::<Document>(REVEALS)
        .insert_one(doc! {
            "orgId": org, "module": module, "record": id, "by": by, "at": DateTime::now(),
        })
        .await?;
    tracing::info!(org, module, record = id, by, "bank account number revealed");
    Ok(())
}
