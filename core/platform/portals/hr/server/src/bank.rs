//! Bank account numbers are sealed at rest (`portal_engine::seal`, AES-256-GCM under `HR_SEAL_KEY`) in the
//! `_bank_vault` collection, bound to the organization, module and record. Records keep only the masked tail
//! (`•••• 9012`): the employee's `bankAccountMasked`, a bank change's `accountNumber`. Owners and admins of the
//! organization (and platform admins) can reveal the full number; every reveal is written to `_bank_reveals`
//! and, when there is an employee record, to its history (an event the Logs portal keeps).

use crate::rules::employee::masked_account;
use crate::store::{self, employee_by_email, history, opt, s};
use axum::Json;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use futures::TryStreamExt;
use mongodb::bson::spec::BinarySubtype;
use mongodb::bson::{Binary, Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::events::Envelope;
use portal_engine::http::AppState;
use portal_engine::records::{Actor, Records};
use portal_engine::seal::Sealer;
use serde_json::{Map, Value, json};

/// The environment variable holding the sealing key (32 random bytes, base64).
pub const KEY_VAR: &str = "HR_SEAL_KEY";
pub const VAULT: &str = "_bank_vault";
pub const REVEALS: &str = "_bank_reveals";
/// The Employee portal's bank changes; a reaction turns each into a `bank-requests` record.
pub const CHANGE_EVENT: &str = "employee.bank-changes.created";

fn place(org: &str, module: &str, id: &str) -> String {
    format!("{org}|{module}|{id}")
}

fn sealing_failed(e: &str) -> ApiError {
    ApiError::internal(&format!("bank details: {e}"))
}

/// A full account number (digits), not a masked one.
pub fn is_plain(number: &str) -> bool {
    !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit())
}

/// Seals `number` for the record `id` of `module`, replacing what was sealed before.
pub async fn put(
    records: &Records,
    sealer: &Sealer,
    org: &str,
    module: &str,
    id: &str,
    number: &str,
) -> ApiResult<()> {
    let key = place(org, module, id);
    let mut secret = Map::new();
    secret.insert("accountNumber".into(), json!(number));
    let sealed = sealer.seal(&secret, &key).map_err(|e| sealing_failed(&e))?;
    records
        .db
        .collection::<Document>(VAULT)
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
    records: &Records,
    sealer: &Sealer,
    org: &str,
    module: &str,
    id: &str,
) -> ApiResult<Option<String>> {
    let key = place(org, module, id);
    let Some(d) = records
        .db
        .collection::<Document>(VAULT)
        .find_one(doc! { "_id": &key })
        .await?
    else {
        return Ok(None);
    };
    let Some(Bson::Binary(b)) = d.get("sealed") else {
        return Err(sealing_failed("the sealed value is missing"));
    };
    let open = sealer
        .open(&b.bytes, &key)
        .map_err(|e| sealing_failed(&e))?;
    Ok(open
        .get("accountNumber")
        .and_then(Value::as_str)
        .map(str::to_owned))
}

/// After the reaction saved a new bank change with the number in plain text: seal it, keep the masked tail.
pub async fn on_change(records: &Records, sealer: &Sealer, ev: &Envelope) -> ApiResult<()> {
    let Some(src) = ev.data.get("id").and_then(Value::as_str) else {
        return Ok(());
    };
    let source = format!("employee.bank-changes:{src}");
    let Some(req) = records
        .find_by_source(&ev.org_id, "bank-requests", &source)
        .await?
    else {
        return Ok(());
    };
    let plain = s(&req.values, "accountNumber").to_owned();
    if !is_plain(&plain) {
        return Ok(());
    }
    put(
        records,
        sealer,
        &ev.org_id,
        "bank-requests",
        &req.id,
        &plain,
    )
    .await?;
    let mut patch = Map::new();
    patch.insert("accountNumber".into(), json!(masked_account(&plain)));
    let actor = Actor {
        email: crate::SYSTEM.into(),
        hops: ev.hops + 1,
    };
    store::save(records, &ev.org_id, "bank-requests", &req, patch, &actor).await?;
    Ok(())
}

/// The account number of a bank change: sealed, or (a record saved before sealing) the plain value.
pub async fn request_number(
    records: &Records,
    sealer: &Sealer,
    org: &str,
    id: &str,
    values: &Map<String, Value>,
) -> ApiResult<String> {
    if let Some(n) = number(records, sealer, org, "bank-requests", id).await? {
        return Ok(n);
    }
    let plain = s(values, "accountNumber");
    if is_plain(plain) {
        Ok(plain.to_owned())
    } else {
        Err(store::conflict(
            "The full account number of this request is not on file; ask for the change again",
        ))
    }
}

