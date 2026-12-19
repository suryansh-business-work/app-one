//! Who may only read Finance: an analyst sees every page and figure and changes nothing. It is kept here, by email
//! address; owners and admins of the organization always keep their rights, so only a member can be made one.

use crate::history;
use crate::orders::word;
use crate::routes::{check, one_error};
use crate::rules;
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::records::Records;
use portal_engine::tenancy;
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;

const READERS: &str = "_finance_readers";

fn coll(records: &Records) -> Collection<Document> {
    records.db.collection(READERS)
}

fn id(org: &str, email: &str) -> String {
    format!("{org}|{}", email.trim().to_lowercase())
}

/// Is this person held to reading? Someone made an owner or admin since has their rights back.
pub async fn reads_only(records: &Records, org: &str, email: &str) -> ApiResult<bool> {
    let mine = doc! { "_id": id(org, email), "orgId": org };
    if coll(records).find_one(mine).await?.is_none() {
        return Ok(false);
    }
    let people = tenancy::members(&records.db, org).await?;
    let me = people.iter().find(|m| m.email.eq_ignore_ascii_case(email));
    Ok(me.is_none_or(|m| m.role == "member"))
}

/// Refuses a change by someone who may only read.
pub async fn may_write(records: &Records, org: &str, email: &str) -> ApiResult<()> {
    if reads_only(records, org, email).await? {
        return Err(ApiError::forbidden(
            "You can read Finance but not change it. Ask an owner or admin for more.",
        ));
    }
    Ok(())
}

/// `GET …/access`: the people with this portal and who of them may only read.
pub async fn list(records: &Records, org: &str, email: &str) -> ApiResult<Value> {
    let kept: Vec<Document> = coll(records)
        .find(doc! { "orgId": org })
        .await?
        .try_collect()
        .await?;
    let readers: HashMap<&str, &Document> = kept.iter().map(|d| (word(d, "email"), d)).collect();
    let people: Vec<Value> = tenancy::members(&records.db, org)
        .await?
        .iter()
        .filter(|m| m.role != "member" || m.portals.contains(&records.def.id))
        .map(|m| {
            let line = readers
                .get(m.email.to_lowercase().as_str())
                .filter(|_| m.role == "member");
            json!({
                "email": m.email, "role": m.role, "readOnly": line.is_some(),
                "by": line.map(|d| word(d, "by")), "at": line.map(|d| word(d, "at")),
            })
        })
        .collect();
    let mine = reads_only(records, org, email).await?;
    Ok(json!({ "people": people, "readOnly": mine }))
}

/// Whether a member may only read.
#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Access {
    /// The member's email address.
    pub email: String,
    pub read_only: bool,
    /// Why; it is kept in the change history.
    pub note: String,
}

pub async fn set(records: &Records, org: &str, by: &str, a: &Access) -> ApiResult<Value> {
    check(rules::required_note(&a.note, 500, "Say why."))?;
    let email = a.email.trim().to_lowercase();
    let people = tenancy::members(&records.db, org).await?;
    let role = people
        .iter()
        .find(|m| m.email.eq_ignore_ascii_case(&email))
        .map(|m| m.role.as_str());
    match role {
        None => {
            return Err(one_error(
                "email",
                "This person is not in the organization.",
            ));
        }
        Some("member") => {}
        Some(_) => return Err(one_error("email", "An owner or admin keeps all rights.")),
    }
    let mine = doc! { "_id": id(org, &email) };
    if a.read_only {
        let line = doc! { "orgId": org, "email": &email, "by": by, "at": rules::now_rfc3339() };
        coll(records)
            .update_one(mine, doc! { "$set": line })
            .upsert(true)
            .await?;
    } else {
        coll(records).delete_one(mine).await?;
    }
    let names = |only: bool| {
        if only {
            "Reads only"
        } else {
            "Reads and writes"
        }
    };
    let change = json!({ "label": email, "from": names(!a.read_only), "to": names(a.read_only) });
    history::note_why(records, org, by, "Rights in Finance", change, &a.note).await?;
    list(records, org, by).await
}
