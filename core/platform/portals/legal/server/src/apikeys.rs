//! Keys with which the organization's own apps and websites call Legal (`apps.rs`). A key says what it opens: the
//! policies people still have to accept, reports of content, the log of blocked accounts. Its text (`lgk_…`) is shown
//! once, when it is made; only its hash is kept. Owners and admins make and revoke keys on the settings page.

use crate::routes::manager;
use crate::rules::now_rfc3339;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{delete, get};
use axum::{Json, Router};
use mongodb::Collection;
use mongodb::bson::{Bson, Document, doc};
use portal_engine::error::{ApiError, ApiResult};
use portal_engine::http::AppState;
use portal_engine::links::token_hash;
use portal_engine::ratelimit::{Limit, client_ip};
use portal_engine::records::Records;
use portal_engine::tenancy::ORGS;
use portal_engine::values::FieldErrors;
use portal_engine::{auth, seal};
use serde::Deserialize;
use serde_json::{Value, json};

const TABLE: &str = "legal_api_keys";
/// What a key can open.
pub const POLICIES: &str = "policies";
pub const REPORTS: &str = "reports";
pub const BLOCKS: &str = "blocks";
const OPENS: [&str; 3] = [POLICIES, REPORTS, BLOCKS];
const MOST: u64 = 20;
const NAME_MAX: usize = 80;
/// Calls a minute from one address, right key or wrong, and of one organization.
const FROM_ADDRESS: Limit = Limit::per_minute(300, u32::MAX);
const OF_ORG: Limit = Limit::per_minute(u32::MAX, 6000);

fn table(records: &Records) -> Collection<Document> {
    records.db.collection(TABLE)
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/o/{org}/legal/api-keys", get(list).post(create))
        .route("/o/{org}/legal/api-keys/{id}", delete(end))
}

/// A key as people see it: never its text or hash.
fn view(row: &Document) -> Value {
    let word = |k: &str| row.get_str(k).ok();
    let opens: Vec<&str> = row
        .get_array("opens")
        .map(|all| all.iter().filter_map(Bson::as_str).collect())
        .unwrap_or_default();
    json!({
        "id": word("keyId"), "name": word("name"), "opens": opens, "ending": word("ending"),
        "createdBy": word("createdBy"), "createdAt": word("createdAt"), "usedAt": word("usedAt"),
    })
}

/// The keys that work, newest first.
pub async fn working(records: &Records, org: &str) -> ApiResult<Value> {
    let mut found = table(records)
        .find(doc! { "orgId": org, "revokedAt": Bson::Null })
        .sort(doc! { "createdAt": -1, "_id": 1 })
        .await?;
    let mut keys = Vec::new();
    while found.advance().await? {
        keys.push(view(&found.deserialize_current()?));
    }
    Ok(json!({ "keys": keys }))
}

async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
) -> ApiResult<Json<Value>> {
    manager(&state, &headers, &org).await?;
    Ok(Json(working(&state.records, &org).await?))
}

#[derive(Deserialize)]
struct NewKey {
    #[serde(default)]
    name: String,
    #[serde(default)]
    opens: Vec<String>,
}

async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(org): Path<String>,
    Json(new): Json<NewKey>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let by = manager(&state, &headers, &org).await?;
    let keys = table(&state.records);
    let name = new.name.trim();
    let mut e = FieldErrors::new();
    if name.is_empty() || name.chars().count() > NAME_MAX {
        let say = format!("Name the app that uses it, in at most {NAME_MAX} characters");
        e.insert("name".into(), say);
    }
    let opens: Vec<&str> = OPENS
        .into_iter()
        .filter(|o| new.opens.iter().any(|n| n == o))
        .collect();
    if opens.is_empty() {
        e.insert("opens".into(), "Choose what it may do".into());
    }
    let held = doc! { "orgId": &org, "revokedAt": Bson::Null };
    if e.is_empty() && keys.count_documents(held).await? >= MOST {
        let say = format!("There are {MOST} keys already. Revoke one first");
        e.insert("name".into(), say);
    }
    if !e.is_empty() {
        return Err(ApiError::invalid(e));
    }
    let key = format!("lgk_{}", seal::token(32));
    let row = doc! {
        "_id": token_hash(&key), "keyId": seal::token(9), "orgId": &org, "name": name, "opens": opens,
        "ending": &key[key.len() - 4..], "createdBy": by, "createdAt": now_rfc3339(), "revokedAt": Bson::Null,
    };
    keys.insert_one(&row).await?;
    let mut answer = view(&row);
    answer["key"] = json!(key);
    Ok((StatusCode::CREATED, Json(answer)))
}

pub async fn revoke(records: &Records, org: &str, id: &str, by: &str) -> ApiResult<Value> {
    let this = doc! { "orgId": org, "keyId": id, "revokedAt": Bson::Null };
    let ended = doc! { "$set": { "revokedAt": now_rfc3339(), "revokedBy": by } };
    let hit = table(records).update_one(this, ended).await?;
    if hit.matched_count == 0 {
        return Err(ApiError::not_found("This key does not work any more."));
    }
    Ok(json!({ "revoked": id }))
}

async fn end(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((org, id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    let by = manager(&state, &headers, &org).await?;
    Ok(Json(revoke(&state.records, &org, &id, &by).await?))
}

/// The organization whose key came with a call, when the key opens `what`. An unknown key, a revoked one, one for
/// something else and one of an organization that is not active all hear the same.
pub async fn caller(state: &AppState, headers: &HeaderMap, what: &str) -> ApiResult<String> {
    let ip = client_ip(headers);
    let limiter = &state.limiter;
    limiter.check("legal.app", ip.as_deref(), "-", FROM_ADDRESS)?;
    let records = &state.records;
    let given = headers.get("x-api-key").and_then(|v| v.to_str().ok());
    let sent = auth::bearer(headers).or(given).map(str::trim);
    let row = match sent.filter(|k| k.starts_with("lgk_")) {
        Some(key) => {
            let this = doc! { "_id": token_hash(key), "opens": what, "revokedAt": Bson::Null };
            table(records).find_one(this).await?
        }
        None => None,
    }
    .unwrap_or_default();
    let org = row.get_str("orgId").unwrap_or_default();
    let open = doc! { "_id": org, "status": { "$nin": ["suspended", "deleted", "disabled"] } };
    let orgs = records.db.collection::<Document>(ORGS);
    if org.is_empty() || orgs.count_documents(open).await? == 0 {
        let say = format!(
            "Send a working key for {what} in the Authorization header, as \"Bearer lgk_…\"."
        );
        return Err(ApiError::new(StatusCode::UNAUTHORIZED, say));
    }
    limiter.check("legal.app.org", None, org, OF_ORG)?;
    // Minutes are enough to see that a key is in use.
    let now = now_rfc3339();
    let used = row.get_str("usedAt").unwrap_or_default();
    if used.get(..16) != now.get(..16) {
        let this = doc! { "_id": row.get_str("_id").unwrap_or_default() };
        let seen = doc! { "$set": { "usedAt": now } };
        table(records).update_one(this, seen).await?;
    }
    Ok(org.to_owned())
}