/// Seals plain numbers left by earlier versions: `employees.bankAccountNumber` and digits in a bank change's
/// `accountNumber`. Runs at start, before the API serves.
pub async fn migrate(records: &Records, sealer: &Sealer) -> ApiResult<usize> {
    let mut moved = 0;
    let emps: Vec<Document> = records
        .coll("employees")
        .find(doc! { "values.bankAccountNumber": { "$exists": true } })
        .await?
        .try_collect()
        .await?;
    for d in emps {
        let (Ok(id), Ok(org)) = (d.get_str("_id"), d.get_str("orgId")) else {
            continue;
        };
        let plain = d
            .get_document("values")
            .ok()
            .and_then(|v| v.get_str("bankAccountNumber").ok())
            .unwrap_or_default()
            .to_owned();
        let mut set = doc! {};
        if is_plain(&plain) {
            put(records, sealer, org, "employees", id, &plain).await?;
            set.insert("values.bankAccountMasked", masked_account(&plain));
        }
        let mut update = doc! { "$unset": { "values.bankAccountNumber": "" } };
        if !set.is_empty() {
            update.insert("$set", set);
        }
        records
            .coll("employees")
            .update_one(doc! { "_id": id }, update)
            .await?;
        moved += 1;
    }
    let reqs: Vec<Document> = records
        .coll("bank-requests")
        .find(doc! { "values.accountNumber": { "$regex": "^[0-9]+$" } })
        .await?
        .try_collect()
        .await?;
    for d in reqs {
        let (Ok(id), Ok(org)) = (d.get_str("_id"), d.get_str("orgId")) else {
            continue;
        };
        let plain = d
            .get_document("values")
            .ok()
            .and_then(|v| v.get_str("accountNumber").ok())
            .unwrap_or_default()
            .to_owned();
        put(records, sealer, org, "bank-requests", id, &plain).await?;
        records
            .coll("bank-requests")
            .update_one(
                doc! { "_id": id },
                doc! { "$set": { "values.accountNumber": masked_account(&plain) } },
            )
            .await?;
        moved += 1;
    }
    Ok(moved)
}

/// The signed-in owner or admin of the organization (or a platform admin); everyone else gets 403.
async fn revealer(st: &AppState, headers: &HeaderMap, org: &str) -> ApiResult<Actor> {
    let (user, access) = st.org(headers, org).await?;
    if !(user.admin || matches!(access.role.as_str(), "owner" | "admin")) {
        return Err(ApiError::forbidden(
            "Only the organization's owners and admins can see full bank account numbers.",
        ));
    }
    Ok(Actor::person(&user.email))
}

/// Writes the reveal to `_bank_reveals` and, when there is one, the employee's history.
async fn audit(
    records: &Records,
    org: &str,
    module: &str,
    id: &str,
    employee_id: Option<&str>,
    actor: &Actor,
) -> ApiResult<()> {
    records
        .db
        .collection::<Document>(REVEALS)
        .insert_one(doc! {
            "orgId": org, "module": module, "record": id, "by": &actor.email, "at": DateTime::now(),
        })
        .await?;
    tracing::info!(org, module, record = id, by = %actor.email, "bank account number revealed");
    if let Some(emp) = employee_id {
        let what = if module == "employees" {
            "the account on file"
        } else {
            "a requested bank change"
        };
        history(
            records,
            org,
            emp,
            "bank-revealed",
            &format!("Full account number of {what} viewed by {}", actor.email),
            None,
            None,
            &[],
            actor,
        )
        .await?;
    }
    Ok(())
}

/// `POST /o/{org}/hr/employees/{id}/bank/reveal`: the employee's full account number.
pub async fn reveal_employee(
    State(st): State<AppState>,
    axum::Extension(sealer): axum::Extension<Sealer>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = revealer(&st, &headers, &org).await?;
    let records = &st.records;
    let emp = store::employee(records, &org, &id).await?;
    let number = number(records, &sealer, &org, "employees", &id)
        .await?
        .ok_or_else(|| ApiError::not_found("No bank account number is on file."))?;
    audit(records, &org, "employees", &id, Some(&id), &actor).await?;
    let v = &emp.values;
    Ok(Json(json!({
        "accountNumber": number, "accountName": opt(v, "bankAccountName"), "ifsc": opt(v, "ifsc"),
        "bankName": opt(v, "bankName"), "masked": opt(v, "bankAccountMasked"),
    })))
}

/// `POST /o/{org}/hr/bank-requests/{id}/reveal`: the full account number of a bank change.
pub async fn reveal_request(
    State(st): State<AppState>,
    axum::Extension(sealer): axum::Extension<Sealer>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let actor = revealer(&st, &headers, &org).await?;
    let records = &st.records;
    let req = store::live(records, &org, "bank-requests", &id, "No such bank change.").await?;
    let number = request_number(records, &sealer, &org, &id, &req.values).await?;
    let emp = employee_by_email(records, &org, s(&req.values, "employee")).await?;
    audit(
        records,
        &org,
        "bank-requests",
        &id,
        emp.as_ref().map(|e| e.id.as_str()),
        &actor,
    )
    .await?;
    Ok(Json(json!({ "accountNumber": number })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_plain_numbers_from_masked_ones() {
        assert!(is_plain("123456789012"));
        assert!(!is_plain("•••• 9012"));
        assert!(!is_plain(""));
        assert_eq!(place("acme", "employees", "e1"), "acme|employees|e1");
    }
}
