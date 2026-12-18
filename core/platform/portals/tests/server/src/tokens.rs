//! The tokens a CI sends results with. One belongs to one project and can only add runs to it. It is shown once, when
//! it is made; only its SHA-256 is stored, so nobody can read it back, and a revoked one stops working at once.
//!
//! A token reads `dtt_<id>_<secret>`: the id finds its row, the secret proves it, in constant time.

use crate::util::{self, Who, days_ago, field, iso, live, text};
use axum::http::{HeaderMap, StatusCode};
use futures::TryStreamExt;
use mongodb::Collection;
use mongodb::bson::{Bson, DateTime, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::links::token_hash;
use portal_engine::records::{Actor, RecordView, Records};
use portal_engine::{auth, seal, tenancy, token_matches};
use serde::Deserialize;
use serde_json::{Value, json};

pub const TOKENS: &str = "ci_tokens";
const PREFIX: &str = "dtt_";
/// Working tokens one project may have.
const MAX_ACTIVE: u64 = 20;

fn coll(records: &Records) -> Collection<Document> {
    records.db.collection(TOKENS)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewToken {
    pub project: String,
    /// What it is for, such as "GitHub Actions".
    pub name: String,
    /// Days until it stops working; leave out for never.
    #[serde(default)]
    pub expires_in_days: Option<i64>,
}

/// What people may see of a token: never the secret or its hash.
fn shown(d: &Document) -> Value {
    let at = |k: &str| d.get_datetime(k).ok().map(|t| iso(*t));
    let expired = d
        .get_datetime("expiresAt")
        .is_ok_and(|t| *t <= DateTime::now());
    let status = if at("revokedAt").is_some() {
        "revoked"
    } else if expired {
        "expired"
    } else {
        "active"
    };
    json!({
        "id": d.get_str("_id").unwrap_or_default(),
        "project": d.get_str("projectId").unwrap_or_default(),
        "name": d.get_str("name").unwrap_or_default(),
        "hint": d.get_str("hint").unwrap_or_default(),
        "status": status,
        "createdBy": d.get_str("createdBy").unwrap_or_default(),
        "createdAt": at("createdAt"),
        "lastUsedAt": at("lastUsedAt"),
        "expiresAt": at("expiresAt"),
        "revokedAt": at("revokedAt"),
        "revokedBy": d.get_str("revokedBy").ok(),
    })
}

/// The tokens of a project, or of every project, newest first.
pub async fn list(records: &Records, org: &str, project: Option<&str>) -> ApiResult<Vec<Value>> {
    let mut filter = doc! { "orgId": org };
    if let Some(p) = project {
        filter.insert("projectId", p);
    }
    let rows: Vec<Document> = coll(records)
        .find(filter)
        .sort(doc! { "createdAt": -1 })
        .limit(500)
        .await?
        .try_collect()
        .await?;
    Ok(rows.iter().map(shown).collect())
}

/// A new token; the answer is the only time its `secret` is shown.
pub async fn create(records: &Records, org: &str, who: &Who, new: &NewToken) -> ApiResult<Value> {
    who.must_manage("make a token")?;
    let name = new.name.trim();
    if name.is_empty() || name.chars().count() > 80 {
        return Err(field(
            "name",
            "Say what it is for, in at most 80 characters.",
        ));
    }
    if new
        .expires_in_days
        .is_some_and(|d| !(1..=3650).contains(&d))
    {
        return Err(field("expiresInDays", "Choose from 1 to 3650 days."));
    }
    let project = live(records, org, "projects", &new.project).await?;
    let active = doc! { "orgId": org, "projectId": &project.id, "revokedAt": Bson::Null,
    "$or": [{ "expiresAt": Bson::Null }, { "expiresAt": { "$gt": DateTime::now() } }] };
    if coll(records).count_documents(active).await? >= MAX_ACTIVE {
        return Err(ApiError::bad_request(format!(
            "This project has {MAX_ACTIVE} working tokens. Revoke one you no longer use first."
        )));
    }
    let id = uuid::Uuid::new_v4().simple().to_string()[..12].to_owned();
    let secret = format!("{PREFIX}{id}_{}", seal::token(32));
    let row = doc! {
        "_id": &id,
        "orgId": org,
        "projectId": &project.id,
        "name": name,
        "hash": token_hash(&secret),
        "hint": secret[secret.len() - 4..].to_owned(),
        "createdBy": &who.email,
        "createdAt": DateTime::now(),
        "lastUsedAt": Bson::Null,
        "expiresAt": new.expires_in_days.map_or(Bson::Null, |d| Bson::DateTime(days_ago(-d))),
        "revokedAt": Bson::Null,
    };
    coll(records).insert_one(&row).await?;
    let mut out = shown(&row);
    out["secret"] = json!(secret);
    Ok(out)
}

pub async fn revoke(records: &Records, org: &str, who: &Who, id: &str) -> ApiResult<Value> {
    who.must_manage("revoke a token")?;
    coll(records)
        .update_one(
            doc! { "_id": id, "orgId": org, "revokedAt": Bson::Null },
            doc! { "$set": { "revokedAt": DateTime::now(), "revokedBy": &who.email } },
        )
        .await?;
    coll(records)
        .find_one(doc! { "_id": id, "orgId": org })
        .await?
        .as_ref()
        .map(shown)
        .ok_or_else(|| ApiError::not_found("This token is gone."))
}

/// The CI behind a request: which organization and project it may add to.
#[derive(Debug)]
pub struct Caller {
    pub org: String,
    pub project: RecordView,
    pub token: String,
}

/// The token as sent: `Authorization: Bearer …` or `x-api-key`.
fn sent(headers: &HeaderMap) -> Option<&str> {
    auth::bearer(headers)
        .or_else(|| headers.get("x-api-key").and_then(|v| v.to_str().ok()))
        .map(str::trim)
}

pub fn no_token() -> ApiError {
    ApiError::new(
        StatusCode::UNAUTHORIZED,
        "Send a working token of this project in the Authorization header: Bearer dtt_…",
    )
}

/// Who sent this. One answer for every bad token (unknown, wrong, revoked, expired), so nothing can be learned by
/// trying; only the holder of a working token hears that its project is archived.
pub async fn authorize(records: &Records, headers: &HeaderMap) -> ApiResult<Caller> {
    let token = sent(headers).ok_or_else(no_token)?;
    let id = token
        .strip_prefix(PREFIX)
        .and_then(|t| t.split_once('_'))
        .map_or("", |(id, _)| id);
    let row = coll(records).find_one(doc! { "_id": id }).await?;
    // Compared even for an unknown id, so both take the same time.
    let hash = row
        .as_ref()
        .and_then(|d| d.get_str("hash").ok())
        .unwrap_or("-");
    let good = token_matches(hash, Some(&format!("Bearer {}", token_hash(token))));
    let row = row
        .filter(|d| good && shown(d)["status"] == "active")
        .ok_or_else(no_token)?;
    let org = row.get_str("orgId").unwrap_or_default().to_owned();
    let active = records
        .db
        .collection::<Document>(tenancy::ORGS)
        .find_one(doc! { "_id": &org })
        .await?
        .is_some_and(|o| o.get_str("status").map_or(true, |s| s == "active"));
    if !active {
        return Err(no_token());
    }
    let project = records
        .get(
            &org,
            "projects",
            row.get_str("projectId").unwrap_or_default(),
        )
        .await?
        .filter(|p| p.deleted_at.is_none() && p.values.get("archived") != Some(&json!(true)))
        .ok_or_else(|| {
            ApiError::forbidden("This project is archived or deleted, so it takes no more results.")
        })?;
    // Once a minute is enough to see whether a token is in use.
    let minute_ago = DateTime::from_millis(DateTime::now().timestamp_millis() - 60_000);
    coll(records)
        .update_one(
            doc! { "_id": id, "$or": [{ "lastUsedAt": Bson::Null }, { "lastUsedAt": { "$lt": minute_ago } }] },
            doc! { "$set": { "lastUsedAt": DateTime::now() } },
        )
        .await?;
    Ok(Caller {
        org,
        project,
        token: row.get_str("name").unwrap_or_default().to_owned(),
    })
}

/// How a caller is named as the writer of a run.
pub fn writer(caller: &Caller) -> Actor {
    Actor::person(&format!("ci:{}", caller.token))
}

/// What `GET /api/ci/check` answers, to try a token without sending anything.
pub fn checked(caller: &Caller) -> Value {
    json!({ "ok": true, "project": text(&caller.project.values, "name"), "token": caller.token, "at": util::now() })
}
